/**
 * firestoreRules.test.js — the security rules, actually executed.
 *
 * Every other test in this repo that touches firestore.rules reads it as TEXT
 * and checks that some phrase is present. Those guards are useful — they catch
 * a client and a rule drifting apart — but they cannot answer the only
 * question that finally matters: given this document and this write, does
 * Firestore say yes or no?
 *
 * They could not, for instance, have caught either of these, both of which
 * were real:
 *
 *   · a payout bound written against the player's BALANCE instead of their
 *     bet, which reads perfectly and compounds to billions in three writes;
 *   · Firestore's hard 1000-expression evaluation budget, which is not
 *     visible in the text of a rule at all — it depends on how many clauses a
 *     write has to be measured against before reaching its own.
 *
 * These run against the real emulator, so they answer that question directly.
 * They need Java and the emulator jar, which is why they are not in the main
 * suite: `npm run test:rules` starts the emulator around them, and the
 * rules-deploy workflow runs that before any ruleset reaches production.
 *
 * WHEN A CASE HERE FAILS, A REAL PLAYER IS AFFECTED. Read it as a bug report.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import fs from 'fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, increment, serverTimestamp, deleteField,
  arrayUnion, arrayRemove, collection, query, where, limit, getDocs, writeBatch,
} from 'firebase/firestore';
// The real road catalogue, so the receipt case below walks every road the game
// has rather than the ones somebody remembered to type into the test.
import { QUEST_TIERS } from '../../utils/turtle/turtleQuests';
import { rulesDayKey } from '../../utils/dayKey';
import { FUN_DAILY_COIN_CAP } from '../../pages/games/wordHunt/utils/gameLogic';

let env;
const PLAYER = 'player1';
const OTHER = 'player2';
const ADMIN_EMAIL = 'jacksontuttlemail@gmail.com';

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: `demo-rules-${Date.now()}`,
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
      host: '127.0.0.1',
      port: 8089,
    },
  });
});

afterAll(async () => { if (env) await env.cleanup(); });
beforeEach(async () => { if (env) await env.clearFirestore(); });

/** Write a document ignoring the rules, to set up the "before" state. */
const seed = (path, id, data) => env.withSecurityRulesDisabled(
  (ctx) => setDoc(doc(ctx.firestore(), path, id), data));

/**
 * A signed-in player. `email_verified` is TRUE because that is what a real
 * token carries: the owner signs in with Google, which arrives verified, and
 * ordinary accounts go through the VerifyEmail flow. isAdminEmail() now
 * requires it — an unverified claim is one anybody can mint by registering an
 * address — and the cases that check an UNVERIFIED token build their own
 * context explicitly rather than relying on this default, so setting it here
 * is describing reality rather than softening the gate.
 */
const as = (uid, email) => env.authenticatedContext(uid, {
  email: email || `${uid}@example.com`,
  email_verified: true,
}).firestore();

/** Read a document ignoring the rules, to check what a write actually stored.
 *  Only useful where the point is that a LATER write must reckon with it. */
async function readAsAdmin(path, id) {
  // withSecurityRulesDisabled resolves to nothing, so the snapshot has to be
  // carried out of the closure by hand.
  let out;
  await env.withSecurityRulesDisabled(async (ctx) => {
    out = (await getDoc(doc(ctx.firestore(), path, id))).data();
  });
  return out || {};
}

/** Wind the hunt's rate clock back, so a sequence of claims can be spaced the
 *  way the screen spaces them instead of running as fast as the emulator will
 *  go. Touches `tgAt` alone — the running total is the thing under test and
 *  must stay exactly as the previous write left it. */
const ageTigerClock = (uid, seconds) => env.withSecurityRulesDisabled(
  (ctx) => updateDoc(doc(ctx.firestore(), 'users', uid), { tgAt: agoSeconds(seconds) }));

/**
 * Attempt a write: 'allowed' or 'denied', and nothing else.
 *
 * It is tempting to report "ran out of evaluation budget" as its own outcome,
 * and the first version of this file did. It does not work, because a denial
 * message reports the verdict of EVERY allow clause: a write that the right
 * clause correctly refused still mentions budget exhaustion if some later
 * clause could not be evaluated. Every "refuses ..." case below failed that
 * way while the rules were behaving perfectly.
 *
 * Budget exhaustion on a write that SHOULD be refused changes nothing — it
 * was going to be refused. The only case where it matters is a write that
 * should be allowed and isn't, and that already shows up as 'denied'. So the
 * budget cases at the bottom of this file assert 'allowed' and let the
 * ordinary path carry the signal.
 */
/**
 * Attempt a DELETE: 'allowed' or 'denied'.
 *
 * Separate from attempt() because a delete carries no payload, and writing it
 * as an update with an empty object is not the same request — Firestore
 * evaluates `allow delete` for one and `allow update` for the other, so an
 * update-shaped probe would test the wrong clause entirely.
 */
async function attemptDelete(db, path, id) {
  try {
    await deleteDoc(doc(db, path, id));
    return 'allowed';
  } catch {
    return 'denied';
  }
}

/** Seed a document in a subcollection, ignoring the rules. */
const seedSub = (path, id, sub, subId, data) => env.withSecurityRulesDisabled(
  (ctx) => setDoc(doc(ctx.firestore(), path, id, sub, subId), data));

/** Attempt to delete a document in a subcollection. */
async function attemptDeleteSub(db, path, id, sub, subId) {
  try {
    await deleteDoc(doc(db, path, id, sub, subId));
    return 'allowed';
  } catch {
    return 'denied';
  }
}

/**
 * Attempt to LIST a collection.
 *
 * ── WHY THESE RETURN A STRING INSTEAD OF THROWING ───────────────────────────
 *
 * The obvious shape for a "this must be denied" case is
 *
 *     try { await getDocs(...); expect.unreachable('it was allowed'); }
 *     catch { /* expected *\/ }
 *
 * and it CANNOT FAIL. `expect.unreachable` reports by throwing, and the throw
 * lands in the very catch block that is there to absorb the permission error —
 * so the case passes whether the rule denies the write or waves it through.
 * Caught by sabotage: opening `list` to every signed-in user, and letting a
 * player write an entry under somebody else's uid, both left the suite green.
 *
 * Returning a word and asserting on the word has no such hole.
 */
async function attemptList(db, path) {
  try {
    await getDocs(collection(db, path));
    return 'allowed';
  } catch {
    return 'denied';
  }
}

/** Attempt to CREATE a document in a subcollection. */
async function attemptSetSub(db, path, id, sub, subId, data) {
  try {
    await setDoc(doc(db, path, id, sub, subId), data);
    return 'allowed';
  } catch {
    return 'denied';
  }
}

/** Attempt to READ a document, at any depth. Reads are a rule too, and the
 *  room collections have real ones: a private game must not be listable. */
async function attemptGetDoc(db, ...segments) {
  try {
    await getDoc(doc(db, ...segments));
    return 'allowed';
  } catch {
    return 'denied';
  }
}

async function attempt(db, path, id, payload) {
  try {
    await updateDoc(doc(db, path, id), payload);
    return 'allowed';
  } catch {
    return 'denied';
  }
}

/**
 * The ceilings, read out of the rules under test.
 *
 * They used to be typed in here as literals, and every one of them went stale
 * the moment the prestige ladder moved — a case asserting that 131,251 is
 * refused keeps passing while the real ceiling climbs past it, so it stops
 * testing anything and says nothing.
 *
 * Reading them back means these cases check the ONE thing the emulator can
 * check that nothing else can: that the ceiling the rule states is the ceiling
 * the engine enforces. Whether that number is the right number is a different
 * question, answered in turtle.test.js, which compares this file against the
 * constants the game derives.
 */
const RULES_TEXT = fs.readFileSync('firestore.rules', 'utf8');
const ruleBody = (name) => {
  const m = RULES_TEXT.match(new RegExp(`function ${name}\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n    \\}`));
  if (!m) throw new Error(`no rule called ${name}`);
  return m[1];
};
const ceilingOf = (name) => {
  const m = /dCoins <= (\d+)/.exec(ruleBody(name));
  if (!m) throw new Error(`no ceiling in ${name}`);
  return Number(m[1]);
};
const MAX_QUEST = ceilingOf('isValidTurtleQuest');
const MAX_ESC = ceilingOf('isValidTurtleEscape');
const MAX_GRAND = ceilingOf('isValidTurtleGrandQuest');
const MAX_TW_COLLECT = ceilingOf('isValidWarfareCollect');
const MAX_TW_LOOT = ceilingOf('isValidWarfareRaid');
/**
 * Read a clause's cooldown, or null if it has none.
 *
 * LENIENT ON PURPOSE. Indexing straight into the match crashed the whole file
 * at import when a sabotage run removed the cooldown — the suite failed, which
 * is right, but it failed as "Cannot read properties of null" before a single
 * test ran, which tells whoever sees it nothing about what broke. A missing
 * cooldown now fails the case that is actually about cooldowns.
 */
const cooldownOf = (name) => {
  const m = /duration\.value\((\d+), 's'\)/.exec(ruleBody(name));
  return m ? Number(m[1]) : null;
};
const TW_RAID_COOLDOWN = cooldownOf('isValidWarfareRaid');
const MAX_AI_LOOT = ceilingOf('isValidWarfareAiRaid');
/**
 * The day's cap, or Infinity if the clause has stopped having one.
 *
 * LENIENT FOR THE REASON cooldownOf IS. Indexing straight into the match
 * crashed this whole file at import the moment a sabotage run removed the cap
 * — the suite failed, which is right, but it failed as "Cannot read properties
 * of null" before a single case ran, which tells whoever sees it nothing about
 * what broke. A missing cap now fails the case that is about the cap.
 */
const dailyCapOf = (name) => {
  const m = /earned <= (\d+)/.exec(ruleBody(name));
  return m ? Number(m[1]) : Infinity;
};
const AI_DAILY_CAP = dailyCapOf('isValidWarfareAiRaid');
const AI_COOLDOWN = cooldownOf('isValidWarfareAiRaid');
const GRAND_COOLDOWN = Number(
  /duration\.value\((\d+), 's'\)/.exec(ruleBody('isValidTurtleGrandQuest'))[1]);
const MAX_COLL = ceilingOf('isValidTurtleCollect');
const MAX_BATTLE = Number(/dCoins <= (\d+)/.exec(ruleBody('isValidTurtleBattle'))[1]);
// SCOPED TO THEIR OWN RULE BODIES, and that is not fussiness. This read the
// first `next <= N` in the whole file, which was the turtle's until the tiger
// got a ladder of its own — at which point it silently became the tiger's cap
// of 10 and quietly moved every turtle-prestige boundary case nine rungs down
// the ladder. Exactly the stale-literal failure this whole section exists to
// avoid, arriving through the helper written to avoid it.
const capOf = (name) => Number(/next <= (\d+)/.exec(ruleBody(name))[1]);
const PRESTIGE_CAP = capOf('isTurtlePrestige');
const HUNT_PRESTIGE_CAP = capOf('isHuntPrestige');
const TIGER_DAILY = ceilingOf('isValidTigerClaim');

const gambDay = (d = new Date()) =>
  d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
const agoSeconds = (n) => new Date(Date.now() - n * 1000);
/** The Central day THE RULES compute, offset by `o` days.
 *  The daily bonus is pinned to it now, so a test that claims "today" has to
 *  say the same today the rule does; hard-coded dates were how the old tests
 *  passed while the rule accepted any string that differed from the last.
 *
 *  IMPORTED rather than re-derived. It was `now - 5h` written out here, which
 *  was a third copy of the offset alongside the rule and dayKey.js, and the
 *  offset is no longer a constant — it follows daylight saving. A test helper
 *  that computes the boundary itself is a test helper that can agree with the
 *  rule in July and disagree with it in December. */
const rulesCentralDay = (o = 0) => rulesDayKey(Date.now() + o * 86400000);

// ── THE CASINO ──────────────────────────────────────────────────────────────

describe('casino payouts', () => {
  it('pays an ordinary slots win', async () => {
    await seed('users', PLAYER, { coins: 5000, inventory: [], equipped: {} });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(400), slotsLastSpinAt: serverTimestamp(),
      gambDay: gambDay(), gambNet: 400,
    })).toBe('allowed');
  });

  it('refuses a slots win larger than the machine can pay', async () => {
    // 500 x the largest bet (500) is 250,000 and that is the whole ceiling.
    await seed('users', PLAYER, { coins: 5000, inventory: [] });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(250001), slotsLastSpinAt: serverTimestamp(),
      gambDay: gambDay(), gambNet: 250001,
    })).toBe('denied');
  });

  it('REFUSES THE COMPOUNDING EXPLOIT: a win scaled to the balance', async () => {
    // This is the bug this suite exists for. The rule used to allow
    // 500 x the BALANCE on a slots write, so each win raised the ceiling for
    // the next one and three writes took 100 coins past a billion.
    await seed('users', PLAYER, { coins: 100000, inventory: [] });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(50000000), slotsLastSpinAt: serverTimestamp(),
      gambDay: gambDay(), gambNet: 50000000,
    })).toBe('denied');
  });

  it('refuses a win that would push the day past the cap', async () => {
    await seed('users', PLAYER, {
      coins: 5000, gambDay: gambDay(), gambNet: 999000,
      slotsLastSpinAt: agoSeconds(60),
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(200000), slotsLastSpinAt: serverTimestamp(),
      gambDay: gambDay(), gambNet: increment(200000),
    })).toBe('denied');
  });

  /**
   * ── THE REFUSED ROULETTE PAYOUT ──────────────────────────────────────────
   *
   * From the in-app error log, 2026-09-29: "roulette payout refused: Missing
   * or insufficient permissions". A WIN - the client writes "stake" for a
   * negative delta - and with no "(daily gambling ledger at its cap)" note,
   * which it appends whenever its own read says the day is spent. So the
   * ledger was not what refused it, and a player watched the wheel pay out
   * and their balance not move.
   *
   * These three cases are the diagnosis, kept so the bound cannot come back.
   * Full note in docs/firestore-rules-notes.md.
   */
  describe('a big win on a day that is down', () => {
    const downBy = (net, extra = {}) => seed('users', PLAYER, {
      coins: 5000000, gambDay: gambDay(), gambNet: -net,
      rouletteLastSpinAt: agoSeconds(60), ...extra,
    });
    const spin = (delta) => ({
      coins: increment(delta), rouletteLastSpinAt: serverTimestamp(),
      gambDay: gambDay(), gambNet: increment(delta),
    });

    it('PAYS A WIN THE DAY\'S LEDGER HAS ROOM FOR, however large the win', async () => {
      /**
       * The case that was refused. 1.2M on a day whose net is -600,000 leaves
       * the ledger at +600,000, well inside the cap, and clears the balance
       * bound (5,000,000 x 40) by three orders of magnitude. The only thing
       * that refused it was the absolute per-settlement ceiling, which for
       * roulette was the daily cap copied into a second place.
       *
       * Sabotage: put `1000000` back as roulette's maxWin and this fails.
       */
      await downBy(600000);
      expect(await attempt(as(PLAYER), 'users', PLAYER, spin(1200000)),
        'an honest win was refused on a day the player was losing').toBe('allowed');
    });

    it('STILL CAPS THE DAY, which is the bound that actually holds', async () => {
      // The half that must not move. Removing the per-write ceiling loosens
      // nothing about a day: the same -600,000 day cannot take a win that
      // would land the net above 1,000,000.
      await downBy(600000);
      expect(await attempt(as(PLAYER), 'users', PLAYER, spin(1600001)),
        'the day cap stopped holding when the per-write ceiling went').toBe('denied');
    });

    it('AND SLOTS KEEPS ITS OWN CEILING, which is not the ledger\'s', async () => {
      /**
       * Slots' 250,000 is MAX_WIN_MULT (500) x the largest bet (500) - derived
       * from the paytable, not borrowed from the ledger - so it must NOT be
       * given the day's headroom. A spin the machine cannot produce stays
       * refused even when the ledger would absorb it.
       */
      await seed('users', PLAYER, {
        coins: 5000000, gambDay: gambDay(), gambNet: -600000,
        slotsLastSpinAt: agoSeconds(60),
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(300000), slotsLastSpinAt: serverTimestamp(),
        gambDay: gambDay(), gambNet: increment(300000),
      }), 'slots was given the ledger headroom too').toBe('denied');
    });

    it('and two spins inside a second are still refused', async () => {
      // The rate limit is the OTHER thing that can refuse a win, and it is
      // working as designed - worth pinning, because it is now the only
      // remaining way an honest-looking payout gets turned down.
      await downBy(0, { rouletteLastSpinAt: new Date() });
      expect(await attempt(as(PLAYER), 'users', PLAYER, spin(3500))).toBe('denied');
    });
  });

  it('refuses a ledger reset the player picked the day for', async () => {
    // A ledger whose reset the writer chooses is not a ledger.
    await seed('users', PLAYER, {
      coins: 5000, gambDay: gambDay(), gambNet: 999000,
      slotsLastSpinAt: agoSeconds(60),
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(200000), slotsLastSpinAt: serverTimestamp(),
      gambDay: 29991231, gambNet: 200000,
    })).toBe('denied');
  });

  it('lets the ledger roll over on a genuinely new day', async () => {
    await seed('users', PLAYER, {
      coins: 5000, gambDay: 20200101, gambNet: 1000000,
      slotsLastSpinAt: agoSeconds(60),
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(400), slotsLastSpinAt: serverTimestamp(),
      gambDay: gambDay(), gambNet: 400,
    })).toBe('allowed');
  });

  it('records losses against the ledger as well as wins', async () => {
    await seed('users', PLAYER, {
      coins: 5000, gambDay: gambDay(), gambNet: 400,
      crapsLastRollAt: agoSeconds(60),
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(-250), crapsLastRollAt: serverTimestamp(),
      gambDay: gambDay(), gambNet: increment(-250),
    })).toBe('allowed');
  });

  it('refuses a payout that skips the ledger entirely', async () => {
    await seed('users', PLAYER, { coins: 5000 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(400), slotsLastSpinAt: serverTimestamp(),
    })).toBe('denied');
  });
});

// ── WORD HUNT ───────────────────────────────────────────────────────────────

describe('Word Hunt payouts', () => {
  it('pays a finished round', async () => {
    await seed('users', PLAYER, { coins: 500 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(120), whFunLastAwardAt: serverTimestamp(),
      whFunDate: '2026-08-11', whFunEarnedToday: 120,
    })).toBe('allowed');
  });

  it('PAYS A QUICK REPLAY — the reported "Word Hunt doesn\'t pay"', async () => {
    // Quitting a round keeps the words found and still pays, so a player who
    // quit a bad board and started another was inside the old 30-second
    // cooldown and was refused. They saw a score, saw no coins, and were told
    // 25 points earns 1 coin.
    await seed('users', PLAYER, {
      coins: 500, whFunLastAwardAt: agoSeconds(15),
      whFunDate: '2026-08-11', whFunEarnedToday: 120,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(80), whFunLastAwardAt: serverTimestamp(),
      whFunDate: '2026-08-11', whFunEarnedToday: 200,
    })).toBe('allowed');
  });

  it('still refuses a hammered replay', async () => {
    await seed('users', PLAYER, {
      coins: 500, whFunLastAwardAt: agoSeconds(2),
      whFunDate: '2026-08-11', whFunEarnedToday: 120,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(80), whFunLastAwardAt: serverTimestamp(),
      whFunDate: '2026-08-11', whFunEarnedToday: 200,
    })).toBe('denied');
  });

  it('refuses a round paying more than one round can be worth', async () => {
    await seed('users', PLAYER, { coins: 500 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(1501), whFunLastAwardAt: serverTimestamp(),
      whFunDate: '2026-08-11', whFunEarnedToday: 1501,
    })).toBe('denied');
  });

  it('holds the DAILY BOARD to its slower gap', async () => {
    await seed('users', PLAYER, { coins: 500, whFunLastAwardAt: agoSeconds(15) });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(1500), whFunLastAwardAt: serverTimestamp(), whEarnedToday: 1500,
    })).toBe('denied');

    await seed('users', PLAYER, { coins: 500, whFunLastAwardAt: agoSeconds(45) });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(1500), whFunLastAwardAt: serverTimestamp(), whEarnedToday: 1500,
    })).toBe('allowed');
  });

  /**
   * ── THE DAILY BOARD IS ONE ROUND A DAY IN THE RULE TOO ───────────────────
   *
   * The gap above used to be its only bound - 1,500 per 30 seconds to a
   * script, against one board a day for a person. Found by the security
   * sweep. The total is keyed on the day of the last award's SERVER stamp,
   * so there is no date string to reset it with.
   */
  it('[sweep] REFUSES A SECOND DAILY-BOARD PAYOUT ON THE SAME DAY', async () => {
    await seed('users', PLAYER, { coins: 500, whFunLastAwardAt: agoSeconds(60), whEarnedToday: 1500 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(100), whFunLastAwardAt: serverTimestamp(), whEarnedToday: 1600,
    })).toBe('denied');
    // And the total cannot be left behind or restarted by hand.
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(100), whFunLastAwardAt: serverTimestamp(), whEarnedToday: 100,
    })).toBe('denied');
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(100), whFunLastAwardAt: serverTimestamp(),
    })).toBe('denied');
  });

  it('[sweep] pays the daily board again on a new day, off the stamp', async () => {
    await seed('users', PLAYER, { coins: 500, whFunLastAwardAt: agoSeconds(2 * 86400), whEarnedToday: 1500 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(1500), whFunLastAwardAt: serverTimestamp(), whEarnedToday: 1500,
    })).toBe('allowed');
  });

  it('[sweep] a NEW DATE STRING no longer resets the for-fun allowance', async () => {
    // whFunDate used to decide the day, and the writer chose it. The rule
    // itself said so - "someone writing to Firestore by hand can reset their
    // own allowance by changing it". It now ignores the string.
    await seed('users', PLAYER, {
      coins: 500, whFunLastAwardAt: agoSeconds(60),
      whFunDate: '2026-08-11', whFunEarnedToday: 5000,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(100), whFunLastAwardAt: serverTimestamp(),
      whFunDate: '2026-08-12', whFunEarnedToday: 100,
    })).toBe('denied');
  });

  it('refuses a for-fun payout past the daily allowance', async () => {
    // Ten short of the allowance, asking for a hundred. The numbers are READ
    // from FUN_DAILY_COIN_CAP, not typed: they were typed as 4,990 and 5,090,
    // and raising the allowance to 50,000 turned this case into a payout the
    // rule should ALLOW — so it reported the cap as broken when the cap was
    // working. A case about the edge has to move when the edge moves.
    await seed('users', PLAYER, {
      coins: 500, whFunLastAwardAt: agoSeconds(60),
      whFunDate: '2026-08-11', whFunEarnedToday: FUN_DAILY_COIN_CAP - 10,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(100), whFunLastAwardAt: serverTimestamp(),
      whFunDate: '2026-08-11', whFunEarnedToday: FUN_DAILY_COIN_CAP + 90,
    })).toBe('denied');
  });
});

// ── THE MARKETPLACE ─────────────────────────────────────────────────────────

describe('marketplace', () => {
  const LISTING = `${OTHER}__frame_copper`;

  const openListing = (extra = {}) => seed('listings', LISTING, {
    sellerUid: OTHER, sellerName: 'Them', itemId: 'frame_copper', kind: 'coins',
    price: 25000, wantItemId: '', status: 'open', createdAt: new Date(), ...extra,
  });

  it('lets a seller escrow an item they own', async () => {
    await seed('users', PLAYER, { coins: 500, inventory: ['frame_copper'], equipped: {} });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      inventory: arrayRemove('frame_copper'), equipped: {},
      mktRef: `${PLAYER}__frame_copper`, mktAt: serverTimestamp(),
    })).toBe('allowed');
  });

  it('lets a buyer pay the asking price and take the item', async () => {
    await openListing();
    await seed('users', OTHER, { coins: 0, inventory: [], equipped: {} });
    await seed('users', PLAYER, { coins: 100000, inventory: [], equipped: {}, mktAt: agoSeconds(60) });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(-25000), inventory: arrayUnion('frame_copper'),
      mktRef: LISTING, mktAt: serverTimestamp(),
    })).toBe('allowed');
  });

  it('refuses a buyer who pays less than the asking price', async () => {
    await openListing();
    await seed('users', OTHER, { coins: 0, inventory: [] });
    await seed('users', PLAYER, { coins: 100000, inventory: [], mktAt: agoSeconds(60) });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(-1), inventory: arrayUnion('frame_copper'),
      mktRef: LISTING, mktAt: serverTimestamp(),
    })).toBe('denied');
  });

  it('refuses a buyer taking an item the seller still holds', async () => {
    // The escrow check. Without it, a seller could cancel a listing without
    // deleting it and sell a second copy of something they still own.
    await openListing();
    await seed('users', OTHER, { coins: 0, inventory: ['frame_copper'] });
    await seed('users', PLAYER, { coins: 100000, inventory: [], mktAt: agoSeconds(60) });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(-25000), inventory: arrayUnion('frame_copper'),
      mktRef: LISTING, mktAt: serverTimestamp(),
    })).toBe('denied');
  });

  it('refuses collecting a sale that never happened', async () => {
    await seed('listings', `${PLAYER}__ball_aurora`, {
      sellerUid: PLAYER, sellerName: 'Me', itemId: 'ball_aurora', kind: 'coins',
      price: 10000, wantItemId: '', status: 'open', createdAt: new Date(),
    });
    await seed('users', PLAYER, { coins: 500, inventory: [], mktAt: agoSeconds(60) });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(10000), mktRef: `${PLAYER}__ball_aurora`, mktAt: serverTimestamp(),
    })).toBe('denied');
  });

  // ── COLLECTING A SALE IS A BATCH, AND HAS TO BE ──────────────────────────
  //
  // The credit is now only valid if the listing is GONE once the batch lands
  // (see mktConsumed). It used to be valid against a listing that merely said
  // `sold`, and the delete that made it a one-shot lived in the client's batch
  // as a convention rather than a rule — so re-sending the credit without the
  // delete paid the listed price again, every three seconds, for ever.
  //
  // These write the batch the client actually writes (collectSale in
  // marketplace.js), rather than the user half on its own, which is why they
  // go through writeBatch instead of `attempt`.
  const collect = async (uid, listingId, fields, { deleteListing = true } = {}) => {
    const db = as(uid);
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), fields);
    if (deleteListing) batch.delete(doc(db, 'listings', listingId));
    try { await batch.commit(); return 'allowed'; } catch { return 'denied'; }
  };

  it('lets a seller collect a real sale', async () => {
    await seed('listings', `${PLAYER}__ball_aurora`, {
      sellerUid: PLAYER, sellerName: 'Me', itemId: 'ball_aurora', kind: 'coins',
      price: 10000, wantItemId: '', status: 'sold', buyerUid: OTHER, createdAt: new Date(),
    });
    await seed('users', PLAYER, { coins: 500, inventory: [], mktAt: agoSeconds(60) });
    expect(await collect(PLAYER, `${PLAYER}__ball_aurora`, {
      coins: increment(10000), mktRef: `${PLAYER}__ball_aurora`, mktAt: serverTimestamp(),
    })).toBe('allowed');
  });

  it('REFUSES A COLLECT THAT LEAVES THE LISTING STANDING', async () => {
    // THE HOLE, in one write. `mktCooled` (3s) and a 1,000,000 price ceiling
    // are a bound on ONE write, and this one could be repeated: an accomplice
    // flips any listing to `sold` for nothing, then the seller credits
    // themselves the ceiling every three seconds. Over a billion an hour, off
    // a 250-coin item. marketplace.js's own header says the bound is "at most
    // one listing's price, ONCE" — the `once` was never enforced anywhere.
    await seed('listings', `${PLAYER}__ball_aurora`, {
      sellerUid: PLAYER, sellerName: 'Me', itemId: 'ball_aurora', kind: 'coins',
      price: 10000, wantItemId: '', status: 'sold', buyerUid: OTHER, createdAt: new Date(),
    });
    await seed('users', PLAYER, { coins: 500, inventory: [], mktAt: agoSeconds(60) });
    expect(await collect(PLAYER, `${PLAYER}__ball_aurora`, {
      coins: increment(10000), mktRef: `${PLAYER}__ball_aurora`, mktAt: serverTimestamp(),
    }, { deleteListing: false })).toBe('denied');
  });

  it('REFUSES THE SAME SALE COLLECTED TWICE', async () => {
    // The property behind it, driven rather than reasoned about: the first
    // collect takes the listing with it, so the second has nothing to read and
    // an erroring rule denies — which is the answer a replay deserves.
    await seed('listings', `${PLAYER}__ball_aurora`, {
      sellerUid: PLAYER, sellerName: 'Me', itemId: 'ball_aurora', kind: 'coins',
      price: 10000, wantItemId: '', status: 'sold', buyerUid: OTHER, createdAt: new Date(),
    });
    await seed('users', PLAYER, { coins: 500, inventory: [], mktAt: agoSeconds(60) });
    const pay = () => collect(PLAYER, `${PLAYER}__ball_aurora`, {
      coins: increment(10000), mktRef: `${PLAYER}__ball_aurora`, mktAt: serverTimestamp(),
    });
    expect(await pay(), 'the honest collect was refused').toBe('allowed');
    expect(await pay(), 'the same sale paid twice').toBe('denied');
  });

  it('REFUSES A CANCEL THAT LEAVES THE LISTING STANDING', async () => {
    // The same one-shot, duplicating an ITEM rather than coins. Taking a
    // listing down handed the item back and left the listing OPEN, so the
    // copy could be laundered through somebody else's trade and the still-open
    // original would then sell a second copy of a 1-of-1.
    await seed('listings', `${PLAYER}__ball_aurora`, {
      sellerUid: PLAYER, sellerName: 'Me', itemId: 'ball_aurora', kind: 'coins',
      price: 10000, wantItemId: '', status: 'open', createdAt: new Date(),
    });
    await seed('users', PLAYER, { coins: 500, inventory: [], equipped: {}, mktAt: agoSeconds(60) });
    const takeBack = (del) => collect(PLAYER, `${PLAYER}__ball_aurora`, {
      inventory: arrayUnion('ball_aurora'), equipped: {},
      mktRef: `${PLAYER}__ball_aurora`, mktAt: serverTimestamp(),
    }, { deleteListing: del });
    expect(await takeBack(false), 'the item came back and the listing stayed up')
      .toBe('denied');
    expect(await takeBack(true), 'an honest cancel was refused').toBe('allowed');
  });

  it('refuses a listing for an item the seller does not own', async () => {
    await seed('users', PLAYER, { coins: 500, inventory: [] });
    try {
      await setDoc(doc(as(PLAYER), 'listings', `${PLAYER}__frame_copper`), {
        sellerUid: PLAYER, sellerName: 'Me', itemId: 'frame_copper', kind: 'coins',
        price: 25000, wantItemId: '', status: 'open', createdAt: serverTimestamp(),
      });
      expect.unreachable('a listing was created for an unowned item');
    } catch (e) {
      expect(String(e.code || e.message)).toMatch(/permission-denied/);
    }
  });
});

// ── SLOTS JACKPOTS ──────────────────────────────────────────────────────────

/**
 * The tier amounts and the pot's base and ceiling are written twice — once in
 * JavaScript, once as literals here — and a mismatch does not error. The client
 * plays the celebration, credits the coins locally, and the server refuses the
 * write: the player sees a Major win and gets no money. There was no coverage
 * of any of it.
 */
describe('slots jackpots', () => {
  const POT = 4000000;
  const potState = async (amount = POT) =>
    seed('slotsJackpot', 'state', { amount, lastGrowthDate: '2026-01-01' });
  // ── EVERY JACKPOT WIN NOW CARRIES THE DAILY GAMBLING LEDGER ───────────────
  //
  // Both jackpot clauses were the only casino paths left off it. A one-second
  // cooldown is not a bound: the Major tier on a timer was 14,000 a second,
  // and the grand tier paid the pot's whole amount every second against a pot
  // nothing required to be reset. `gambleLedgerOk` is the ceiling many writes
  // cannot climb past, and it was already built.
  const gambDay = () => {
    const n = new Date();
    return n.getUTCFullYear() * 10000 + (n.getUTCMonth() + 1) * 100 + n.getUTCDate();
  };
  /** A win of `amount`, from a balance of `from`, with the ledger it needs. */
  const won = (fields, amount = 0) => ({
    slotsJackpotWonAt: serverTimestamp(),
    gambDay: gambDay(), gambNet: amount, ...fields,
  });

  beforeEach(async () => {
    await potState();
    // slotsLastBet is what the stake writes before every paid spin, and what
    // the tier clauses multiply - a top-bet player here, so the amounts read
    // out of the rule are the top-bet ones.
    await seed('users', PLAYER, { coins: 5000, slotsJackpotWonAt: agoSeconds(60), slotsLastBet: 500 });
  });

  // The tier amounts, read out of the rule itself. Typed here as literals they
  // went stale every time the machine was re-tuned, and a stale ALLOWED case is
  // the worst kind: it asserts the rule takes an amount the game no longer
  // pays, and says nothing about the one it does.
  const STAKE = 500;
  const tierAmounts = (() => {
    const body = ruleBody('isValidJackpotFixedTierWin');
    // Multiples of slotsLastBet now: `dCoins == N * before.get('slotsLastBet', 0)`.
    const grab = (flag) => STAKE * Number(
      new RegExp(`dCoins == (\\d+) \\* before\\.get\\('slotsLastBet', 0\\) && d${flag} == 1`).exec(body)[1],
    );
    return { mini: grab('Mini'), minor: grab('Minor'), major: grab('Major') };
  })();

  it('PAYS MINI AT ITS CURRENT AMOUNT', async () => {
    expect(tierAmounts.mini, 'no mini amount found in the rule').toBeGreaterThan(0);
    expect(await attempt(as(PLAYER), 'users', PLAYER, won({
      coins: increment(tierAmounts.mini), slotsMiniWins: increment(1),
    }, tierAmounts.mini))).toBe('allowed');
  });

  it('REFUSES THE OLD MINI AMOUNT — proof the two files moved together', async () => {
    // If the rules had been left behind, this would pass and the real amount
    // would be the one refused.
    expect(await attempt(as(PLAYER), 'users', PLAYER, won({
      coins: increment(15000), slotsMiniWins: increment(1),
    }, 15000))).toBe('denied');
  });

  it('pays minor and major at their amounts', async () => {
    expect(await attempt(as(PLAYER), 'users', PLAYER, won({
      coins: increment(tierAmounts.minor), slotsMinorWins: increment(1),
    }, tierAmounts.minor))).toBe('allowed');
    await seed('users', OTHER, { coins: 5000, slotsJackpotWonAt: agoSeconds(60), slotsLastBet: 500 });
    expect(await attempt(as(OTHER), 'users', OTHER, won({
      coins: increment(tierAmounts.major), slotsMajorWins: increment(1),
    }, tierAmounts.major))).toBe('allowed');
  });

  it('PAYS THE MULTIPLE OF THE BET YOU ACTUALLY STAKED, not the top one', async () => {
    // A 25-coin player's Mini is 100, and claiming the 500-coin player's
    // 2,000 on the same counter is refused - the rule reads slotsLastBet,
    // which only the stake writes.
    await seed('users', OTHER, { coins: 5000, slotsJackpotWonAt: agoSeconds(60), slotsLastBet: 25 });
    expect(await attempt(as(OTHER), 'users', OTHER, won({
      coins: increment(100), slotsMiniWins: increment(1),
    }, 100))).toBe('allowed');
    await seed('users', OTHER, { coins: 5000, slotsJackpotWonAt: agoSeconds(60), slotsLastBet: 25 });
    expect(await attempt(as(OTHER), 'users', OTHER, won({
      coins: increment(2000), slotsMiniWins: increment(1),
    }, 2000)), 'a small-stake player claimed the top-stake Mini').toBe('denied');
    // And no stake on record means no tier to claim.
    await seed('users', OTHER, { coins: 5000, slotsJackpotWonAt: agoSeconds(60) });
    expect(await attempt(as(OTHER), 'users', OTHER, won({
      coins: increment(2000), slotsMiniWins: increment(1),
    }, 2000))).toBe('denied');
  });

  it('REFUSES A BIGGER TIER’S MONEY FOR A SMALLER TIER’S COUNTER', async () => {
    // The whole reason each tier is gated on its own counter.
    expect(await attempt(as(PLAYER), 'users', PLAYER, won({
      coins: increment(20000), slotsMiniWins: increment(1),
    }, 20000))).toBe('denied');
  });

  // ── THE GRAND TIER IS NOT A CLIENT WRITE ANY MORE ────────────────────────
  //
  // It used to be: the client wrote itself the live pot, reset the pot, and the
  // rule bounded it to one a day. That is the hole a rule cannot close — a
  // forged "five diamonds" and a real one are the same write — so the tier is
  // drawn and paid by the rollSlotsJackpot Cloud Function now, and the rules
  // refuse a client grand win outright. slotsGrandWins/slotsGrandAt have no
  // self-update clause, so any write of them falls through to denied.
  const grand = (amount, over = {}) => ({
    coins: increment(amount), slotsGrandWins: increment(1),
    slotsJackpotWonAt: serverTimestamp(), slotsGrandAt: serverTimestamp(), ...over,
  });

  it('REFUSES A CLIENT GRAND WIN, EVEN ONE THAT MATCHES THE LIVE POT', async () => {
    // The exact write the old rule allowed: coins up by the pot, the grand
    // counter bumped, the stamps set. It is denied now because no clause writes
    // slotsGrandWins — the Admin SDK is the only path, and it bypasses rules.
    expect(await attempt(as(PLAYER), 'users', PLAYER, grand(POT))).toBe('denied');
  });

  it('REFUSES A CLIENT GRAND WIN DRESSED AS THE GAMBLING LEDGER', async () => {
    // The other shape somebody would try: carry the daily ledger fields too, so
    // it looks like an ordinary casino settlement. Still denied — slotsGrandWins
    // is in the affected keys and no clause admits it.
    expect(await attempt(as(PLAYER), 'users', PLAYER,
      grand(POT, { gambDay: gambDay(), gambNet: POT }))).toBe('denied');
  });

  it('REFUSES A JACKPOT THAT LEAVES THE LEDGER ALONE', async () => {
    // The obvious way round the fixed-tier bound: take the money and do not
    // write the ledger.
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      slotsJackpotWonAt: serverTimestamp(),
      coins: increment(tierAmounts.major), slotsMajorWins: increment(1),
    })).toBe('denied');
  });

  it('REFUSES A FIXED TIER PAST THE DAY’S GAMBLING CEILING', async () => {
    await seed('users', PLAYER, {
      slotsLastBet: 500, coins: 5000, slotsJackpotWonAt: agoSeconds(60),
      gambDay: gambDay(), gambNet: 1000000,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      slotsJackpotWonAt: serverTimestamp(),
      coins: increment(tierAmounts.major), slotsMajorWins: increment(1),
      gambDay: gambDay(), gambNet: 1000000 + tierAmounts.major,
    })).toBe('denied');
  });

  it('REFUSES A LEDGER STAMPED WITH A DAY THAT IS NOT TODAY', async () => {
    await seed('users', PLAYER, {
      slotsLastBet: 500, coins: 5000, slotsJackpotWonAt: agoSeconds(60),
      gambDay: gambDay(), gambNet: 1000000,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      slotsJackpotWonAt: serverTimestamp(),
      coins: increment(tierAmounts.major), slotsMajorWins: increment(1),
      gambDay: gambDay() + 1, gambNet: tierAmounts.major,
    })).toBe('denied');
  });

  it('refuses a second jackpot inside the cooldown', async () => {
    await seed('users', PLAYER, { coins: 5000, slotsJackpotWonAt: new Date() });
    expect(await attempt(as(PLAYER), 'users', PLAYER, won({
      coins: increment(2000), slotsMiniWins: increment(1),
    }, 2000))).toBe('denied');
  });

  // ── THE STAKE THAT PAYS FOR A SERVER JACKPOT DRAW ────────────────────────
  //
  // The phone debits the spin's cost before the reels turn (isValidSlotsBet),
  // so the Cloud Function has a paid draw to roll. The debit must be at least
  // the bet it records, so a player cannot claim high odds on a cheap stake.
  describe('the slots stake', () => {
    // A fresh stamp so the 1s cooldown is clear.
    const staked = (fields) => ({
      slotsBetAt: serverTimestamp(), gambDay: gambDay(), ...fields,
    });
    beforeEach(async () => {
      await seed('users', PLAYER, {
        slotsLastBet: 500, coins: 5000, slotsBetAt: agoSeconds(60), gambDay: gambDay(), gambNet: 0,
      });
    });

    it('TAKES AN ORDINARY BET — coins down by exactly the bet', async () => {
      expect(await attempt(as(PLAYER), 'users', PLAYER, staked({
        coins: increment(-50), slotsLastBet: 50, gambNet: -50,
      }))).toBe('allowed');
    });

    it('takes a boosted stake — more than the bet is fine', async () => {
      // A boost costs 6x the bet; the debit exceeds the recorded bet, which the
      // rule allows (dCoins <= -bet).
      expect(await attempt(as(PLAYER), 'users', PLAYER, staked({
        coins: increment(-300), slotsLastBet: 50, gambNet: -300,
      }))).toBe('allowed');
    });

    it('REFUSES A BET RECORDED HIGHER THAN THE COINS PAID', async () => {
      // The whole point: claiming a 500 bet (max jackpot odds) while paying 1.
      expect(await attempt(as(PLAYER), 'users', PLAYER, staked({
        coins: increment(-1), slotsLastBet: 500, gambNet: -1,
      }))).toBe('denied');
    });

    it('refuses a bet outside the machine’s range', async () => {
      expect(await attempt(as(PLAYER), 'users', PLAYER, staked({
        coins: increment(-600), slotsLastBet: 600, gambNet: -600,
      }))).toBe('denied');
    });

    it('refuses a stake that does not stamp the server clock', async () => {
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(-50), slotsLastBet: 50, gambDay: gambDay(), gambNet: -50,
      })).toBe('denied');
    });

    it('refuses a “stake” that actually pays the player', async () => {
      // A debit is negative; a positive dCoins is a payout wearing the stake's
      // clothes, and dCoins <= -bet refuses it.
      expect(await attempt(as(PLAYER), 'users', PLAYER, staked({
        coins: increment(50), slotsLastBet: 50, gambNet: 50,
      }))).toBe('denied');
    });
  });

  describe('the pot itself', () => {
    // ── EVERY DATE HERE COMES FROM THE CLOCK, BECAUSE THE RULE'S DOES ────────
    //
    // `lastGrowthDate` used to be any string the writer liked. It is now
    // required to be the server's own day — or the day before it, because the
    // app stamps a Chicago-local date and rules only have UTC. Hardcoding
    // '2026-01-02' here would have been fine against the old rule and is now
    // simply "some day that is not today", which is what most of these assert.
    const utcDay = (offset = 0) =>
      new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
    const TODAY = utcDay(0);
    const YESTERDAY = utcDay(-1);
    // The step the rule hardcodes, read out of the rule rather than typed —
    // the same reason the tier amounts above are read rather than typed.
    const STEP = Number(/let grown = now \+ (\d+);/.exec(RULES_TEXT)[1]);
    // A stored date far enough back that TODAY is unambiguously greater.
    const potState = async (amount = POT) =>
      seed('slotsJackpot', 'state', { amount, lastGrowthDate: '2000-01-01' });

    beforeEach(async () => { await potState(); });

    it('grows by a day at a time', async () => {
      expect(await attempt(as(PLAYER), 'slotsJackpot', 'state', {
        amount: POT + STEP, lastGrowthDate: TODAY,
      })).toBe('allowed');
    });

    it('accepts YESTERDAY’S UTC DAY — the Chicago evening case', async () => {
      // The app stamps a Chicago-local date and Chicago is five or six hours
      // behind UTC, so anything written after 6pm Central carries what UTC
      // already calls yesterday. Refusing it would refuse most of the writes
      // this house actually makes — and silently, inside a catch.
      expect(await attempt(as(PLAYER), 'slotsJackpot', 'state', {
        amount: POT + STEP, lastGrowthDate: YESTERDAY,
      })).toBe('allowed');
    });

    // ── THE POT WAS WORTH 25,000,000 ON DEMAND ────────────────────────────
    //
    // Growth asked for a bigger amount, a step that was a whole multiple of
    // 25,000, a ceiling of 25,000,000, and a `lastGrowthDate` lexically
    // greater than the stored one. Every one of those is a field the writer
    // supplies, and NOTHING bounded the size of the step — so base to ceiling
    // was one legal write. The grand-win clause then paid it out honestly,
    // because the pot really was that big, once a second.
    it('REFUSES A SINGLE WRITE THAT JUMPS THE POT TO ITS CEILING', async () => {
      expect(await attempt(as(PLAYER), 'slotsJackpot', 'state', {
        amount: 25000000, lastGrowthDate: TODAY,
      })).toBe('denied');
    });

    it('REFUSES A DATE THE WRITER INVENTED', async () => {
      // The other half of it: with the step now fixed, an attacker's route
      // back to a big pot is many small writes — which only works if they can
      // keep advancing the date themselves.
      expect(await attempt(as(PLAYER), 'slotsJackpot', 'state', {
        amount: POT + STEP, lastGrowthDate: '2099-12-31',
      })).toBe('denied');
    });

    it('REFUSES A RESET STAMPED WITH A DATE THAT FREEZES THE POT FOR EVER', async () => {
      // Not theft — vandalism, and permanent. The reset branch never checked
      // the date, so anyone could set the pot to base with '9999-99-99' and no
      // real date would ever be greater. Growth would stop for good and
      // nothing in the app could undo it.
      expect(await attempt(as(PLAYER), 'slotsJackpot', 'state', {
        amount: 1000000, lastGrowthDate: '9999-99-99',
      })).toBe('denied');
    });

    it('REFUSES A SECOND DAY’S GROWTH ON THE SAME DAY', async () => {
      await seed('slotsJackpot', 'state', { amount: POT, lastGrowthDate: TODAY });
      expect(await attempt(as(PLAYER), 'slotsJackpot', 'state', {
        amount: POT + STEP, lastGrowthDate: TODAY,
      })).toBe('denied');
    });

    it('REFUSES GROWTH PAST THE CEILING', async () => {
      await seed('slotsJackpot', 'state', { amount: 25000000, lastGrowthDate: '2000-01-01' });
      expect(await attempt(as(PLAYER), 'slotsJackpot', 'state', {
        amount: 25000000 + STEP, lastGrowthDate: TODAY,
      })).toBe('denied');
    });

    it('pins a step that would overshoot the ceiling to the ceiling', async () => {
      await seed('slotsJackpot', 'state', {
        amount: 25000000 - STEP + 25000, lastGrowthDate: '2000-01-01',
      });
      expect(await attempt(as(PLAYER), 'slotsJackpot', 'state', {
        amount: 25000000, lastGrowthDate: TODAY,
      })).toBe('allowed');
    });

    it('allows growth right up to the ceiling', async () => {
      await seed('slotsJackpot', 'state', { amount: 25000000 - STEP, lastGrowthDate: '2000-01-01' });
      expect(await attempt(as(PLAYER), 'slotsJackpot', 'state', {
        amount: 25000000, lastGrowthDate: TODAY,
      })).toBe('allowed');
    });

    it('refuses a step that is not the day’s growth', async () => {
      expect(await attempt(as(PLAYER), 'slotsJackpot', 'state', {
        amount: POT + STEP + 1, lastGrowthDate: TODAY,
      })).toBe('denied');
    });

    it('refuses growth that does not advance the date', async () => {
      await seed('slotsJackpot', 'state', { amount: POT, lastGrowthDate: TODAY });
      expect(await attempt(as(PLAYER), 'slotsJackpot', 'state', {
        amount: POT + STEP, lastGrowthDate: YESTERDAY,
      })).toBe('denied');
    });

    it('REFUSES A CLIENT RESET OF A FULL POT — that is the server’s now', async () => {
      // The reset to base used to be a client write gated on a win beside it.
      // The grand tier is the Cloud Function's now and it resets the pot with
      // the Admin SDK (which bypasses these rules), so a client reset of a pot
      // that is AT OR ABOVE the base is refused outright — the below-base lift
      // is the only client reset the rules still allow.
      await potState(POT);
      expect(await attempt(as(PLAYER), 'slotsJackpot', 'state', {
        amount: 1000000, lastGrowthDate: TODAY,
      }), 'a client flattened a full pot').toBe('denied');
    });

    it('ALLOWS LIFTING A BELOW-BASE POT STRAIGHT TO THE BASE', async () => {
      // The live pot was sitting at 450,000 when the base became a million.
      // Ordinary growth is gated on the date advancing, so the catch-up leans
      // on the reset branch instead — which takes exactly the base, on any day
      // the server agrees is today. If this were refused the pot would stay
      // under its advertised floor and nothing would say so.
      await potState(450000);
      expect(await attempt(as(PLAYER), 'slotsJackpot', 'state', {
        amount: 1000000, lastGrowthDate: TODAY,
      })).toBe('allowed');
    });

    it('refuses a reset to some other number', async () => {
      expect(await attempt(as(PLAYER), 'slotsJackpot', 'state', {
        amount: 250000, lastGrowthDate: TODAY,
      })).toBe('denied');
    });
  });
});

// ── BLACKJACK PAYOUT ────────────────────────────────────────────────────────

/**
 * THE TABLE MUST BE ABLE TO PAY OUT. This had no coverage at all, and a table
 * that cannot pay does not fail loudly — it sticks.
 *
 * The payout runs in one transaction that settles every seat and then moves
 * the table to 'betting'. If the rule refuses ONE seat's coin write, the whole
 * transaction throws, the client swallows it as ordinary contention, and the
 * next tick retries it a second later, forever. Nothing errors, nothing is
 * logged; the table simply says "paying out" and never stops. And because
 * standing up mid-round only flags the seat — startBettingPhase is what
 * actually frees it — every player at that table is also stuck in their chair.
 *
 * The specific hole: a busted hand is a certain loss the moment it happens, so
 * the busting player deducts it immediately rather than waiting for every
 * other seat and the dealer. `lastNetChange` still carries that hand's full
 * -bet, so the payout adds the already-taken amount back. The settlement rule
 * did not know that term existed and expected the un-adjusted arithmetic.
 */
describe('blackjack payout', () => {
  const ROUND = 7;

  // ── EVERY SETTLEMENT NOW CARRIES THE DAILY GAMBLING LEDGER ────────────────
  //
  // Blackjack was the one casino game not on it, and that is precisely why it
  // was the one that could be compounded: the per-write bound is `balance *
  // 120 + 5000`, so every win raises the next allowed win, and the table the
  // payout is checked against is written by clients too. A hundred coins
  // became twenty-one billion in four ordinary writes.
  //
  // `gambNet` must land on exactly the day's prior net plus THIS WRITE'S REAL
  // balance movement — not the notional delta the payout bound uses, which
  // has the already-taken bust added back into it. Seeds below carry no
  // `gambDay`, so the prior net is zero and the ledger figure is simply the
  // movement.
  const gambDay = () => {
    const n = new Date();
    return n.getUTCFullYear() * 10000 + (n.getUTCMonth() + 1) * 100 + n.getUTCDate();
  };
  /** A settlement write: land on `coins`, from a balance of `from`. */
  const settle = (coins, from, over = {}) => ({
    coins, bjLastSettledRound: ROUND,
    gambDay: gambDay(), gambNet: coins - from, ...over,
  });

  /** A table parked in payout with PLAYER in seat 0. */
  const table = (seat0 = {}) => ({
    phase: 'payout',
    roundNumber: ROUND,
    dealer: { cards: [] },
    seats: [
      {
        occupied: true, uid: PLAYER, name: 'P', bet: 0, lastNetChange: -500,
        hands: [{ bet: 500, status: 'bust', cards: [] }], ...seat0,
      },
      ...Array.from({ length: 5 }, () => ({ occupied: false, uid: null, hands: [], lastNetChange: null })),
    ],
  });

  it('PAYS A SEAT THAT NEVER BUSTED', async () => {
    // The plain case, and the one that always worked — a lost bet with no
    // instant deduction behind it.
    await seed('blackjackTables', 'main', table({
      lastNetChange: -500, hands: [{ bet: 500, status: 'stand', cards: [] }],
    }));
    await seed('users', PLAYER, { coins: 5000 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, settle(4500, 5000))).toBe('allowed');
  });

  it('PAYS A SEAT WHOSE BUST WAS ALREADY DEDUCTED — the stuck table', async () => {
    // The bug. 500 was taken the instant the hand busted, so the balance is
    // already 4,500; lastNetChange is still the full -500, so the settlement
    // adds the 500 back and lands on 4,500 — the same number, reached the only
    // way the client can reach it. The rule demanded 4,000.
    await seed('blackjackTables', 'main', table());
    await seed('users', PLAYER, { coins: 4500, bjBustRound: ROUND, bjBustPaid: 500 });
    // The balance does not move, so the ledger must not either — the bust
    // write already recorded that 500. Recording it again here would count an
    // honest player's loss twice and bring their daily cap down early.
    expect(await attempt(as(PLAYER), 'users', PLAYER, settle(4500, 4500))).toBe('allowed');
  });

  it('pays a seat that busted one half of a split and won the other', async () => {
    await seed('blackjackTables', 'main', table({
      lastNetChange: 0,
      hands: [
        { bet: 500, status: 'bust', cards: [] },
        { bet: 500, status: 'win', cards: [] },
      ],
    }));
    await seed('users', PLAYER, { coins: 4500, bjBustRound: ROUND, bjBustPaid: 500 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, settle(5000, 4500))).toBe('allowed');
  });

  it('REFUSES A REFUND FOR A BUST THAT WAS NEVER PAID', async () => {
    // The hole the fix must not open. Claiming the credit without having taken
    // the deduction is simply inventing coins.
    await seed('blackjackTables', 'main', table());
    await seed('users', PLAYER, { coins: 5000 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, settle(5000, 5000))).toBe('denied');
  });

  it('refuses a refund left over from an older round', async () => {
    await seed('blackjackTables', 'main', table());
    await seed('users', PLAYER, { coins: 4500, bjBustRound: ROUND - 1, bjBustPaid: 500 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, settle(4500, 4500))).toBe('denied');
  });

  it('refuses a settlement for a seat that is not yours', async () => {
    await seed('blackjackTables', 'main', table());
    await seed('users', OTHER, { coins: 5000 });
    expect(await attempt(as(OTHER), 'users', OTHER, settle(9000, 5000))).toBe('denied');
  });

  it('refuses paying the same round twice', async () => {
    // Written as a real second payment rather than a no-op. Re-sending the
    // identical numbers changes nothing, so the diff is empty and an ordinary
    // self-write clause lets it through — which proves nothing about whether
    // the round can be paid again.
    await seed('blackjackTables', 'main', table());
    await seed('users', PLAYER, {
      coins: 4500, bjBustRound: ROUND, bjBustPaid: 500, bjLastSettledRound: ROUND,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, settle(9000, 4500))).toBe('denied');
  });

  it('IS REFUSED ONCE THE TABLE HAS LEFT PAYOUT — the order the app sends in', async () => {
    /**
     * THE BUG EVERY OTHER TEST IN THIS BLOCK MISSED, and the reason it missed
     * it is visible three lines up: they all seed a table parked in 'payout'
     * and settle against it. The app did not do that.
     *
     * tick() committed startBettingPhase(t) INSIDE its transaction and sent
     * the settlement writes afterwards. This rule does its own get() of
     * blackjackTables/main and ends with `t.phase == 'payout' && t.roundNumber
     * == round` — and by the time the writes landed the live table said
     * 'betting' at roundNumber + 1 with every lastNetChange cleared. Every
     * payout in the game was refused, for every seat, on every round, and
     * settleRoundPayouts swallowed each refusal in a bare catch. The only
     * symptom was that nobody's coins ever moved.
     *
     * The fix is in the client — settle first, advance after — so what this
     * test pins is the CONSTRAINT the client has to respect. If someone
     * reorders it again, this says why they cannot.
     */
    await seed('blackjackTables', 'main', {
      phase: 'betting',
      roundNumber: ROUND + 1,
      dealer: { cards: [] },
      seats: [
        { occupied: true, uid: PLAYER, name: 'P', bet: 0, lastNetChange: null, hands: [] },
        ...Array.from({ length: 5 }, () => ({ occupied: false, uid: null, hands: [], lastNetChange: null })),
      ],
    });
    await seed('users', PLAYER, { coins: 5000 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, settle(5500, 5000)),
      'a settlement was accepted against a table that had already moved on')
      .toBe('denied');
  });

  it('LETS ANOTHER PLAYER AT THE TABLE DRIVE THE PAYOUT', async () => {
    // Any client ticks the table forward, so the settling write for one seat
    // is signed by whoever happened to be looking. If this were self-only, a
    // player who closed their tab mid-round would wedge the table for
    // everybody else.
    await seed('blackjackTables', 'main', table());
    await seed('users', PLAYER, { coins: 4500, bjBustRound: ROUND, bjBustPaid: 500 });
    expect(await attempt(as(OTHER), 'users', PLAYER, settle(4500, 4500))).toBe('allowed');
  });

  // ── TWO WRITES TO EMPTY ANYBODY'S ACCOUNT ─────────────────────────────────
  //
  // This clause cannot demand a self-write: the table is host-less, so
  // whoever ticks settles every seat (the test above is that write). It used
  // to demand nothing else either — and blackjackTables/main takes any shape
  // from any signed-in user. So: write a table holding a seat with the
  // victim's uid and a `lastNetChange` of minus their whole balance, then
  // write that balance to zero. Both writes look entirely ordinary.
  describe('a stranger settling somebody else', () => {
    it('REFUSES A STRANGER’S WRITE THAT TAKES COINS AWAY', async () => {
      await seed('blackjackTables', 'main', table({
        uid: PLAYER, lastNetChange: -1000000,
        hands: [{ bet: 1000000, status: 'stand', cards: [] }],
      }));
      await seed('users', PLAYER, { coins: 1000000 });
      expect(await attempt(as(OTHER), 'users', PLAYER, settle(0, 1000000))).toBe('denied');
    });

    it('REFUSES A STRANGER’S WRITE THAT TAKES EVEN ONE COIN', async () => {
      // The boundary. A drain rate is still a drain.
      await seed('blackjackTables', 'main', table({
        uid: PLAYER, lastNetChange: -1,
        hands: [{ bet: 1, status: 'stand', cards: [] }],
      }));
      await seed('users', PLAYER, { coins: 1000000 });
      expect(await attempt(as(OTHER), 'users', PLAYER, settle(999999, 1000000))).toBe('denied');
    });

    it('still lets a stranger PAY somebody — which is the point of the clause', async () => {
      await seed('blackjackTables', 'main', table({
        uid: PLAYER, lastNetChange: 500,
        hands: [{ bet: 500, status: 'win', cards: [] }],
      }));
      await seed('users', PLAYER, { coins: 5000 });
      expect(await attempt(as(OTHER), 'users', PLAYER, settle(5500, 5000))).toBe('allowed');
    });

    it('LETS THE ACCOUNT HOLDER TAKE THEIR OWN LOSS', async () => {
      // The cost of the clause, pinned so it stays exactly this size: the
      // loser's own client still settles the loss, so the only thing that
      // escapes is a non-bust loss by somebody who closed the app in the few
      // seconds before their own next tick.
      await seed('blackjackTables', 'main', table({
        uid: PLAYER, lastNetChange: -500,
        hands: [{ bet: 500, status: 'stand', cards: [] }],
      }));
      await seed('users', PLAYER, { coins: 5000 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, settle(4500, 5000))).toBe('allowed');
    });
  });

  // ── A HUNDRED COINS INTO TWENTY-ONE BILLION, IN FOUR WRITES ───────────────
  //
  // The payout was bounded ONLY at `balance * 120 + 5000` — right for one round
  // (the 21+3 suited-trips side bet pays 100:1 and there was no table limit),
  // and worth nothing across several, because each win raises the balance the
  // next bound is taken from. 100 → 17,100 → 2,074,100 → 248,897,100 →
  // 21,435,888,100. Every step needs a matching table, and any signed-in user
  // may write one.
  //
  // There are three bounds on a settlement now, and each one catches what the
  // others cannot: the balance-scaled bound stops a small account being paid a
  // large-but-under-500k number, `dCoins <= 500000` stops a rich one being paid
  // an enormous single write, and the daily ledger stops any number of legal
  // writes adding up. The tests below are written so that exactly one of the
  // three is doing the refusing in each case — two guards covering the same
  // case would make neither of them provably necessary.
  //
  // The daily gambling ledger is what a per-write bound cannot be: a ceiling
  // that many writes cannot climb past. It already existed for Craps, Roulette
  // and Slots. Blackjack was simply never put on it.
  describe('compounding a payout', () => {
    const win = (from, to) => {
      const net = to - from;
      return seed('blackjackTables', 'main', table({
        uid: PLAYER, lastNetChange: net,
        hands: [{ bet: from, status: 'win', cards: [] }],
      }));
    };

    it('REFUSES A PAYOUT PAST THE ABSOLUTE PER-ROUND CEILING', async () => {
      // 600,000 on a balance of 1,000,000 clears BOTH of the other bounds — it
      // is nowhere near `balance * 120 + 5000`, and 600,000 is comfortably
      // inside the day's 1,000,000 — so only `dCoins <= 500000` refuses it.
      //
      // That clause exists because the table now has a limit: MAX_BET 25,000
      // and side bets at 2,500 make the worst legitimate round 450,000, a
      // figure that does not move with anybody's balance. Before the limit no
      // such figure existed, which is why the bound had to scale and why a rich
      // account could be paid an enormous number in a single write.
      await win(1000000, 1600000);
      await seed('users', PLAYER, { coins: 1000000 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, settle(1600000, 1000000)))
        .toBe('denied');
    });

    it('still allows the worst round the table can really deal', async () => {
      // The other side of that boundary: 450,000 is the derived maximum — two
      // split hands doubled and won, insurance, and both side bets at their
      // limits — and a rule that refuses it wedges the table for whoever has
      // the best round of the year. See blackjackLimits.test.js, which
      // recomputes the figure from the paytable.
      await win(1000000, 1450000);
      await seed('users', PLAYER, { coins: 1000000 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, settle(1450000, 1000000)))
        .toBe('allowed');
    });

    it('REFUSES THE SECOND STEP ONCE THE DAY IS SPENT', async () => {
      // The compounding itself, not just one oversized write. The ledger is
      // already at the cap from earlier rounds, so a payout the per-write
      // bound would happily allow is refused anyway — which is the whole
      // difference between bounding a write and bounding a day.
      await win(1000000, 1500000);
      await seed('users', PLAYER, {
        coins: 1000000, gambDay: gambDay(), gambNet: 1000000,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: 1500000, bjLastSettledRound: ROUND,
        gambDay: gambDay(), gambNet: 1500000,
      })).toBe('denied');
    });

    it('REFUSES A SETTLEMENT THAT LEAVES THE LEDGER ALONE', async () => {
      // The obvious way round it: pay yourself and simply do not write the
      // ledger fields. The rule requires gambNet to land on exactly the prior
      // net plus this write's movement, so an untouched ledger is a mismatch.
      await win(5000, 100000);
      await seed('users', PLAYER, { coins: 5000 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: 100000, bjLastSettledRound: ROUND,
      })).toBe('denied');
    });

    it('REFUSES A SETTLEMENT THAT UNDER-REPORTS ITSELF TO THE LEDGER', async () => {
      // The subtler way: pay yourself 95,000 and tell the ledger it was 1.
      await win(5000, 100000);
      await seed('users', PLAYER, { coins: 5000 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: 100000, bjLastSettledRound: ROUND,
        gambDay: gambDay(), gambNet: 1,
      })).toBe('denied');
    });

    it('REFUSES A LEDGER STAMPED WITH A DAY THAT IS NOT TODAY', async () => {
      // And the way that would make the ceiling resettable at will: claim the
      // day rolled over. gambDay() in the rules comes from request.time.
      await win(5000, 100000);
      await seed('users', PLAYER, {
        coins: 5000, gambDay: gambDay(), gambNet: 1000000,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: 100000, bjLastSettledRound: ROUND,
        gambDay: gambDay() + 1, gambNet: 95000,
      })).toBe('denied');
    });

    it('still pays an ordinary winning hand', async () => {
      // The bound has to leave the game playable — a rule that refuses the
      // honest write wedges the whole table, not just one player.
      await win(5000, 5500);
      await seed('users', PLAYER, { coins: 5000 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, settle(5500, 5000))).toBe('allowed');
    });
  });

  // ── AND THE BUST DEDUCTION, WHICH IS ON THE LEDGER TOO ────────────────────
  describe('the instant bust deduction', () => {
    const bust = (over = {}) => ({
      coins: 4500, bjBustRound: ROUND, bjBustPaid: 500,
      gambDay: gambDay(), gambNet: -500, ...over,
    });

    it('takes a busted hand and records the loss', async () => {
      await seed('blackjackTables', 'main', table());
      await seed('users', PLAYER, { coins: 5000 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, bust())).toBe('allowed');
    });

    it('REFUSES A BUST DEDUCTION THAT DOES NOT TELL THE LEDGER', async () => {
      // Without this a player could take their losses off the ledger and
      // leave only the wins on it, which raises the ceiling their winnings
      // are measured against for the rest of the day.
      await seed('blackjackTables', 'main', table());
      await seed('users', PLAYER, { coins: 5000 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: 4500, bjBustRound: ROUND, bjBustPaid: 500,
      })).toBe('denied');
    });

    it('REFUSES A BUST DEDUCTION THAT REPORTS A GAIN', async () => {
      await seed('blackjackTables', 'main', table());
      await seed('users', PLAYER, { coins: 5000 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, bust({ gambNet: 500 }))).toBe('denied');
    });
  });
});

// ── WORD HUNT BOARDS ────────────────────────────────────────────────────────

describe('word hunt boards', () => {
  // A new cosmetic type means a new equip slot, and a slot the rules do not
  // name FAILS OPEN — the write is allowed and anybody can wear a board they
  // never bought. Nothing on any screen would look wrong. That is checked here
  // against the real engine rather than by reading the rules file, because the
  // rules file is what a text-matching test would be reading in both cases.
  const buy = (id, price) => ({ coins: increment(-price), inventory: arrayUnion(id) });

  it('sells a board at its price', async () => {
    await seed('users', PLAYER, { coins: 100000, inventory: [], equipped: {} });
    expect(await attempt(as(PLAYER), 'users', PLAYER, buy('board_galaxy', 20000))).toBe('allowed');
  });

  it('REFUSES A BOARD AT THE WRONG PRICE', async () => {
    await seed('users', PLAYER, { coins: 100000, inventory: [], equipped: {} });
    expect(await attempt(as(PLAYER), 'users', PLAYER, buy('board_galaxy', 1))).toBe('denied');
  });

  it('refuses a board that is not in the catalogue', async () => {
    await seed('users', PLAYER, { coins: 100000, inventory: [], equipped: {} });
    expect(await attempt(as(PLAYER), 'users', PLAYER, buy('board_freebie', 0))).toBe('denied');
  });

  it('equips a board you own', async () => {
    await seed('users', PLAYER, { coins: 100, inventory: ['board_galaxy'], equipped: {} });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      equipped: { wordBoard: 'board_galaxy' },
    })).toBe('allowed');
  });

  it('REFUSES A BOARD YOU NEVER BOUGHT', async () => {
    await seed('users', PLAYER, { coins: 100, inventory: [], equipped: {} });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      equipped: { wordBoard: 'board_galaxy' },
    })).toBe('denied');
  });

  it('lets you take a board off again', async () => {
    await seed('users', PLAYER, {
      coins: 100, inventory: ['board_galaxy'], equipped: { wordBoard: 'board_galaxy' },
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      equipped: { wordBoard: null },
    })).toBe('allowed');
  });
});

// ── ONE TAG AT A TIME ───────────────────────────────────────────────────────

describe('tags, of which you may hold one', () => {
  const buy = (id, price) => ({
    coins: increment(-price),
    inventory: arrayUnion(id),
  });

  it('sells a tag to somebody holding none', async () => {
    await seed('users', PLAYER, { coins: 100000, inventory: [] });
    expect(await attempt(as(PLAYER), 'users', PLAYER, buy('tag_goat', 15000))).toBe('allowed');
  });

  it('REFUSES a second tag', async () => {
    await seed('users', PLAYER, { coins: 100000, inventory: ['tag_goat'] });
    expect(await attempt(as(PLAYER), 'users', PLAYER, buy('tag_champ', 15000))).toBe('denied');
  });

  it('sells one again once the old one is gone', async () => {
    await seed('users', PLAYER, { coins: 100000, inventory: ['ball_aurora'] });
    expect(await attempt(as(PLAYER), 'users', PLAYER, buy('tag_champ', 15000))).toBe('allowed');
  });

  it('still sells any number of ordinary cosmetics', async () => {
    // The bar is on tags alone — a rule that caught everything would be the
    // worse bug, and a silent one.
    await seed('users', PLAYER, { coins: 500000, inventory: ['tag_goat', 'frame_copper'] });
    expect(await attempt(as(PLAYER), 'users', PLAYER, buy('ball_aurora', 10000))).toBe('allowed');
  });

  it('refuses a custom tag request from somebody already holding one', async () => {
    await seed('users', PLAYER, { coins: 500000, inventory: ['tag_goat'] });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(-50000), pendingCustomTag: 'mytag',
    })).toBe('denied');
  });
});

// ── THE NEW BOXES ───────────────────────────────────────────────────────────

describe('the Mythic and Eternal boxes', () => {
  // Both cost far more than any box before them, and the open rule bounds how
  // much one write may move. Those bounds were written when the dearest box
  // was 50,000 — left alone, every Eternal open would have been refused.
  const open = (spend, item) => ({
    coins: increment(-spend),
    lootOpens: increment(1),
    lootLastOpenAt: serverTimestamp(),
    inventory: arrayUnion(item),
  });

  it('lets a Mythic box be opened', async () => {
    await seed('users', PLAYER, { coins: 500000, inventory: [], lootOpens: 0 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, open(250000, 'frame_halo')))
      .toBe('allowed');
  });

  it('lets an ETERNAL box be opened — the write the old bound refused', async () => {
    await seed('users', PLAYER, { coins: 3000000, inventory: [], lootOpens: 0 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, open(1500000, 'frame_seraphim')))
      .toBe('allowed');
  });

  it('lets the dearest duplicate refund through — which is a break-even one', async () => {
    // An Eternal box can roll 3,000,000, but a duplicate now refunds the
    // item's price capped at the BOX's — see duplicateRefund — so the very
    // best a duplicate can do is give the 1,500,000 back. That write moves
    // coins by zero, and it still has to be allowed: it is an honest open.
    await seed('users', PLAYER, { coins: 100, inventory: ['frame_seraphim'], lootOpens: 0 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(0),
      lootOpens: increment(1),
      lootLastOpenAt: serverTimestamp(),
    })).toBe('allowed');
  });

  it('still refuses an open that takes more than the dearest box costs', async () => {
    await seed('users', PLAYER, { coins: 9000000, inventory: [], lootOpens: 0 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, open(1500001, 'frame_seraphim')))
      .toBe('denied');
  });

  it('grants the God pair for the Eternal box price, both halves at once', async () => {
    await seed('users', PLAYER, { coins: 3000000, inventory: [], lootOpens: 0 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(-1500000),
      lootOpens: increment(1),
      lootLastOpenAt: serverTimestamp(),
      inventory: arrayUnion('frame_eternal', 'banner_eternal'),
    })).toBe('allowed');
  });

  it('refuses the God pair to anyone already holding a piece', async () => {
    await seed('users', PLAYER, {
      coins: 3000000, inventory: ['frame_eternal'], lootOpens: 0,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(-1500000),
      lootOpens: increment(1),
      lootLastOpenAt: serverTimestamp(),
      inventory: arrayUnion('banner_eternal'),
    })).toBe('denied');
  });

  it('refuses the God pair at any price but the Eternal box\'s', async () => {
    // What makes "Eternal box only" true on the server rather than intended.
    await seed('users', PLAYER, { coins: 3000000, inventory: [], lootOpens: 0 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(-50000),
      lootOpens: increment(1),
      lootLastOpenAt: serverTimestamp(),
      inventory: arrayUnion('frame_eternal', 'banner_eternal'),
    })).toBe('denied');
  });

  it('still grants Dark Matter at the LEGENDARY price, not the new one', async () => {
    // Its clause shares a shape with the God one, and a blanket edit to the
    // God price silently moved this too. It costs 50,000 and always did.
    await seed('users', PLAYER, { coins: 3000000, inventory: [], lootOpens: 0 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(-50000),
      lootOpens: increment(1),
      lootLastOpenAt: serverTimestamp(),
      inventory: arrayUnion('frame_darkmatter', 'banner_darkmatter'),
    })).toBe('allowed');
  });

  // ── A BOX THAT PAYS OUT MORE THAN IT COST ─────────────────────────────────
  //
  // This was the cheapest exploit in the app. The open rule bounded coins at
  // [-1,500,000, +3,000,000] — the dearest box's PRICE at one end and the
  // dearest box's REWARD CEILING at the other — with nothing requiring the two
  // to be related and nothing requiring an item to be granted at all. So a
  // bare updateDoc that bumped `lootOpens` by one, stamped `lootLastOpenAt`
  // and added three million coins passed every clause. Once every three
  // seconds. Sixty million a minute, out of a browser console, on a document
  // the player is allowed to write to.
  //
  // The fix could not be a check — a duplicate is the only outcome that pays
  // coins and the only one that names nothing in the write, so there is no id
  // to price and no room in the expression budget to price it. It had to be a
  // bound, and the bound had to be made true in the game first: a duplicate
  // now refunds at most the box price, so a paid open can only ever move coins
  // DOWN.
  describe('an open that pays instead of costing', () => {
    it('REFUSES A BOX OPEN THAT GRANTS NOTHING AND PAYS THE CEILING', async () => {
      await seed('users', PLAYER, { coins: 100, inventory: [], lootOpens: 0 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(3000000),
        lootOpens: increment(1),
        lootLastOpenAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('REFUSES AN OPEN THAT PAYS EVEN ONE COIN MORE THAN IT COST', async () => {
      // The boundary, not a round number — a ceiling anywhere above zero is a
      // faucet, and the only question is how fast it runs.
      await seed('users', PLAYER, { coins: 100, inventory: ['frame_seraphim'], lootOpens: 0 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(1),
        lootOpens: increment(1),
        lootLastOpenAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('REFUSES AN OPEN THAT PAYS AND GRANTS AN ITEM AS WELL', async () => {
      // Granting a real item does not buy the write a positive balance. The
      // old rule let this through too, which is worse than the version above:
      // it is the exploit AND the cosmetic in one write.
      await seed('users', PLAYER, { coins: 100, inventory: [], lootOpens: 0 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(2000000),
        lootOpens: increment(1),
        lootLastOpenAt: serverTimestamp(),
        inventory: arrayUnion('frame_seraphim'),
      })).toBe('denied');
    });

    it('REFUSES A FREE BOX THAT PAYS MORE THAN THE DEAREST BOX A CHALLENGE GIVES', async () => {
      // The free clause used to layer "coins may not go down" ON TOP of the
      // paid clause's range, so it inherited the +3,000,000 ceiling — a
      // Legendary box won from a challenge could be cashed for sixty times
      // what it is worth. The two clauses now carry their own bounds.
      await seed('users', PLAYER, {
        coins: 100, inventory: [], lootOpens: 0,
        freeBoxes: { loot_legendary: 1 },
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(50001),
        lootOpens: increment(1),
        lootLastOpenAt: serverTimestamp(),
        'freeBoxes.loot_legendary': increment(-1),
      })).toBe('denied');
    });

    it('still lets a free box refund a duplicate up to the box price', async () => {
      // The other half of the bound, so that tightening it did not simply
      // break the honest write. A free Legendary duplicate pays 50,000.
      await seed('users', PLAYER, {
        coins: 100, inventory: ['frame_seraphim'], lootOpens: 0,
        freeBoxes: { loot_legendary: 1 },
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(50000),
        lootOpens: increment(1),
        lootLastOpenAt: serverTimestamp(),
        'freeBoxes.loot_legendary': increment(-1),
      })).toBe('allowed');
    });

    it('still refuses a free box that spends no counter', async () => {
      // Splitting the clause moved the `spent == 1` check; this is here so a
      // future tidy-up cannot drop it and leave the counter unspent.
      await seed('users', PLAYER, {
        coins: 100, inventory: [], lootOpens: 0,
        freeBoxes: { loot_legendary: 1 },
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(50000),
        lootOpens: increment(1),
        lootLastOpenAt: serverTimestamp(),
      })).toBe('denied');
    });
  });

  it('prices every new cosmetic, or the grant that hands one over is refused', async () => {
    await seed('users', PLAYER, { coins: 5000000, inventory: [], lootOpens: 0 });
    for (const id of ['trail_quasar', 'ball_oblivion', 'car_singularity',
      'explode_cataclysm', 'banner_horizon', 'frame_orbit',
      'trail_aeon', 'ball_eternity', 'car_eternity', 'explode_genesis',
      'banner_olympus', 'frame_laurel']) {
      await seed('users', PLAYER, { coins: 5000000, inventory: [], lootOpens: 0 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, open(250000, id)), `${id} unpriced`)
        .toBe('allowed');
    }
  });
});

// ── GOLF: PLAY FOR FUN ──────────────────────────────────────────────────────

describe('golf play for fun', () => {
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  const award = (over = {}) => ({
    coins: increment(45), dgLastHoleAwardAt: serverTimestamp(),
    dgFunDate: today(), dgFunEarnedToday: 45, ...over,
  });

  it('pays a birdie on a for-fun hole', async () => {
    await seed('users', PLAYER, { coins: 5000 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, award())).toBe('allowed');
  });

  it('adds to a total already running today', async () => {
    await seed('users', PLAYER, { coins: 5000, dgLastHoleAwardAt: agoSeconds(60), dgFunDate: today(), dgFunEarnedToday: 400 });
    expect(await attempt(as(PLAYER), 'users', PLAYER,
      award({ dgFunEarnedToday: 445 }))).toBe('allowed');
  });

  it('REFUSES a payout the running total does not account for', async () => {
    // The whole mechanism: coins and the total move together or not at all.
    // Without this the client could bank the coins and leave the total alone,
    // and the allowance would never run out.
    await seed('users', PLAYER, { coins: 5000, dgLastHoleAwardAt: agoSeconds(60), dgFunDate: today(), dgFunEarnedToday: 400 });
    expect(await attempt(as(PLAYER), 'users', PLAYER,
      award({ coins: increment(150), dgFunEarnedToday: 445 }))).toBe('denied');
  });

  it('REFUSES a total that would clear the day\'s cap', async () => {
    await seed('users', PLAYER, { coins: 5000, dgLastHoleAwardAt: agoSeconds(60), dgFunDate: today(), dgFunEarnedToday: 4990 });
    expect(await attempt(as(PLAYER), 'users', PLAYER,
      award({ dgFunEarnedToday: 5035 }))).toBe('denied');
  });

  it('lets the allowance start over on a new day - the day of the last STAMP', async () => {
    await seed('users', PLAYER, { coins: 5000, dgLastHoleAwardAt: agoSeconds(2 * 86400), dgFunDate: '2020-01-01', dgFunEarnedToday: 5000 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, award())).toBe('allowed');
  });

  it('[sweep] a NEW DATE STRING no longer starts the allowance over', async () => {
    // The day was decided by dgFunDate, which the writer chose; changing it
    // reset the 5,000 to zero. The stamp is the server's and cannot be.
    await seed('users', PLAYER, { coins: 5000, dgLastHoleAwardAt: agoSeconds(60), dgFunDate: today(), dgFunEarnedToday: 5000 });
    expect(await attempt(as(PLAYER), 'users', PLAYER,
      award({ dgFunDate: '2020-01-01', dgFunEarnedToday: 45 }))).toBe('denied');
  });

  it('refuses more than one hole can ever pay', async () => {
    // Shares the scored round's per-hole ceiling, so for-fun golf can never
    // be worth more per hole than the real thing.
    await seed('users', PLAYER, { coins: 5000 });
    expect(await attempt(as(PLAYER), 'users', PLAYER,
      award({ coins: increment(151), dgFunEarnedToday: 151 }))).toBe('denied');
  });

  it('rate-limits off server time, which cannot be forged', async () => {
    await seed('users', PLAYER, { coins: 5000, dgLastHoleAwardAt: new Date() });
    expect(await attempt(as(PLAYER), 'users', PLAYER, award())).toBe('denied');
  });

  it('refuses a client-stamped timestamp', async () => {
    await seed('users', PLAYER, { coins: 5000 });
    expect(await attempt(as(PLAYER), 'users', PLAYER,
      award({ dgLastHoleAwardAt: new Date() }))).toBe('denied');
  });

  it('does not let the total be edited on its own', async () => {
    // Resetting your own allowance without paying yourself anything would be
    // the cheapest possible way round the cap.
    await seed('users', PLAYER, { coins: 5000, dgLastHoleAwardAt: agoSeconds(60), dgFunDate: today(), dgFunEarnedToday: 5000 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, { dgFunEarnedToday: 0 })).toBe('denied');
    expect(await attempt(as(PLAYER), 'users', PLAYER, { dgFunDate: '2020-01-01' })).toBe('denied');
  });

  it('leaves the OFFICIAL hole award working, with its own running total', async () => {
    await seed('users', PLAYER, { coins: 5000 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(150), dgLastHoleAwardAt: serverTimestamp(), dgEarnedToday: 150,
    })).toBe('allowed');
  });

  /**
   * ── THE OFFICIAL AWARD HAS A DAY TOO ─────────────────────────────────────
   *
   * It had a rate - 150 per four seconds - and no total: about three million
   * a day to a script, against a few hundred to a real round. Found by the
   * security sweep. Same shape as the for-fun total, on its own field.
   */
  it('[sweep] REFUSES AN OFFICIAL HOLE PAST THE DAY\'S TOTAL', async () => {
    await seed('users', PLAYER, { coins: 5000, dgLastHoleAwardAt: agoSeconds(60), dgEarnedToday: 4990 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(45), dgLastHoleAwardAt: serverTimestamp(), dgEarnedToday: 5035,
    })).toBe('denied');
    // The total cannot be left off or restarted.
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(45), dgLastHoleAwardAt: serverTimestamp(),
    })).toBe('denied');
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(45), dgLastHoleAwardAt: serverTimestamp(), dgEarnedToday: 45,
    })).toBe('denied');
  });

  it('[sweep] pays official holes again on a new day, off the stamp', async () => {
    await seed('users', PLAYER, { coins: 5000, dgLastHoleAwardAt: agoSeconds(2 * 86400), dgEarnedToday: 5000 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(150), dgLastHoleAwardAt: serverTimestamp(), dgEarnedToday: 150,
    })).toBe('allowed');
  });
});

// ── TURTLE TRAVELER TYCOON ──────────────────────────────────────────────────

describe('the turtle', () => {
  const base = (over = {}) => ({
    name: 'Shelly', color: 'moss', pattern: 'plates',
    fortune: 1, speed: 1, shell: 1, satchel: 1,
    quest: null, collectedAt: serverTimestamp(), createdAt: serverTimestamp(), ...over,
  });
  const hatched = (over = {}) => ({
    name: 'Shelly', color: 'moss', pattern: 'plates',
    fortune: 1, speed: 1, shell: 1, satchel: 1,
    quest: null, collectedAt: new Date(), createdAt: new Date(), ...over,
  });

  const create = async (db, uid, data) => {
    try { await setDoc(doc(db, 'turtles', uid), data); return 'allowed'; }
    catch { return 'denied'; }
  };
  const upd = (db, uid, data) => attempt(db, 'turtles', uid, data);

  it('hatches one', async () => {
    expect(await create(as(PLAYER), PLAYER, base())).toBe('allowed');
  });

  it('REFUSES A PRE-UPGRADED TURTLE — the cheapest exploit there is', async () => {
    // Without the pinned ranks, the whole upgrade economy is optional: you
    // simply hatch a rank-10 turtle and skip ten million coins of spending.
    expect(await create(as(PLAYER), PLAYER, base({ fortune: 10 }))).toBe('denied');
    expect(await create(as(PLAYER), PLAYER, base({ satchel: 4 }))).toBe('denied');
  });

  it('refuses one hatched already on a quest', async () => {
    expect(await create(as(PLAYER), PLAYER,
      base({ quest: { tier: 'epic', startedAt: new Date(2020, 0, 1), ms: 1 } }))).toBe('denied');
  });

  it("refuses one in somebody else's name", async () => {
    expect(await create(as(PLAYER), OTHER, base())).toBe('denied');
  });

  it('is readable by anybody signed in, which is what battles need', async () => {
    // Opened up when turtle-vs-turtle arrived: picking an opponent means
    // reading turtles that are out on the road. What it exposes is a name,
    // four ranks, a colour and a quest — a roster. Balances, emails and
    // inventories live on the user doc and are as closed as they ever were.
    await seed('turtles', PLAYER, hatched());
    const read = async (db) => {
      try { await getDoc(doc(db, 'turtles', PLAYER)); return 'allowed'; } catch { return 'denied'; }
    };
    expect(await read(as(PLAYER))).toBe('allowed');
    expect(await read(as('admin', ADMIN_EMAIL))).toBe('allowed');
    expect(await read(as(OTHER))).toBe('allowed');
  });

  it('lets anybody LIST the turtles out on the road, which is how an opponent is found', async () => {
    // Filtered on `quest.tier` rather than on `quest`, because Firestore's
    // automatic indexes cover map subfields and not the map itself — and this
    // project ships rules but no indexes, so a hand-built one is not available.
    await seed('turtles', PLAYER, hatched({
      quest: { tier: 'epic', startedAt: new Date(), ms: 86400000 },
    }));
    await seed('turtles', OTHER, hatched());   // at home, so not a candidate
    const q = query(collection(as(OTHER), 'turtles'),
      where('quest.tier', 'in', ['short', 'day', 'long', 'epic']), limit(30));
    const snap = await getDocs(q);
    expect(snap.size).toBe(1);
    expect(snap.docs[0].id).toBe(PLAYER);
  });

  it('is still WRITEABLE only by its owner', async () => {
    // The read opened; the write did not. This is the half that matters.
    await seed('turtles', PLAYER, hatched());
    expect(await upd(as(OTHER), PLAYER, { name: 'Stolen' })).toBe('denied');
    expect(await upd(as(OTHER), PLAYER, { fortune: 10 })).toBe('denied');
  });

  describe('sending him out', () => {
    beforeEach(async () => { await seed('turtles', PLAYER, hatched()); });

    it('starts a quest stamped with SERVER time', async () => {
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'day', startedAt: serverTimestamp(), ms: 21600000 },
      })).toBe('allowed');
    });

    it('REFUSES A CLIENT-CHOSEN START TIME — the whole game rests on this', async () => {
      // A quest whose start the client picks is a quest that can be backdated
      // to yesterday and claimed immediately. Every timer in this feature is
      // only as real as this one check.
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: new Date(2020, 0, 1), ms: 86400000 },
      })).toBe('denied');
    });

    it('refuses a quest shorter than the shortest one there is', async () => {
      // 80 minutes is a 2-hour trip for a fully-upgraded turtle. Anything less
      // is a client inventing its own length.
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: serverTimestamp(), ms: 1000 },
      })).toBe('denied');
    });

    it('refuses a quest longer than a day, and an invented tier', async () => {
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: serverTimestamp(), ms: 999999999 },
      })).toBe('denied');
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'infinite', startedAt: serverTimestamp(), ms: 21600000 },
      })).toBe('denied');
    });

    it('STARTS A ROAD THAT HAS TO BE FOUND, once it is known', async () => {
      // The tier list in the rules has to name every road, or finding one and
      // then trying to walk it would be refused with nothing to explain why.
      await seed('turtles', PLAYER, hatched({ roads: ['deep'] }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'deep', startedAt: serverTimestamp(), ms: 64800000 },
      })).toBe('allowed');
    });

    it('refuses a road that does not exist', async () => {
      await seed('turtles', PLAYER, hatched());
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'atlantis', startedAt: serverTimestamp(), ms: 7200000 },
      })).toBe('denied');
    });

    it('refuses a second quest while he is already out', async () => {
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'day', startedAt: new Date(), ms: 21600000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'short', startedAt: serverTimestamp(), ms: 7200000 },
      })).toBe('denied');
    });
  });

  describe('bringing him home', () => {
    it('REFUSES A CLAIM BEFORE THE QUEST IS DUE', async () => {
      // The other half of the clock. Starting honestly is no use if the claim
      // can be made a second later.
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'epic', startedAt: new Date(), ms: 86400000 },
      }));
      expect(await upd(as(PLAYER), PLAYER,
        { quest: null, collectedAt: serverTimestamp() })).toBe('denied');
    });

    it('allows it once the time has actually passed', async () => {
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'short', startedAt: agoSeconds(9000), ms: 7200000 },
      }));
      expect(await upd(as(PLAYER), PLAYER,
        { quest: null, collectedAt: serverTimestamp() })).toBe('allowed');
    });

    // `voyages` counts homecomings and is what unlocks the tiger. It is the
    // only counter on the turtle a player could gain anything by inflating,
    // and the thing it buys is pacing rather than coins — so the bound is
    // modest and its job is mostly to stop the count being meaningless.
    it('counts the homecoming', async () => {
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'short', startedAt: agoSeconds(9000), ms: 7200000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(), voyages: increment(1),
      })).toBe('allowed');
    });

    it('REFUSES A LEAP IN THE VOYAGE COUNT', async () => {
      // One homecoming is one voyage. Without this a single claim could hand
      // itself a hundred and skip the gate outright.
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'short', startedAt: agoSeconds(9000), ms: 7200000 }, voyages: 0,
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(), voyages: 100,
      })).toBe('denied');
    });

    it('refuses a voyage count that goes backwards', async () => {
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'short', startedAt: agoSeconds(9000), ms: 7200000 }, voyages: 8,
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(), voyages: 2,
      })).toBe('denied');
    });

    it('STILL ACCEPTS A CLAIM FROM A CLIENT THAT DOES NOT SEND IT', async () => {
      // The deploy-ordering case, and the reason `voyages` is optional rather
      // than required. The site and these rules ship through different
      // pipelines, so for a while after a release there are phones holding the
      // previous bundle. If this rule INSISTED on the field, every one of them
      // would have its quest claims refused — turning a cosmetic pacing fix
      // into a total outage of the game's main loop.
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'short', startedAt: agoSeconds(9000), ms: 7200000 }, voyages: 3,
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(),
      })).toBe('allowed');
    });

    it('ACCEPTS ONE NEW ROAD FOUND ON THE TRIP', async () => {
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'short', startedAt: agoSeconds(9000), ms: 7200000 }, roads: [],
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(), roads: ['reef'],
      })).toBe('allowed');
    });

    it('REFUSES A HANDFUL OF ROADS AT ONCE', async () => {
      // `roads` is what the board is built from, so a write that could add
      // several would hand somebody the whole map in one homecoming.
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'short', startedAt: agoSeconds(9000), ms: 7200000 }, roads: [],
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(), roads: ['reef', 'trade', 'deep'],
      })).toBe('denied');
    });

    it('REFUSES ONE THAT TAKES A ROAD AWAY', async () => {
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'short', startedAt: agoSeconds(9000), ms: 7200000 },
        roads: ['reef', 'trade'],
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(), roads: ['reef'],
      })).toBe('denied');
    });

    it('lets a homecoming find nothing at all', async () => {
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'short', startedAt: agoSeconds(9000), ms: 7200000 }, roads: ['reef'],
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(),
      })).toBe('allowed');
    });

    it('will not let a turtle hatch with voyages already behind him', async () => {
      expect(await create(as(PLAYER), PLAYER, base({ voyages: 50 }))).toBe('denied');
    });
  });

  describe('upgrading', () => {
    beforeEach(async () => { await seed('turtles', PLAYER, hatched()); });

    it('takes one track up by one', async () => {
      // Seeded with enough brought home to have earned rank 2 — a rank now
      // costs work as well as coins, so a turtle who has done nothing cannot
      // buy one at any price.
      await seed('turtles', PLAYER, hatched({ lifetime: 5000 }));
      expect(await upd(as(PLAYER), PLAYER, { fortune: 2 })).toBe('allowed');
    });

    it('REFUSES A RANK THE TURTLE HAS NOT EARNED, however rich the player', async () => {
      // The point of the gate. Coins are fungible — golf, Word Hunt and the
      // casino all pay — so a price alone can never separate a keeper from
      // somebody who simply arrived with a balance.
      await seed('turtles', PLAYER, hatched({ lifetime: 0 }));
      expect(await upd(as(PLAYER), PLAYER, { fortune: 2 })).toBe('denied');
    });

    it('opens each rank as the work is done', async () => {
      await seed('turtles', PLAYER, hatched({ lifetime: 700, fortune: 2 }));
      expect(await upd(as(PLAYER), PLAYER, { fortune: 3 })).toBe('allowed');
      await seed('turtles', PLAYER, hatched({ lifetime: 700, fortune: 3 }));
      expect(await upd(as(PLAYER), PLAYER, { fortune: 4 })).toBe('denied');
    });

    it('ASKS MORE EACH TIME ROUND, so prestige stays a commitment', async () => {
      // The same lifetime that bought rank 2 the first time buys nothing at
      // prestige 3 — which is what stops the later laps being a formality.
      await seed('turtles', PLAYER, hatched({ lifetime: 200, prestige: 0 }));
      expect(await upd(as(PLAYER), PLAYER, { fortune: 2 })).toBe('allowed');
      await seed('turtles', PLAYER, hatched({ lifetime: 200, prestige: 3 }));
      expect(await upd(as(PLAYER), PLAYER, { fortune: 2 })).toBe('denied');
    });

    it('does not let a milestone token buy past the work', async () => {
      // A free rank pays the coins, never the work.
      await seed('turtles', PLAYER, hatched({ lifetime: 150000, tokensUsed: 0 }));
      expect(await upd(as(PLAYER), PLAYER, { fortune: 2, tokensUsed: 1 })).toBe('allowed');
      await seed('turtles', PLAYER, hatched({ lifetime: 150000, tokensUsed: 0, fortune: 9 }));
      expect(await upd(as(PLAYER), PLAYER, { fortune: 10, tokensUsed: 1 })).toBe('denied');
    });

    it('REFUSES A LEAP — one rank at a time or the costs mean nothing', async () => {
      expect(await upd(as(PLAYER), PLAYER, { fortune: 10 })).toBe('denied');
      expect(await upd(as(PLAYER), PLAYER, { fortune: 3 })).toBe('denied');
    });

    it('refuses two tracks in one write, which would pay for one', async () => {
      expect(await upd(as(PLAYER), PLAYER, { fortune: 2, speed: 2 })).toBe('denied');
    });

    it('refuses going past ten', async () => {
      await seed('turtles', PLAYER, hatched({ speed: 10 }));
      expect(await upd(as(PLAYER), PLAYER, { speed: 11 })).toBe('denied');
    });

    it('refuses a rank riding in behind a rename', async () => {
      expect(await upd(as(PLAYER), PLAYER, { name: 'Rocket', fortune: 2 })).toBe('denied');
    });
  });

  describe('being captured', () => {
    // ONE fixed instant, reused. agoSeconds() called twice returns two Dates a
    // millisecond apart, and the rule's "the quest did not change" check
    // correctly refuses that — which reads as the rule being broken when it is
    // the fixture that is.
    const STARTED = new Date(Date.now() - 90000 * 1000);
    const held = (over = {}) => hatched({
      quest: { tier: 'epic', startedAt: STARTED, ms: 86400000, ...over },
    });

    it('records the capture once the quest is due', async () => {
      await seed('turtles', PLAYER, held());
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000, captured: true },
      })).toBe('allowed');
    });

    it('refuses a capture that quietly rewrites the quest', async () => {
      // Otherwise "I was captured" becomes a way to turn a 2h trip into a 24h
      // one, or to move the clock.
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'short', startedAt: STARTED, ms: 7200000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 7200000, captured: true },
      })).toBe('denied');
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'short', startedAt: STARTED, ms: 86400000, captured: true },
      })).toBe('denied');
    });

    it('REFUSES CLEARING A FLAG, which is the retry exploit', async () => {
      // The one attempt is enforced by `tried` being unable to go back to
      // false. Without this, a losing player writes tried:false and plays
      // again until they win — and every rescue pays the top multiple.
      await seed('turtles', PLAYER, held({ captured: true, tried: true }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000, captured: true, tried: false },
      })).toBe('denied');
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000, captured: false },
      })).toBe('denied');
    });

    it('lets him come home once it is over', async () => {
      await seed('turtles', PLAYER, held({ captured: true, tried: true }));
      expect(await upd(as(PLAYER), PLAYER,
        { quest: null, collectedAt: serverTimestamp() })).toBe('allowed');
    });

    it('cannot start a quest that is already captured', async () => {
      await seed('turtles', PLAYER, hatched());
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: serverTimestamp(), ms: 86400000, captured: true },
      })).toBe('denied');
    });
  });

  // ── MILESTONES, FREE RANKS AND CHESTS ─────────────────────────────────────
  // `lifetime` is the one number on this document worth forging: it is what
  // the milestones are measured against, and a milestone pays a free rank
  // worth up to 1,370,000 coins. Everything here is about what it can be
  // pushed to, and how far ahead of it `tokensUsed` can run.
  describe('what he has brought home', () => {
    beforeEach(async () => { await seed('turtles', PLAYER, hatched()); });

    it('banks a collection alongside the stamp', async () => {
      expect(await upd(as(PLAYER), PLAYER, {
        collectedAt: serverTimestamp(), lifetime: 7000,
      })).toBe('allowed');
    });

    it('REFUSES A LIFETIME STEP BIGGER THAN THE WRITE COULD HAVE PAID', async () => {
      // The bound that matters. Without it a single collection declares ten
      // million brought home and every milestone lands at once.
      expect(await upd(as(PLAYER), PLAYER, {
        collectedAt: serverTimestamp(), lifetime: 10000000,
      })).toBe('denied');
    });

    it('refuses a lifetime that goes DOWN', async () => {
      await seed('turtles', PLAYER, hatched({ lifetime: 50000 }));
      expect(await upd(as(PLAYER), PLAYER, {
        collectedAt: serverTimestamp(), lifetime: 10,
      })).toBe('denied');
    });

    it('LETS A GRAND-ROAD RESCUE END THE QUEST WITH ITS WHOLE PAYOUT', async () => {
      // "Ur turtle game glitched it let me rescue him then said the attempt
      // was used up." The turtle-document half of a grand rescue was held to
      // the ORDINARY escape ceiling (1,305,900) while the user-document half
      // allowed 2,611,800, so a Fortune-10 Leviathan rescue at prestige 4 -
      // 1,440,000 - failed the whole batch. The attempt had already been
      // written as spent, so the screen said exactly that, and paid nothing.
      // This is resolveEscape's write, at that amount. Sabotage: put the old
      // number back in isTurtleQuestEnd and this is denied.
      await seed('turtles', PLAYER, hatched({
        lifetime: 0, quest: { tier: 'leviathan', captured: true, tried: true },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(), lifetime: increment(1440000),
        voyages: increment(1), charms: null,
      })).toBe('allowed');
    });

    it('still refuses a homecoming past the grand rescue ceiling', async () => {
      // The other side, so the case above pins a CEILING rather than "any
      // number is fine now". One coin past MAX_GRAND_ESCAPE, written out
      // rather than derived: when the prestige ladder next moves the ceiling,
      // this goes from denied to allowed and says so, which is the point.
      // turtle.test.js is where the constant and the rule are tied together.
      //
      // IT HAS DONE ITS JOB ONCE: 13,500,001 went green the day the ladder
      // went to 10,000 rungs, which is how this number came to be 235,800,001
      // instead. That is the whole reason it is typed out.
      await seed('turtles', PLAYER, hatched({
        lifetime: 0, quest: { tier: 'leviathan', captured: true, tried: true },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(), lifetime: increment(235800001),
        voyages: increment(1), charms: null,
      })).toBe('denied');
    });

    it('cannot be born with one', async () => {
      // A fresh turtle arriving with five milestones behind him is the
      // cheapest possible version of this exploit.
      const create = async (data) => {
        try { await setDoc(doc(as(OTHER), 'turtles', OTHER), data); return 'allowed'; }
        catch { return 'denied'; }
      };
      expect(await create({
        name: 'Cheat', color: 'moss', pattern: 'plates',
        fortune: 1, speed: 1, shell: 1, satchel: 1, quest: null,
        collectedAt: serverTimestamp(), createdAt: serverTimestamp(),
        lifetime: 10000000,
      })).toBe('denied');
    });
  });

  describe('spending a free rank', () => {
    it('lets a turtle who has earned one spend it, with no coins moving', async () => {
      await seed('turtles', PLAYER, hatched({ lifetime: 150000 }));
      expect(await upd(as(PLAYER), PLAYER, { fortune: 2, tokensUsed: 1 })).toBe('allowed');
    });

    it('REFUSES ONE THAT WAS NEVER EARNED', async () => {
      await seed('turtles', PLAYER, hatched({ lifetime: 500 }));
      expect(await upd(as(PLAYER), PLAYER, { fortune: 2, tokensUsed: 1 })).toBe('denied');
    });

    it('refuses spending more than the milestones passed', async () => {
      // One milestone reached, two claimed.
      await seed('turtles', PLAYER, hatched({ lifetime: 150000, tokensUsed: 1 }));
      expect(await upd(as(PLAYER), PLAYER, { fortune: 2, tokensUsed: 2 })).toBe('denied');
    });

    it('never allows a sixth, however much has been brought home', async () => {
      await seed('turtles', PLAYER, hatched({ lifetime: 999999999, tokensUsed: 5 }));
      expect(await upd(as(PLAYER), PLAYER, { fortune: 2, tokensUsed: 6 })).toBe('denied');
    });

    it('refuses a free rank that moves two tracks, or moves one by two', async () => {
      await seed('turtles', PLAYER, hatched({ lifetime: 150000 }));
      expect(await upd(as(PLAYER), PLAYER, {
        fortune: 2, speed: 2, tokensUsed: 1,
      })).toBe('denied');
      expect(await upd(as(PLAYER), PLAYER, { fortune: 3, tokensUsed: 1 })).toBe('denied');
    });

    it('refuses a rank that moves without spending anything at all', async () => {
      // Otherwise the free-rank shape is simply a free rank, always.
      await seed('turtles', PLAYER, hatched({ lifetime: 150000 }));
      expect(await upd(as(PLAYER), PLAYER, { fortune: 2, tokensUsed: 0 })).toBe('denied');
    });
  });

  describe('chests, and the looks they hold', () => {
    it('lets a homecoming add one found look', async () => {
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'short', startedAt: agoSeconds(20000), ms: 7200000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(), lifetime: 900, cosmetics: ['jade'],
      })).toBe('allowed');
    });

    it('refuses a homecoming that hands over the whole wardrobe', async () => {
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'short', startedAt: agoSeconds(20000), ms: 7200000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(),
        cosmetics: ['jade', 'ember', 'frost'],
      })).toBe('denied');
    });

    it('refuses one that quietly drops a look already found', async () => {
      await seed('turtles', PLAYER, hatched({
        cosmetics: ['jade'],
        quest: { tier: 'short', startedAt: agoSeconds(20000), ms: 7200000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(), cosmetics: ['ember'],
      })).toBe('denied');
    });

    it('lets a turtle wear a look he found', async () => {
      await seed('turtles', PLAYER, hatched({ cosmetics: ['jade'] }));
      expect(await upd(as(PLAYER), PLAYER, {
        name: 'Shelly', color: 'jade', pattern: 'plates',
      })).toBe('allowed');
    });

    it('REFUSES A RARE LOOK HE HAS NEVER FOUND', async () => {
      // Worth no coins, and still worth enforcing: a rare shell anybody can
      // simply select is not a find.
      await seed('turtles', PLAYER, hatched());
      expect(await upd(as(PLAYER), PLAYER, {
        name: 'Shelly', color: 'obsidian', pattern: 'plates',
      })).toBe('denied');
      expect(await upd(as(PLAYER), PLAYER, {
        name: 'Shelly', color: 'moss', pattern: 'shards',
      })).toBe('denied');
    });

    it('still lets anybody wear the free looks', async () => {
      await seed('turtles', PLAYER, hatched());
      expect(await upd(as(PLAYER), PLAYER, {
        name: 'Shelly', color: 'violet', pattern: 'stripe',
      })).toBe('allowed');
    });
  });

  describe('artifacts', () => {
    const owner = (over = {}) => hatched({ artifacts: ['ward', 'lure', 'banner', 'staff'], ...over });

    it('hangs a charm before he sets off', async () => {
      await seed('turtles', PLAYER, owner());
      expect(await upd(as(PLAYER), PLAYER, {
        charms: { ward: true }, wardAt: serverTimestamp(),
      })).toBe('allowed');
    });

    it('REFUSES A CHARM FROM AN ARTIFACT HE HAS NOT FOUND', async () => {
      await seed('turtles', PLAYER, hatched({ artifacts: [] }));
      expect(await upd(as(PLAYER), PLAYER, {
        charms: { ward: true }, wardAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('refuses one hung after he is already out', async () => {
      // A charm hung mid-quest is one bought after seeing how the road went.
      await seed('turtles', PLAYER, owner({
        quest: { tier: 'epic', startedAt: agoSeconds(600), ms: 86400000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        charms: { ward: true }, wardAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('refuses a charm nobody has heard of', async () => {
      await seed('turtles', PLAYER, owner());
      expect(await upd(as(PLAYER), PLAYER, {
        charms: { invincible: true }, wardAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('lets the Golden Staff end a journey', async () => {
      const STARTED = agoSeconds(10800);
      await seed('turtles', PLAYER, owner({
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 10800000 },
        staffAt: serverTimestamp(),
      })).toBe('allowed');
    });

    it('REFUSES THE STAFF TWICE IN A WEEK', async () => {
      const STARTED = agoSeconds(10800);
      await seed('turtles', PLAYER, owner({
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 },
        staffAt: agoSeconds(3600),
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 10800000 },
        staffAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('refuses the staff from somebody who never found it', async () => {
      const STARTED = agoSeconds(10800);
      await seed('turtles', PLAYER, hatched({
        artifacts: ['ward'],
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 10800000 },
        staffAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('WILL NOT SKIP A NET, which is the best thing in the game', async () => {
      const STARTED = agoSeconds(90000);
      await seed('turtles', PLAYER, owner({
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000, captured: true },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 90000000, captured: false },
        staffAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('cannot be born holding any of them', async () => {
      const create = async (data) => {
        try { await setDoc(doc(as(OTHER), 'turtles', OTHER), data); return 'allowed'; }
        catch { return 'denied'; }
      };
      const base = {
        name: 'Cheat', color: 'moss', pattern: 'plates',
        fortune: 1, speed: 1, shell: 1, satchel: 1, quest: null,
        collectedAt: serverTimestamp(), createdAt: serverTimestamp(),
      };
      expect(await create({ ...base, artifacts: ['staff'] })).toBe('denied');
      expect(await create({ ...base, charms: { ward: true } })).toBe('denied');
    });

    it('a chest may add one artifact, never a handful', async () => {
      const STARTED = agoSeconds(90000);
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(), artifacts: ['ward'], charms: null,
      })).toBe('allowed');
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: null, collectedAt: serverTimestamp(),
        artifacts: ['ward', 'lure', 'staff'], charms: null,
      })).toBe('denied');
    });
  });

  describe('the admin test path', () => {
    // The payout cooldowns are stamps on users/{uid}, not on the turtle, so
    // the cases about them need to aim at the other document.
    const updUser = (db, uid, data) => attempt(db, 'users', uid, data);
    // The one deliberate hole in this feature. Every interesting state in the
    // game is hours or days from a fresh turtle, so the screens most likely to
    // be broken are the ones nobody can reach to look at.
    it('lets an admin write a state no player could', async () => {
      await seed('turtles', PLAYER, hatched());
      expect(await upd(as('admin', ADMIN_EMAIL), PLAYER, {
        quest: { tier: 'epic', startedAt: agoSeconds(90000), ms: 86400000, captured: true },
        fortune: 10, speed: 10, shell: 10, satchel: 10,
        lifetime: 10000000, tokensUsed: 0, prestige: 3,
      })).toBe('allowed');
    });

    it('REFUSES THE SAME WRITE FROM AN ORDINARY PLAYER', async () => {
      // The half that matters. Nothing above was relaxed to make room for the
      // admin path, and this is what proves it.
      await seed('turtles', PLAYER, hatched());
      expect(await upd(as(PLAYER), PLAYER, {
        fortune: 10, speed: 10, shell: 10, satchel: 10,
        lifetime: 10000000, tokensUsed: 0, prestige: 3,
      })).toBe('denied');
    });

    it("refuses it from somebody else's ordinary account, too", async () => {
      await seed('turtles', PLAYER, hatched());
      expect(await upd(as(OTHER), PLAYER, { fortune: 10 })).toBe('denied');
    });

    it('LETS AN ADMIN CLEAR THE PAYOUT COOLDOWNS on the user document',
      async () => {
        /**
         * "How as an admin can I clear the cooldown?" — asked from a capture
         * screen showing "He is still counting the last haul, give him 5
         * hours". The rescue's cooldown is six hours, and it is the second of
         * the two bounds on the biggest ordinary payout in the game: the
         * ceiling says how much, `ttEscapeAt` says how often.
         *
         * It lives on users/{uid} rather than on the turtle, which is why
         * every other button on the test panel could not touch it and why the
         * panel now has one action that writes to the money document. This is
         * the rule that makes that safe: the admin clause, not the app.
         */
        await seed('users', PLAYER, { coins: 100, ttEscapeAt: new Date() });
        expect(await updUser(as('admin', ADMIN_EMAIL), PLAYER, {
          ttQuestAt: new Date(0), ttEscapeAt: new Date(0), ttGrandAt: new Date(0),
          ttBattleAt: new Date(0), ttUpgradeAt: new Date(0),
        })).toBe('allowed');
      });

    it('AND REFUSES IT FROM THE PLAYER WHOSE COOLDOWN IT IS', async () => {
      /**
       * The half that matters, and it is the whole reason a button for this is
       * allowed to exist. Backdating your own `ttEscapeAt` would turn a
       * six-hour limit on a 6,750,000 payout into no limit at all — so the
       * clause a player's own write has to satisfy pins the stamp to
       * `request.time`, and 1970 is not that.
       */
      await seed('users', PLAYER, { coins: 100, ttEscapeAt: new Date() });
      expect(await updUser(as(PLAYER), PLAYER, { ttEscapeAt: new Date(0) }))
        .toBe('denied');
      expect(await updUser(as(PLAYER), PLAYER, { ttQuestAt: new Date(0) }))
        .toBe('denied');
      // Nor by paying themselves with the cooldown cleared in the same write.
      expect(await updUser(as(PLAYER), PLAYER, {
        coins: 6750000, ttEscapeAt: new Date(0),
      })).toBe('denied');
    });

    it('and not from another player either', async () => {
      await seed('users', OTHER, { coins: 100, ttEscapeAt: new Date() });
      expect(await updUser(as(PLAYER), OTHER, { ttEscapeAt: new Date(0) }))
        .toBe('denied');
    });

    it('lets an admin seed an opponent on another account', async () => {
      // A battle needs two turtles on the road at once, which on a game this
      // size may never happen by itself during testing.
      await seed('turtles', OTHER, hatched());
      expect(await upd(as('admin', ADMIN_EMAIL), OTHER, {
        name: 'Testudo', fortune: 5, speed: 5, shell: 5, satchel: 5,
        quest: { tier: 'epic', startedAt: agoSeconds(43200), ms: 86400000 },
      })).toBe('allowed');
    });
  });

  describe('the daily wheel', () => {
    const away = (over = {}) => hatched({
      quest: { tier: 'epic', startedAt: agoSeconds(7200), ms: 86400000 }, ...over,
    });

    it('takes hours off a trip in progress', async () => {
      await seed('turtles', PLAYER, away());
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: agoSeconds(7200), ms: 86400000 - 21600000 },
        rushedAt: serverTimestamp(),
      })).toBe('denied');   // startedAt must be the ORIGINAL stamp, not a new Date
    });

    it('keeps the quest it was, only shorter', async () => {
      const STARTED = agoSeconds(7200);
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 - 21600000 },
        rushedAt: serverTimestamp(),
      })).toBe('allowed');
    });

    it('REFUSES MORE THAN THE TOP PRIZE ON THE WHEEL', async () => {
      // A rule cannot know what a wheel landed on, so this is the whole bound:
      // a forged spin takes twelve hours instead of the average three.
      const STARTED = agoSeconds(7200);
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 - 43200001 },
        rushedAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('refuses one that LENGTHENS a quest', async () => {
      const STARTED = agoSeconds(7200);
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 + 1000 },
        rushedAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('refuses a second one the same day', async () => {
      const STARTED = agoSeconds(7200);
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 },
        rushedAt: agoSeconds(3600),
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 - 3600000 },
        rushedAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('allows one a day later', async () => {
      const STARTED = agoSeconds(7200);
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 },
        rushedAt: agoSeconds(90000),
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 - 3600000 },
        rushedAt: serverTimestamp(),
      })).toBe('allowed');
    });

    it('refuses one with a client-chosen stamp', async () => {
      const STARTED = agoSeconds(7200);
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 - 3600000 },
        rushedAt: agoSeconds(-99999),
      })).toBe('denied');
    });

    it('CANNOT BE USED TO SWAP IN A DEARER QUEST', async () => {
      // Everything about the quest is pinned to what it already was, so a
      // spin cannot quietly become a Great Voyage started two hours ago.
      const STARTED = agoSeconds(7200);
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'short', startedAt: STARTED, ms: 7200000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 7200000 - 3600000 },
        rushedAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('refuses one on a captured turtle, and cannot clear the capture', async () => {
      const STARTED = agoSeconds(90000);
      await seed('turtles', PLAYER, hatched({
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000, captured: true },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: STARTED, ms: 86400000 - 3600000, captured: false },
        rushedAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('refuses one on a turtle who is not out at all', async () => {
      await seed('turtles', PLAYER, hatched());
      expect(await upd(as(PLAYER), PLAYER, {
        quest: { tier: 'epic', startedAt: serverTimestamp(), ms: 3600000 },
        rushedAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('cannot be born already stamped', async () => {
      const create = async (data) => {
        try { await setDoc(doc(as(OTHER), 'turtles', OTHER), data); return 'allowed'; }
        catch { return 'denied'; }
      };
      expect(await create({
        name: 'Cheat', color: 'moss', pattern: 'plates',
        fortune: 1, speed: 1, shell: 1, satchel: 1, quest: null,
        collectedAt: serverTimestamp(), createdAt: serverTimestamp(),
        rushedAt: serverTimestamp(),
      })).toBe('denied');
    });
  });

  describe('prestige', () => {
    const maxed = (over = {}) =>
      hatched({ fortune: 10, speed: 10, shell: 10, satchel: 10, ...over });

    it('sends a fully-maxed turtle back to the start', async () => {
      await seed('turtles', PLAYER, maxed());
      expect(await upd(as(PLAYER), PLAYER, {
        fortune: 1, speed: 1, shell: 1, satchel: 1, prestige: 1,
      })).toBe('allowed');
    });

    it('REFUSES ONE WHO HAS NOT MAXED EVERY TRACK', async () => {
      // Otherwise prestige is a way to buy the multiplier without the ten
      // million coins of upgrades that are supposed to earn it.
      await seed('turtles', PLAYER, maxed({ satchel: 9 }));
      expect(await upd(as(PLAYER), PLAYER, {
        fortune: 1, speed: 1, shell: 1, satchel: 1, prestige: 1,
      })).toBe('denied');
    });

    it('refuses one that does not actually reset the ranks', async () => {
      await seed('turtles', PLAYER, maxed());
      expect(await upd(as(PLAYER), PLAYER, {
        fortune: 10, speed: 10, shell: 10, satchel: 10, prestige: 1,
      })).toBe('denied');
    });

    it('refuses one mid-quest', async () => {
      await seed('turtles', PLAYER, maxed({
        quest: { tier: 'epic', startedAt: agoSeconds(100), ms: 86400000 },
      }));
      expect(await upd(as(PLAYER), PLAYER, {
        fortune: 1, speed: 1, shell: 1, satchel: 1, prestige: 1,
      })).toBe('denied');
    });

    it('refuses a jump of more than one level', async () => {
      await seed('turtles', PLAYER, maxed({ prestige: 1 }));
      expect(await upd(as(PLAYER), PLAYER, {
        fortune: 1, speed: 1, shell: 1, satchel: 1, prestige: 3,
      })).toBe('denied');
    });

    it('NEVER ALLOWS ONE PAST THE TOP, which is what bounds every ceiling here', async () => {
      await seed('turtles', PLAYER, maxed({ prestige: PRESTIGE_CAP }));
      expect(await upd(as(PLAYER), PLAYER, {
        fortune: 1, speed: 1, shell: 1, satchel: 1, prestige: PRESTIGE_CAP + 1,
      })).toBe('denied');
    });

    it('allows the last rung of the ladder', async () => {
      // The other side of the boundary. Without it, a cap accidentally set to
      // zero would pass the case above and lock prestige for everybody.
      await seed('turtles', PLAYER, maxed({ prestige: PRESTIGE_CAP - 1 }));
      expect(await upd(as(PLAYER), PLAYER, {
        fortune: 1, speed: 1, shell: 1, satchel: 1, prestige: PRESTIGE_CAP,
      })).toBe('allowed');
    });

    it('CANNOT CLEAR THE FREE-RANK COUNTER ON THE WAY THROUGH', async () => {
      // The exploit this rule exists to stop. Resetting tokensUsed without
      // resetting lifetime would pay five fresh free ranks every prestige.
      await seed('turtles', PLAYER, maxed({ lifetime: 20000000, tokensUsed: 5 }));
      expect(await upd(as(PLAYER), PLAYER, {
        fortune: 1, speed: 1, shell: 1, satchel: 1, prestige: 1, tokensUsed: 0,
      })).toBe('denied');
    });

    it('cannot be born with one', async () => {
      const create = async (data) => {
        try { await setDoc(doc(as(OTHER), 'turtles', OTHER), data); return 'allowed'; }
        catch { return 'denied'; }
      };
      expect(await create({
        name: 'Cheat', color: 'moss', pattern: 'plates',
        fortune: 1, speed: 1, shell: 1, satchel: 1, quest: null,
        collectedAt: serverTimestamp(), createdAt: serverTimestamp(), prestige: 5,
      })).toBe('denied');
    });
  });

  describe('the coins, which move on the user doc', () => {
    it('pays a satchel that time could actually have produced', async () => {
      // Six hours at the very best rate is 7,500. Claiming it after six hours
      // is fine...
      await seed('users', PLAYER, { coins: 500, ttAt: agoSeconds(21600) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(7000), ttAt: serverTimestamp(),
      })).toBe('allowed');
    });

    it('REFUSES A SATCHEL BIGGER THAN THE TIME ALLOWS', async () => {
      // ...and claiming the same thing a minute later is not. This is what
      // makes tapping collect repeatedly worth nothing: the bound is elapsed
      // time at the maximum possible rate, measured off a server stamp.
      await seed('users', PLAYER, { coins: 500, ttAt: agoSeconds(60) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(7000), ttAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('pays a quest haul, and rate-limits the next one', async () => {
      await seed('users', PLAYER, { coins: 500, ttQuestAt: agoSeconds(9000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(60000), ttQuestAt: serverTimestamp(),
      })).toBe('allowed');
      await seed('users', PLAYER, { coins: 500, ttQuestAt: agoSeconds(60) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(60000), ttQuestAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('refuses a haul no quest could pay', async () => {
      // 131,250 — the dearest tier at full Fortune AND full prestige. The
      // ceiling rose when prestige arrived, because every one of these is
      // derived from what a legitimate maxed turtle earns. turtle.test.js
      // checks this file and the constants still agree.
      await seed('users', PLAYER, { coins: 500, ttQuestAt: agoSeconds(9000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_QUEST + 1), ttQuestAt: serverTimestamp(),
      })).toBe('denied');
      // And pays the ceiling itself, or the bound would be one coin too tight
      // for exactly the player who invested most.
      await seed('users', PLAYER, { coins: 500, ttQuestAt: agoSeconds(9000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_QUEST), ttQuestAt: serverTimestamp(),
      })).toBe('allowed');
      await seed('users', PLAYER, { coins: 500, ttQuestAt: agoSeconds(9000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(131250), ttQuestAt: serverTimestamp(),
      })).toBe('allowed');
    });

    it('pays an escape, and rate-limits it hard', async () => {
      // The game's one big multiple — 450,000 in a tap — so it gets a six-hour
      // cooldown rather than the quest claim's eighty minutes. Captures are
      // uncommon and a quest is at least eighty minutes, so no honest player
      // meets this; a forger repeating it is held to four a day.
      await seed('users', PLAYER, { coins: 500, ttEscapeAt: agoSeconds(30000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(450000), ttEscapeAt: serverTimestamp(),
      })).toBe('allowed');
      await seed('users', PLAYER, { coins: 500, ttEscapeAt: agoSeconds(600) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(450000), ttEscapeAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('refuses an escape bigger than any rescue could pay', async () => {
      await seed('users', PLAYER, { coins: 500, ttEscapeAt: agoSeconds(30000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_ESC + 1), ttEscapeAt: serverTimestamp(),
      })).toBe('denied');
    });

    // ── THE GRAND ROADS ────────────────────────────────────────────────────
    //
    // 36, 48 and 72 hours, and the biggest ceiling in the game. The whole
    // reason they have a clause of their own is that a rule cannot tell which
    // road a coin write came from: folded into the ordinary quest clause, that
    // ceiling would have gone from 197,250 to 2,367,000 — and THAT is the one
    // a forger reaches every eighty minutes.
    //
    // So the two things worth testing are that the big number is reachable at
    // all, and that it is chained to a clock measured in days.

    it('pays a grand haul, on a clock measured in days', async () => {
      await seed('users', PLAYER, { coins: 500, ttGrandAt: agoSeconds(GRAND_COOLDOWN + 60) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_GRAND), ttGrandAt: serverTimestamp(),
      })).toBe('allowed');
    });

    it('WILL NOT PAY A SECOND ONE ON THE ORDINARY QUEST CLOCK', async () => {
      // The point of the whole split. Eighty minutes is plenty for a Great
      // Voyage claim and nowhere near enough for a road that takes a day and a
      // half at full Speed.
      await seed('users', PLAYER, { coins: 500, ttGrandAt: agoSeconds(4800) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_GRAND), ttGrandAt: serverTimestamp(),
      })).toBe('denied');
      // Nor six hours, which is what the escape clause allows.
      await seed('users', PLAYER, { coins: 500, ttGrandAt: agoSeconds(21600) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_GRAND), ttGrandAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('refuses a grand haul bigger than the longest road could pay', async () => {
      await seed('users', PLAYER, { coins: 500, ttGrandAt: agoSeconds(GRAND_COOLDOWN + 60) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_GRAND + 1), ttGrandAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('DID NOT LET THE GRAND CEILING LEAK INTO THE FAST CLAUSES', async () => {
      // The failure this whole design exists to prevent, and the one that would
      // be invisible: everything would still work, and every player in the game
      // would quietly be able to mint twelve times more per eighty minutes.
      expect(MAX_GRAND).toBeGreaterThan(MAX_QUEST * 5);
      await seed('users', PLAYER, { coins: 500, ttQuestAt: agoSeconds(9000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_QUEST + 1), ttQuestAt: serverTimestamp(),
      })).toBe('denied');
      await seed('users', PLAYER, { coins: 500, ttEscapeAt: agoSeconds(30000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_ESC + 1), ttEscapeAt: serverTimestamp(),
      })).toBe('denied');
      // And a grand-sized payout cannot simply be stamped on the fast fields.
      await seed('users', PLAYER, { coins: 500, ttQuestAt: agoSeconds(9000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_GRAND), ttQuestAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('LETS A TURTLE SET OUT ON A THREE-DAY ROAD', async () => {
      // The tier whitelist and the length bound both had to widen, and a quest
      // start refused by either is a button that does nothing.
      await seed('turtles', PLAYER, {
        ownerUid: PLAYER, name: 'Shelly', fortune: 1, speed: 1, shell: 1, satchel: 1,
        quest: null,
      });
      expect(await attempt(as(PLAYER), 'turtles', PLAYER, {
        quest: { tier: 'leviathan', startedAt: serverTimestamp(), ms: 259200000 },
      })).toBe('allowed');
      // And still refuses a road it has never heard of.
      await seed('turtles', PLAYER, {
        ownerUid: PLAYER, name: 'Shelly', fortune: 1, speed: 1, shell: 1, satchel: 1,
        quest: null,
      });
      expect(await attempt(as(PLAYER), 'turtles', PLAYER, {
        quest: { tier: 'nowhere', startedAt: serverTimestamp(), ms: 259200000 },
      })).toBe('denied');
    });

    // ── TURTLE WARFARE ────────────────────────────────────────────────────

    it('pays a treasury collection at the mining rate, and no faster', async () => {
      // The one true faucet in that game, so it is bounded by ELAPSED TIME at
      // the best possible production rate rather than by a flat ceiling — the
      // satchel shape. Four maxed mines make 1,280 an hour.
      await seed('users', PLAYER, { coins: 500, twAt: agoSeconds(36000) });   // 10h
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(12000), twAt: serverTimestamp(),
      })).toBe('allowed');
      // The same claim a minute later is worth about a minute's mining.
      await seed('users', PLAYER, { coins: 500, twAt: agoSeconds(60) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(12000), twAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('refuses a treasury bigger than any treasury could hold', async () => {
      await seed('users', PLAYER, { coins: 500, twAt: agoSeconds(9999999) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_TW_COLLECT + 1), twAt: serverTimestamp(),
      })).toBe('denied');
      await seed('users', PLAYER, { coins: 500, twAt: agoSeconds(9999999) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_TW_COLLECT), twAt: serverTimestamp(),
      })).toBe('allowed');
    });

    it('pays raid loot, and rate-limits the next raid', async () => {
      expect(TW_RAID_COOLDOWN, 'the raid clause has no cooldown at all').toBeGreaterThan(0);
      await seed('users', PLAYER, { coins: 500, twRaidAt: agoSeconds(TW_RAID_COOLDOWN + 10) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_TW_LOOT), twRaidAt: serverTimestamp(),
      })).toBe('allowed');
      await seed('users', PLAYER, { coins: 500, twRaidAt: agoSeconds(10) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_TW_LOOT), twRaidAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('KEEPS RAID LOOT SMALL — it is the one forgeable number in that game', async () => {
      // The battle runs on the raider's phone and nothing witnesses it, so this
      // ceiling is exactly what a forger can mint. It is deliberately a small
      // fraction of what the turtle already allows on a comparable clock.
      await seed('users', PLAYER, { coins: 500, twRaidAt: agoSeconds(99999) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_TW_LOOT + 1), twRaidAt: serverTimestamp(),
      })).toBe('denied');
      expect(MAX_TW_LOOT).toBeLessThan(MAX_QUEST / 5);
    });

    it('PAYS FOR A GENERATED BASE, and stops at the day\'s cap', async () => {
      // THE ONLY CLAUSE IN THIS GAME THAT MINTS A COIN. Every other raid moves
      // them between two people; a generated base has nobody on the other end,
      // so what it pays is new money. The per-raid ceiling bounds one raid and
      // the running total bounds the day, and without the second a one-minute
      // cooldown at this ceiling is over two hundred thousand a day.
      expect(AI_COOLDOWN, 'the generated-raid clause has no cooldown').toBeGreaterThan(0);
      await seed('users', PLAYER, {
        coins: 500, twAiAt: agoSeconds(AI_COOLDOWN + 10), twAiDate: '2026-08-20', twAiToday: 0,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_AI_LOOT), twAiAt: serverTimestamp(),
        twAiDate: '2026-08-20', twAiToday: MAX_AI_LOOT,
      })).toBe('allowed');

      // One coin past the day's total, on a day already nearly spent.
      await seed('users', PLAYER, {
        coins: 500, twAiAt: agoSeconds(AI_COOLDOWN + 10),
        twAiDate: '2026-08-20', twAiToday: AI_DAILY_CAP - 10,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(11), twAiAt: serverTimestamp(),
        twAiDate: '2026-08-20', twAiToday: AI_DAILY_CAP + 1,
      }), 'a player banked past the daily cap').toBe('denied');
    });

    it('CANNOT BANK A GENERATED RAID WITHOUT ADDING IT TO THE DAY', async () => {
      // The gap that would make the cap decorative: take the coins, leave the
      // running total where it was, and every raid is the first of the day.
      await seed('users', PLAYER, {
        coins: 500, twAiAt: agoSeconds(9999), twAiDate: '2026-08-20', twAiToday: 5000,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(1000), twAiAt: serverTimestamp(),
        twAiDate: '2026-08-20', twAiToday: 5000,
      }), 'the total did not have to move').toBe('denied');
    });

    it('STARTS THE DAY OVER ON A NEW DATE, and not otherwise', async () => {
      // THIRTY HOURS, not the 9,999 SECONDS this used to use. The day is read
      // off the stamp of the last claim now rather than off a date string the
      // writer supplied, so "a new day" has to actually be one — 2.8 hours ago
      // is the same day and the cap correctly still binds. See
      // sameDayAsLastClaim, and the attack that made this necessary.
      await seed('users', PLAYER, {
        coins: 500, twAiAt: agoSeconds(60 * 60 * 30), twAiDate: '2026-08-19', twAiToday: AI_DAILY_CAP,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(100), twAiAt: serverTimestamp(),
        twAiDate: '2026-08-20', twAiToday: 100,
      }), 'a new day did not reset the cap').toBe('allowed');
    });

    it('KEEPS A GENERATED RAID WORTH LESS THAN A REAL ONE', async () => {
      // Raiding people has to stay the better game, or the social half of
      // Turtle Warfare dies and the faucet is what is left.
      expect(MAX_AI_LOOT).toBeLessThan(MAX_TW_LOOT);
    });

    it('lets an upgrade take coins, and never give them', async () => {
      await seed('users', PLAYER, { coins: 500000 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(-2500), ttUpgradeAt: serverTimestamp(),
      })).toBe('allowed');
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(2500), ttUpgradeAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('pays battle spoils, and rate-limits them like a quest', async () => {
      await seed('users', PLAYER, { coins: 500, ttBattleAt: agoSeconds(9000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(60000), ttBattleAt: serverTimestamp(),
      })).toBe('allowed');
      // A battle needs a quest, and no quest is shorter than eighty minutes
      // even for the fastest turtle — so this is the clock that bounds a
      // forged one.
      await seed('users', PLAYER, { coins: 500, ttBattleAt: agoSeconds(60) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(60000), ttBattleAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('refuses spoils bigger than any satchel could hold', async () => {
      await seed('users', PLAYER, { coins: 500, ttBattleAt: agoSeconds(9000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_BATTLE + 1), ttBattleAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('lets a robbed player pay up straight away, with no cooldown at all', async () => {
      // The debit half. It needs no cooldown and no proof, because coins going
      // DOWN can only ever cost the writer — and it must not be rate-limited,
      // or a player robbed twice in an hour could not settle the second one.
      await seed('users', PLAYER, { coins: 500000, ttBattleAt: agoSeconds(5) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(-4000), ttBattleAt: serverTimestamp(),
      })).toBe('allowed');
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(-4000), ttBattleAt: serverTimestamp(),
      })).toBe('allowed');
    });

    it('refuses a battle write that moves nothing, so a stamp cannot be reset for free', async () => {
      // The stamp is the cooldown clock. A zero-coin write would let a forger
      // park it wherever they liked.
      await seed('users', PLAYER, { coins: 500, ttBattleAt: agoSeconds(9000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(0), ttBattleAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('refuses a battle write with a client-chosen stamp', async () => {
      await seed('users', PLAYER, { coins: 500, ttBattleAt: agoSeconds(9000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(4000), ttBattleAt: agoSeconds(-99999),
      })).toBe('denied');
    });
  });

  // ── THE RECEIPT ───────────────────────────────────────────────────────────
  // A battle document is the only thing joining the two players. It cannot
  // make the transfer enforceable — rules see one document at a time — so what
  // it does instead is make every one attributable, immutable and small.
  /**
   * TURTLE WARFARE'S TWO COLLECTIONS.
   *
   * The interesting one is `bases`, because a STRANGER can write three of its
   * fields — a raid has to empty the treasury it looted and raise the shield,
   * and the defender may be asleep for hours. That is only safe because no
   * coins live on the document, so every one of those three fields can be
   * checked to move against the writer's own interest.
   */
  describe('bases, and the one write a stranger is allowed', () => {
    const canRead = async (db, id) => {
      try { await getDoc(doc(db, 'bases', id)); return true; } catch { return false; }
    };
    const base = (over = {}) => ({
      ownerUid: PLAYER, name: 'Fort', vault: 0,
      layout: [{ type: 'outpost', x: 5, y: 5, level: 1 }],
      ...over,
    });

    it('lets anybody read one — you cannot raid what you cannot see', async () => {
      await seed('bases', PLAYER, base());
      expect(await canRead(as(OTHER), PLAYER)).toBe(true);
    });

    it('lets the owner build, and refuses a treasury nobody could fill', async () => {
      await seed('bases', PLAYER, base());
      expect(await attempt(as(PLAYER), 'bases', PLAYER, {
        layout: [{ type: 'outpost', x: 5, y: 5, level: 2 }],
      })).toBe('allowed');
      await seed('bases', PLAYER, base());
      expect(await attempt(as(PLAYER), 'bases', PLAYER, { vault: 99999999 })).toBe('denied');
    });

    it('LETS THE OWNER SHELVE A BUILDING, and bounds how much they can shelve', async () => {
      // The shelf: buildings you own that are off the board. It moves no coins
      // in either direction, so there is nothing here to mint — what the rule
      // bounds is document SIZE, the same job and the same number as the
      // layout bound beside it.
      await seed('bases', PLAYER, base());
      expect(await attempt(as(PLAYER), 'bases', PLAYER, {
        layout: [{ type: 'outpost', x: 5, y: 5, level: 1 }],
        stored: [{ type: 'cannon', level: 4 }],
      })).toBe('allowed');

      await seed('bases', PLAYER, base());
      expect(await attempt(as(PLAYER), 'bases', PLAYER, {
        stored: Array.from({ length: 161 }, () => ({ type: 'cannon', level: 1 })),
      })).toBe('denied');

      // And 160 exactly is fine, or the bound is off by one and the test above
      // would pass against a rule that refused every shelf.
      await seed('bases', PLAYER, base());
      expect(await attempt(as(PLAYER), 'bases', PLAYER, {
        stored: Array.from({ length: 160 }, () => ({ type: 'cannon', level: 1 })),
      })).toBe('allowed');
    });

    it('WILL NOT LET YOU SHIELD YOURSELF', async () => {
      // A shield is what a RAIDER leaves behind. Self-served, it would make a
      // base unraidable for ever, which is the whole game switched off by one
      // field write.
      await seed('bases', PLAYER, base());
      expect(await attempt(as(PLAYER), 'bases', PLAYER, {
        shieldUntil: new Date(Date.now() + 86400000),
      })).toBe('denied');
    });

    it('LETS A RAIDER EMPTY THE TREASURY AND RAISE THE SHIELD, together', async () => {
      await seed('bases', PLAYER, base({ vault: 9000 }));
      expect(await attempt(as(OTHER), 'bases', PLAYER, {
        vault: 4000,
        vaultAt: serverTimestamp(),
        shieldUntil: new Date(Date.now() + 8 * 3600000),
        lastRaidedAt: serverTimestamp(),
      })).toBe('allowed');
    });

    /**
     * ── THE RAID THAT LOOKED FINE AND PAID NOTHING ────────────────────────────
     *
     * Reported as "just raided Jake — did not get the 1100 coins I robbed him
     * of". The battle ran, the victory screen showed the loot, and the coins
     * never arrived.
     *
     * A TREASURY IS NOT A NUMBER, IT IS A NUMBER AND A CLOCK. The stored `vault`
     * is what it held at `vaultAt`, and mines have been filling it ever since;
     * vaultNow() adds that accrual. So the client loots against the LIVE total
     * and writes back `vaultNow - loot`, while this rule compares that against
     * the STORED one — and the stored one is smaller by exactly the accrual.
     *
     * The write is therefore refused whenever the accrual since vaultAt is
     * bigger than the loot taken, which is most raids on anybody who has not
     * collected recently. It refuses SILENTLY, and it refuses the FIRST of the
     * two writes, so the second — the raider's own coins — never runs at all.
     *
     * Every test above seeds a base with no vaultAt, so vaultNow equals vault
     * and the accrual is zero. That is the one shape of defender that does not
     * exist in the live game: a base is either being collected from or filling
     * up.
     */
    it('PAYS A RAID ON A TREASURY THAT HAS BEEN FILLING SINCE IT WAS LAST TOUCHED', async () => {
      // Jake: 500 in the vault as of two hours ago, mines running. The client
      // sees vaultNow ≈ 2600, takes half of a well-destroyed base — call it
      // 1100 — and writes back what is left.
      const storedVault = 500;
      const liveVault = 2600;          // what vaultNow() reports after accrual
      const loot = 1100;
      await seed('bases', PLAYER, base({
        vault: storedVault,
        vaultAt: new Date(Date.now() - 2 * 3600000),
        layout: [
          { type: 'outpost', x: 5, y: 5, level: 3 },
          { type: 'mine', x: 2, y: 2, level: 5 },
          { type: 'vault', x: 8, y: 8, level: 5 },
        ],
      }));
      expect(await attempt(as(OTHER), 'bases', PLAYER, {
        vault: liveVault - loot,       // 1500 — MORE than the 500 on the document
        vaultAt: serverTimestamp(),
        shieldUntil: new Date(Date.now() + 8 * 3600000),
        lastRaidedAt: serverTimestamp(),
      })).toBe('allowed');
    });

    it('still refuses a raid that leaves MORE THAN ANY TREASURY CAN HOLD', async () => {
      // The other side of the same fix: allowing for accrual must not become
      // "any number the raider likes".
      //
      // A MONTH SINCE THE LAST COLLECT, deliberately. The accrual allowance is
      // elapsed time times the fastest fill rate, so at two hours it is about
      // 2,500 and refuses a big number all by itself — which is how the first
      // version of this test passed with the MAX_VAULT cap deleted. At a month
      // the allowance is over 900,000 and the cap is the only thing left
      // standing between a raider and any number they care to type.
      await seed('bases', PLAYER, base({
        vault: 500,
        vaultAt: new Date(Date.now() - 30 * 86400000),
        layout: [{ type: 'outpost', x: 5, y: 5, level: 1 }],
      }));
      expect(await attempt(as(OTHER), 'bases', PLAYER, {
        vault: 900000,
        vaultAt: serverTimestamp(),
        shieldUntil: new Date(Date.now() + 8 * 3600000),
        lastRaidedAt: serverTimestamp(),
      })).toBe('denied');
      // And 30,000 — the largest treasury the catalogue can build — is the
      // exact line. A hair over is refused.
      await seed('bases', PLAYER, base({
        vault: 500,
        vaultAt: new Date(Date.now() - 30 * 86400000),
        layout: [{ type: 'outpost', x: 5, y: 5, level: 1 }],
      }));
      expect(await attempt(as(OTHER), 'bases', PLAYER, {
        vault: 30001,
        vaultAt: serverTimestamp(),
        shieldUntil: new Date(Date.now() + 8 * 3600000),
        lastRaidedAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('WILL NOT LET A RAIDER DO ANYTHING ELSE TO YOUR BASE', async () => {
      // The whole reason the stranger write is narrow. Every one of these is a
      // way to wreck somebody's base rather than raid it.
      const raid = {
        vault: 0,
        vaultAt: serverTimestamp(),
        shieldUntil: new Date(Date.now() + 8 * 3600000),
        lastRaidedAt: serverTimestamp(),
      };
      // Flattening the layout.
      await seed('bases', PLAYER, base({ vault: 5000 }));
      expect(await attempt(as(OTHER), 'bases', PLAYER, { ...raid, layout: [] })).toBe('denied');
      // Raising the treasury instead of lowering it.
      await seed('bases', PLAYER, base({ vault: 5000 }));
      expect(await attempt(as(OTHER), 'bases', PLAYER, { ...raid, vault: 20000 })).toBe('denied');
      // Taking more than one raid is worth.
      await seed('bases', PLAYER, base({ vault: 30000 }));
      expect(await attempt(as(OTHER), 'bases', PLAYER, { ...raid, vault: 0 })).toBe('denied');
      // Leaving no shield behind, so they could come straight back.
      await seed('bases', PLAYER, base({ vault: 5000 }));
      expect(await attempt(as(OTHER), 'bases', PLAYER, {
        vault: 0, vaultAt: serverTimestamp(), lastRaidedAt: serverTimestamp(),
      })).toBe('denied');
      // A shield years long, which would park the base out of the game.
      await seed('bases', PLAYER, base({ vault: 5000 }));
      expect(await attempt(as(OTHER), 'bases', PLAYER, {
        ...raid, shieldUntil: new Date(Date.now() + 365 * 86400000),
      })).toBe('denied');
    });

    it('REFUSES A RAID WRITE FROM NOBODY AT ALL', async () => {
      await seed('bases', PLAYER, base({ vault: 5000 }));
      expect(await attempt(env.unauthenticatedContext().firestore(), 'bases', PLAYER, {
        vault: 0, vaultAt: serverTimestamp(),
        shieldUntil: new Date(Date.now() + 8 * 3600000),
        lastRaidedAt: serverTimestamp(),
      })).toBe('denied');
    });
  });

  describe('the raid receipt', () => {
    const create = async (db, id, data) => {
      try { await setDoc(doc(db, 'raids', id), data); return 'allowed'; }
      catch { return 'denied'; }
    };
    const receipt = (over = {}) => ({
      attackerUid: PLAYER, attackerName: 'Me',
      defenderUid: OTHER, defenderName: 'Them',
      loot: 500, stars: 2, destruction: 0.7,
      createdAt: serverTimestamp(),
      ...over,
    });

    it('is signed by the raider and nobody else', async () => {
      expect(await create(as(PLAYER), 'r1', receipt())).toBe('allowed');
      expect(await create(as(OTHER), 'r2', receipt())).toBe('denied');
    });

    it('CANNOT BE WRITTEN LARGER THAN THE LOOT CLAUSE ALLOWS', async () => {
      // The two have to agree, or a legitimate maximum raid writes a receipt
      // the server refuses while the coins have already landed.
      expect(await create(as(PLAYER), 'r3',
        receipt({ loot: MAX_TW_LOOT }))).toBe('allowed');
      expect(await create(as(PLAYER), 'r4',
        receipt({ loot: MAX_TW_LOOT + 1 }))).toBe('denied');
      expect(await create(as(PLAYER), 'r5',
        receipt({ stars: 9 }))).toBe('denied');
    });

    it('cannot be a raid on yourself', async () => {
      expect(await create(as(PLAYER), 'r6',
        receipt({ defenderUid: PLAYER }))).toBe('denied');
    });

    it('CANNOT BE EDITED AFTERWARDS — a receipt somebody can change is not one', async () => {
      await seed('raids', 'r7', { ...receipt(), createdAt: new Date() });
      expect(await attempt(as(PLAYER), 'raids', 'r7', { loot: 1 })).toBe('denied');
      expect(await attempt(as(OTHER), 'raids', 'r7', { loot: 1 })).toBe('denied');
    });

    /**
     * THE REPLAY, which is a stranger writing into YOUR defence log.
     *
     * Nothing in it is worth forging — it moves no coins, and the loot on the
     * same document is bounded by the clauses above whatever the replay claims.
     * What is worth bounding is SIZE: the log fetches twenty rows, and without
     * a cap one raid could park a document of any size in there.
     */
    // MAPS, NOT TUPLES, and that is not a style choice: Firestore cannot store
    // an array inside an array. This suite is what found it — the first version
    // of the replay wrote `[t, id, x, y]` and every write was refused, on a
    // path the unit tests could not see because they never touch a real
    // Firestore. See scriptToWire.
    const script = (n) => Array.from({ length: n }, (_, i) => ({ t: i * 0.1, id: 'grunt', x: 0, y: 6 }));
    const layout = (n) => Array.from({ length: n }, (_, i) => ({ type: 'wall', x: i % 14, y: 1, level: 1 }));

    it('CARRIES A REPLAY, so a defender can watch a raid a person made', async () => {
      expect(await create(as(PLAYER), 'r8', receipt({
        replay: { seed: 7, script: script(150), layout: layout(120), army: { grunt: 150 }, levels: { grunt: 5 } },
      }))).toBe('allowed');
    });

    it('LEAVES ROOM FOR THE BIGGEST HONEST RAID', async () => {
      // Camp space tops out at 150 and the cheapest troop houses at 1, so 150
      // deploys is a real raid. A bound that refused one would fail the receipt
      // after the loot had already been banked.
      expect(await create(as(PLAYER), 'r9', receipt({
        replay: { seed: 7, script: script(160), layout: layout(160) },
      }))).toBe('allowed');
    });

    it('REFUSES A REPLAY BIGGER THAN THAT', async () => {
      expect(await create(as(PLAYER), 'r10', receipt({
        replay: { seed: 7, script: script(161), layout: layout(10) },
      }))).toBe('denied');
      expect(await create(as(PLAYER), 'r11', receipt({
        replay: { seed: 7, script: script(10), layout: layout(161) },
      }))).toBe('denied');
    });

    it('still allows a receipt with no replay at all', async () => {
      // An older client sends none, and a rule that INSISTED on one would
      // refuse every raid from every phone still holding the previous bundle.
      expect(await create(as(PLAYER), 'r12', receipt())).toBe('allowed');
    });
  });

  describe('the for-fun arcade record', () => {
    /**
     * A leaderboard nobody is paid for, so what these cases hold is that the
     * BOARD stays worth reading: one step per write, never downwards, never
     * somebody else's row, and the server's stamp on every one of them.
     */
    const write = async (db, uid, data, create = false) => {
      try {
        if (create) await setDoc(doc(db, 'funStreaks', uid), data);
        else await updateDoc(doc(db, 'funStreaks', uid), data);
        return 'allowed';
      } catch { return 'denied'; }
    };
    const row = (best, over = {}) => ({ best, at: serverTimestamp(), ...over });

    it('STARTS AT ONE, on your own row', async () => {
      expect(await write(as(PLAYER), PLAYER, row(1), true)).toBe('allowed');
    });

    it('REFUSES A FIRST ROW THAT IS NOT ONE', async () => {
      // The whole bound in one case: without it a brand-new player writes 500
      // in a single request and the board is finished.
      expect(await write(as(PLAYER), PLAYER, row(500), true)).toBe('denied');
      expect(await write(as(PLAYER), PLAYER, row(2), true)).toBe('denied');
    });

    it('CLIMBS BY EXACTLY ONE, and refuses a jump', async () => {
      await seed('funStreaks', PLAYER, { best: 7, at: agoSeconds(60) });
      expect(await write(as(PLAYER), PLAYER, row(9))).toBe('denied');
      expect(await write(as(PLAYER), PLAYER, row(8))).toBe('allowed');
    });

    it('NEVER GOES DOWN, because it is a forever record', async () => {
      await seed('funStreaks', PLAYER, { best: 7, at: agoSeconds(60) });
      expect(await write(as(PLAYER), PLAYER, row(6))).toBe('denied');
      expect(await write(as(PLAYER), PLAYER, row(0))).toBe('denied');
    });

    it('IS CAPPED, so a scripted run cannot make the board silly', async () => {
      await seed('funStreaks', PLAYER, { best: 500, at: agoSeconds(60) });
      expect(await write(as(PLAYER), PLAYER, row(501))).toBe('denied');
    });

    it("REFUSES A ROW IN SOMEBODY ELSE'S NAME", async () => {
      await seed('funStreaks', OTHER, { best: 3, at: agoSeconds(60) });
      expect(await write(as(PLAYER), OTHER, row(4))).toBe('denied');
      expect(await write(as(PLAYER), OTHER, row(1), true)).toBe('denied');
    });

    it('refuses a back-dated stamp, or none at all', async () => {
      // The stamp is what makes N writes cost N round trips rather than N
      // being chosen. A client-supplied time would let them all be the same.
      await seed('funStreaks', PLAYER, { best: 7, at: agoSeconds(60) });
      expect(await write(as(PLAYER), PLAYER, { best: 8, at: agoSeconds(99999) }))
        .toBe('denied');
      expect(await write(as(PLAYER), PLAYER, { best: 8 })).toBe('denied');
    });

    it('refuses an extra field riding along', async () => {
      // A name here would be a name chosen for a public list. They are read
      // from users/{uid} instead, which another player cannot write.
      expect(await write(as(PLAYER), PLAYER,
        row(1, { displayName: 'Cheater' }), true)).toBe('denied');
    });

    it('is readable by everybody signed in, which is what a board needs', async () => {
      await seed('funStreaks', OTHER, { best: 12, at: agoSeconds(60) });
      try {
        await getDoc(doc(as(PLAYER), 'funStreaks', OTHER));
      } catch { expect.unreachable('the board cannot be read'); }
    });

    it('CANNOT BE DELETED BY ITS OWNER, and can by an admin', async () => {
      await seed('funStreaks', PLAYER, { best: 9, at: agoSeconds(60) });
      const del = async (db) => {
        try { await deleteDoc(doc(db, 'funStreaks', PLAYER)); return 'allowed'; }
        catch { return 'denied'; }
      };
      expect(await del(as(PLAYER))).toBe('denied');
      expect(await del(as('admin', ADMIN_EMAIL))).toBe('allowed');
    });
  });

  describe('the battle receipt', () => {
    const receipt = (over = {}) => ({
      attackerUid: PLAYER, attackerTurtle: 'Shelly',
      defenderUid: OTHER, defenderTurtle: 'Nibs',
      attackerWon: true, amount: 4000, tier: 'day',
      settled: false, unsettledFor: OTHER, createdAt: serverTimestamp(), ...over,
    });
    const write = async (db, id, data) => {
      try { await setDoc(doc(db, 'battles', id), data); return 'allowed'; }
      catch { return 'denied'; }
    };

    it('is written by the raider', async () => {
      expect(await write(as(PLAYER), 'b1', receipt())).toBe('allowed');
    });

    it("REFUSES ONE SIGNED IN SOMEBODY ELSE'S NAME", async () => {
      // Without this a player could invent robberies committed by anyone, and
      // the coin tracker would have no way to tell whose they were.
      expect(await write(as(PLAYER), 'b1', receipt({ attackerUid: OTHER }))).toBe('denied');
    });

    it('refuses one where you rob yourself', async () => {
      expect(await write(as(PLAYER), 'b1', receipt({ defenderUid: PLAYER }))).toBe('denied');
    });

    it('refuses one worth more than a satchel could hold', async () => {
      // Has to agree with the user-doc ceiling exactly, or the biggest
      // legitimate robbery in the game is refused on one side and allowed on
      // the other.
      // Read off the receipt rule itself, and asserted to MATCH the user-doc
      // ceiling — the two are separate literals in the rules and the only thing
      // that makes them one number is a check like this.
      const receiptCap = Number(/'amount', -1\) <= (\d+)/.exec(RULES_TEXT)[1]);
      expect(receiptCap, 'the receipt and the transfer disagree').toBe(MAX_BATTLE);
      expect(await write(as(PLAYER), 'b1', receipt({ amount: receiptCap + 1 }))).toBe('denied');
      expect(await write(as(PLAYER), 'b2', receipt({ amount: receiptCap }))).toBe('allowed');
      expect(await write(as(PLAYER), 'b3', receipt({ amount: -1 }))).toBe('denied');
    });

    it('refuses one back-dated, or already settled', async () => {
      expect(await write(as(PLAYER), 'b1', receipt({ createdAt: agoSeconds(99999) }))).toBe('denied');
      expect(await write(as(PLAYER), 'b2', receipt({ settled: true }))).toBe('denied');
    });

    it('REFUSES ONE WRITTEN PRE-BLANKED, WHICH WOULD HIDE IT FROM THE VICTIM', async () => {
      // `unsettledFor` is what the victim's "what do I owe" query matches on.
      // A raider who could write it empty — or point it at somebody else —
      // would land a robbery the person paying for it never sees.
      expect(await write(as(PLAYER), 'b1', receipt({ unsettledFor: '' }))).toBe('denied');
      expect(await write(as(PLAYER), 'b2', receipt({ unsettledFor: PLAYER }))).toBe('denied');
    });

    it('refuses one for a quest that does not exist', async () => {
      expect(await write(as(PLAYER), 'b1', receipt({ tier: 'infinite' }))).toBe('denied');
    });

    it('ACCEPTS ONE ON EVERY ROAD A BATTLE CAN HAPPEN ON', async () => {
      /**
       * ── THE BUG THIS EXISTS FOR, AND IT MINTED COINS ────────────────────
       *
       * This clause carried its own list of road ids and it went stale:
       * ['short', 'day', 'long', 'epic'], three roads after the Reef Run, the
       * Trade Winds and the Deep had shipped. A receipt naming one of those
       * three was refused.
       *
       * And refused is WORSE than it sounds. The winner's spoils are a
       * separate write on their own document under their own ceiling; this
       * receipt is what bills the LOSER, because `unsettledFor` is what his
       * "what do I owe" query matches on. recordBattle swallows a refusal by
       * design, so that a broken receipt cannot cost a winner a haul they
       * legitimately earned. Winner paid, loser never charged, coins out of
       * nowhere — on three of the seven roads a turtle could be robbed on.
       *
       * Nothing caught it: the unit test asked whether 'reef' appeared
       * ANYWHERE in firestore.rules, and it did, in the other clause.
       *
       * So this walks the real catalogue and writes a receipt for each road.
       * Sabotage: narrow turtleRoads() back to four ids and this names the
       * first road it left out.
       */
      const roads = QUEST_TIERS.filter(q => !q.grand);
      expect(roads.length, 'no ordinary roads to check').toBeGreaterThan(6);
      for (const q of roads) {
        expect(await write(as(PLAYER), `b_${q.id}`, receipt({ tier: q.id })),
          `a robbery on the ${q.name} is refused by the server`).toBe('allowed');
      }
    });

    it('is read by both sides and by an admin, and by nobody else', async () => {
      await seed('battles', 'b1', { ...receipt(), createdAt: new Date() });
      const read = async (db) => {
        try { await getDoc(doc(db, 'battles', 'b1')); return 'allowed'; } catch { return 'denied'; }
      };
      expect(await read(as(PLAYER))).toBe('allowed');
      expect(await read(as(OTHER))).toBe('allowed');
      expect(await read(as('admin', ADMIN_EMAIL))).toBe('allowed');
      expect(await read(as('nosy'))).toBe('denied');
    });

    it('is settled by the victim, once', async () => {
      await seed('battles', 'b1', { ...receipt(), createdAt: new Date() });
      expect(await attempt(as(OTHER), 'battles', 'b1', {
        settled: true, settledAt: serverTimestamp(), unsettledFor: '',
      })).toBe('allowed');
      // And never again — otherwise the winnings are claimable forever.
      expect(await attempt(as(OTHER), 'battles', 'b1', {
        settled: true, settledAt: serverTimestamp(), unsettledFor: '',
      })).toBe('denied');
    });

    it('CANNOT BE SETTLED BY THE RAIDER, who would settle it before it was seen', async () => {
      await seed('battles', 'b1', { ...receipt(), createdAt: new Date() });
      expect(await attempt(as(PLAYER), 'battles', 'b1', {
        settled: true, settledAt: serverTimestamp(), unsettledFor: '',
      })).toBe('denied');
    });

    it('refuses a settlement that leaves it in the victim\'s open queue', async () => {
      // The two flags have to move together. Marking it settled while leaving
      // `unsettledFor` pointing at the victim would keep paying him out every
      // visit; the settled check alone would not catch it, because the query
      // never reads `settled`.
      await seed('battles', 'b1', { ...receipt(), createdAt: new Date() });
      expect(await attempt(as(OTHER), 'battles', 'b1', {
        settled: true, settledAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('cannot be re-opened, or have its amount edited on the way through', async () => {
      await seed('battles', 'b1', { ...receipt(), settled: true, unsettledFor: '', createdAt: new Date() });
      expect(await attempt(as(OTHER), 'battles', 'b1', {
        settled: false, settledAt: serverTimestamp(), unsettledFor: OTHER,
      })).toBe('denied');
      await seed('battles', 'b2', { ...receipt(), createdAt: new Date() });
      expect(await attempt(as(OTHER), 'battles', 'b2', {
        settled: true, settledAt: serverTimestamp(), unsettledFor: '', amount: 75000,
      })).toBe('denied');
    });

    // ── THE QUERIES THEMSELVES ────────────────────────────────────────────
    // Rules are not filters: a LIST is judged against every document it would
    // return, so a query that reaches one document the caller may not read
    // fails entirely rather than quietly skipping it. Every getDoc case above
    // could pass while the query the game actually runs is refused, so the
    // queries are run here as well.
    it('lets a player LIST the battles he still owes', async () => {
      await seed('battles', 'b1', { ...receipt(), createdAt: new Date() });
      const q = query(collection(as(OTHER), 'battles'),
        where('unsettledFor', '==', OTHER), limit(20));
      const snap = await getDocs(q);
      expect(snap.size).toBe(1);
    });

    it("REFUSES A LIST THAT WOULD REACH SOMEBODY ELSE'S BATTLES", async () => {
      // The whole point of the marker: an unconstrained list is refused, so
      // nobody can read the whole battle history of the game.
      await seed('battles', 'b1', { ...receipt(), createdAt: new Date() });
      let outcome = 'allowed';
      try { await getDocs(query(collection(as('nosy'), 'battles'), limit(20))); }
      catch { outcome = 'denied'; }
      expect(outcome).toBe('denied');
    });

    it('is removed only by an admin', async () => {
      await seed('battles', 'b1', { ...receipt(), createdAt: new Date() });
      const del = async (db) => {
        try { await deleteDoc(doc(db, 'battles', 'b1')); return 'allowed'; } catch { return 'denied'; }
      };
      expect(await del(as(PLAYER))).toBe('denied');
      expect(await del(as(OTHER))).toBe('denied');
      expect(await del(as('admin', ADMIN_EMAIL))).toBe('allowed');
    });
  });
});

// ── THE AUDIT BASELINE ──────────────────────────────────────────────────────

// ── THE HUNT ────────────────────────────────────────────────────────────────
// The tycoon's active limb, on the same document as its passive one. The
// combat is not verified and cannot be — a tap has no server-visible clock —
// so the whole of its security is two numbers on the user document.
/**
 * THE ANIMALS' KIT — a hundred bought cosmetics across eight equip slots.
 *
 * Nothing about them is a new mechanism: they are ordinary shop items, so the
 * purchase rule and the equip rule are the ones that already existed. What IS
 * new is eight more slots on `isValidEquip` and a hundred more entries in
 * `shopItemPrices`, both on the user document — whose dispatcher has twice hit
 * Firestore's thousand-expression budget. So the case that matters most here is
 * the dullest one: that an ordinary equip still goes through at all.
 */
describe('the turtle\'s and the tiger\'s kit', () => {
  const OWNED = ['tg_hat_tricorn', 'tgr_held_shotgun', 'tg_body_navcape'];

  it('EQUIPS SOMETHING THE INVENTORY HOLDS', async () => {
    await seed('users', PLAYER, { coins: 500, inventory: OWNED, equipped: {} });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      'equipped.turtleHat': 'tg_hat_tricorn',
    })).toBe('allowed');
  });

  it('REFUSES TO EQUIP SOMETHING NOBODY OWNS', async () => {
    await seed('users', PLAYER, { coins: 500, inventory: OWNED, equipped: {} });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      'equipped.turtleHat': 'tg_hat_coral',
    })).toBe('denied');
  });

  it('guards every one of the eight slots, not just the first', async () => {
    // Eight near-identical clauses is exactly the shape where one gets left
    // out, and a single unguarded slot means any item in the game can be worn
    // in it without owning it.
    const slots = [
      ['turtleHat', 'tg_hat_coral'], ['turtleFace', 'tg_face_leviathan'],
      ['turtleHeld', 'tg_held_katana'], ['turtleBody', 'tg_body_void'],
      ['tigerHat', 'tgr_hat_halo'], ['tigerFace', 'tgr_face_void'],
      ['tigerHeld', 'tgr_held_flag'], ['tigerBody', 'tgr_body_voidmail'],
    ];
    for (const [slot, unowned] of slots) {
      await seed('users', PLAYER, { coins: 500, inventory: OWNED, equipped: {} });
      expect(await attempt(as(PLAYER), 'users', PLAYER, { [`equipped.${slot}`]: unowned }),
        `${slot} let an unowned item through`).toBe('denied');
    }
  });

  it('lets a slot be emptied', async () => {
    await seed('users', PLAYER, {
      coins: 500, inventory: OWNED, equipped: { turtleHat: 'tg_hat_tricorn' },
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      'equipped.turtleHat': null,
    })).toBe('allowed');
  });

  it('BUYS ONE AT THE CATALOGUE PRICE, and refuses any other number', async () => {
    // A hundred prices were added to shopItemPrices. One missing or wrong stops
    // the write that grants the item — so the player pays and gets nothing.
    await seed('users', PLAYER, { coins: 500000, inventory: [] });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(-5200), inventory: ['tg_hat_tricorn'],
    })).toBe('allowed');
    await seed('users', PLAYER, { coins: 500000, inventory: [] });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(-100), inventory: ['tg_hat_tricorn'],
    })).toBe('denied');
  });

  it('prices the dearest and the cheapest of them, at both ends of the hundred', async () => {
    for (const [id, price] of [['tg_face_tide', 1500], ['tgr_body_voidmail', 420000]]) {
      await seed('users', PLAYER, { coins: 900000, inventory: [] });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(-price), inventory: [id],
      }), `${id} is not priced in the rules`).toBe('allowed');
    }
  });

  it('STILL LETS AN ORDINARY EQUIP THROUGH — the budget case', async () => {
    // Eight more clauses on a dispatcher that has run out of Firestore's
    // expression budget twice before. A budget failure reads as a denial, so
    // this is the canary: an equip of the OLDEST slot, which is evaluated
    // after all eight of the new ones.
    await seed('users', PLAYER, { coins: 500, inventory: ['car_usa'], equipped: {} });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      'equipped.carSkin': 'car_usa',
    })).toBe('allowed');
  });
});

describe('the hunt', () => {
  // Its own turtle fixture: this block sits outside the turtle's describe, so
  // `hatched` is not in scope here. Sharing it by hoisting would tangle two
  // suites that are only related by living on one document.
  const base = (over = {}) => ({
    name: 'Shelly', color: 'moss', pattern: 'plates',
    fortune: 1, speed: 1, shell: 1, satchel: 1,
    quest: null, collectedAt: new Date(), createdAt: new Date(), ...over,
  });
  const woken = (over = {}) => base({
    huntName: 'Rajah', huntPower: 1, huntSpeed: 1, huntFury: 1, huntKills: 0,
    huntAt: new Date(), ...over,
  });
  const upd = (db, uid, data) => attempt(db, 'turtles', uid, data);

  it('wakes him on a turtle that already exists', async () => {
    await seed('turtles', PLAYER, base());
    expect(await upd(as(PLAYER), PLAYER, {
      huntName: 'Rajah', huntPower: 1, huntSpeed: 1, huntFury: 1,
      huntKills: 0, huntAt: serverTimestamp(),
    })).toBe('allowed');
  });

  it('REFUSES A PRE-UPGRADED ONE', async () => {
    await seed('turtles', PLAYER, base());
    expect(await upd(as(PLAYER), PLAYER, {
      huntName: 'Rajah', huntPower: 10, huntSpeed: 1, huntFury: 1,
      huntKills: 0, huntAt: serverTimestamp(),
    })).toBe('denied');
  });

  it('takes one rank at a time, and never two tracks at once', async () => {
    await seed('turtles', PLAYER, woken());
    expect(await upd(as(PLAYER), PLAYER, { huntPower: 2 })).toBe('allowed');
    await seed('turtles', PLAYER, woken());
    expect(await upd(as(PLAYER), PLAYER, { huntPower: 3 })).toBe('denied');
    await seed('turtles', PLAYER, woken());
    expect(await upd(as(PLAYER), PLAYER, { huntPower: 2, huntSpeed: 2 })).toBe('denied');
  });

  it('NEVER MOVES THE TURTLE\'S OWN TRACKS, which share this document', async () => {
    // The reason every hunt field is prefixed. Two tracks called Speed on one
    // object is a bug waiting for somebody to write the wrong one — and the
    // turtle's Speed is gated on work the hunt knows nothing about.
    await seed('turtles', PLAYER, woken({ lifetime: 0 }));
    expect(await upd(as(PLAYER), PLAYER, { huntSpeed: 2, speed: 2 })).toBe('denied');
    expect(await upd(as(PLAYER), PLAYER, { speed: 2 })).toBe('denied');
  });

  it('never lets the kill counter go backwards', async () => {
    await seed('turtles', PLAYER, woken({ huntKills: 500 }));
    expect(await upd(as(PLAYER), PLAYER, {
      huntAt: serverTimestamp(), huntKills: 600,
    })).toBe('allowed');
    expect(await upd(as(PLAYER), PLAYER, {
      huntAt: serverTimestamp(), huntKills: 5,
    })).toBe('denied');
  });

  it('cannot be woken at hatching', async () => {
    const create = async (data) => {
      try { await setDoc(doc(as(OTHER), 'turtles', OTHER), data); return 'allowed'; }
      catch { return 'denied'; }
    };
    expect(await create({
      name: 'Cheat', color: 'moss', pattern: 'plates',
      fortune: 1, speed: 1, shell: 1, satchel: 1, quest: null,
      collectedAt: serverTimestamp(), createdAt: serverTimestamp(),
      huntName: 'Rajah',
    })).toBe('denied');
  });

  describe('the two ceilings, which are the whole of it', () => {
    it('pays what elapsed time could have produced', async () => {
      await seed('users', PLAYER, { coins: 500, tgAt: agoSeconds(1800) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(25000), tgAt: serverTimestamp(),
        tgDate: '2026-08-13', tgEarnedToday: 25000,
      })).toBe('allowed');
    });

    it('REFUSES A BURST — more than the seconds allow', async () => {
      await seed('users', PLAYER, { coins: 500, tgAt: agoSeconds(10) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(25000), tgAt: serverTimestamp(),
        tgDate: '2026-08-13', tgEarnedToday: 25000,
      })).toBe('denied');
    });

    it('REFUSES MORE THAN A DAY IS WORTH, however long it waited', async () => {
      // Read out of the rule rather than typed here. The ceiling has moved
      // twice — down when the hunt stopped being its own game, up again when
      // the tiger got a prestige ladder — and a case pinned to a stale number
      // keeps passing while the real ceiling climbs away from it.
      await seed('users', PLAYER, { coins: 500, tgAt: agoSeconds(200000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(TIGER_DAILY + 1), tgAt: serverTimestamp(),
        tgDate: '2026-08-13', tgEarnedToday: TIGER_DAILY + 1,
      })).toBe('denied');
      // And the rung below it is taken, so a ceiling accidentally set to zero
      // could not pass the line above.
      await seed('users', PLAYER, { coins: 500, tgAt: agoSeconds(200000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(TIGER_DAILY), tgAt: serverTimestamp(),
        tgDate: '2026-08-13', tgEarnedToday: TIGER_DAILY,
      })).toBe('allowed');
    });

    // Seeds a claim 200 seconds in the past and expects the rule to count it
    // as TODAY. In the first 200 seconds after midnight UTC that seed lands
    // on yesterday, sameDayAsLastClaim says no, and the "allowed" half is
    // refused - which is how the rules deploy went red at 00:03:38 UTC on a
    // commit the suite had passed an hour earlier. Skipped in that window
    // rather than seeded closer, because the claim also needs real seconds
    // behind it for the rate bound.
    const secondsSinceUtcMidnight = (Date.now() % 86400000) / 1000;
    it.skipIf(secondsSinceUtcMidnight < 240)('counts the day up, and refuses a second claim that would pass the cap', async () => {
      // Both halves are placed against the rule's own ceiling: just under it,
      // then a step over.
      const almost = TIGER_DAILY - 1000;
      await seed('users', PLAYER, {
        coins: 500, tgAt: agoSeconds(200), tgDate: '2026-08-13', tgEarnedToday: almost - 500,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(500), tgAt: serverTimestamp(),
        tgDate: '2026-08-13', tgEarnedToday: almost,
      })).toBe('allowed');
      await seed('users', PLAYER, {
        coins: 500, tgAt: agoSeconds(200), tgDate: '2026-08-13', tgEarnedToday: almost,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(2000), tgAt: serverTimestamp(),
        tgDate: '2026-08-13', tgEarnedToday: almost + 2000,
      })).toBe('denied');
    });

    it('REFUSES A RUNNING TOTAL THAT DOES NOT MATCH WHAT WAS PAID', async () => {
      await seed('users', PLAYER, {
        coins: 500, tgAt: agoSeconds(200000), tgDate: '2026-08-13', tgEarnedToday: 10000,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(9000), tgAt: serverTimestamp(),
        tgDate: '2026-08-13', tgEarnedToday: 10001,
      })).toBe('denied');
    });

    it('starts the count again on a new day', async () => {
      await seed('users', PLAYER, {
        coins: 500, tgAt: agoSeconds(200000), tgDate: '2026-08-12', tgEarnedToday: 30000,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(9000), tgAt: serverTimestamp(),
        tgDate: '2026-08-13', tgEarnedToday: 9000,
      })).toBe('allowed');
    });

    it('TAKES A WHOLE SESSION OF BANKS, not just the first one', async () => {
      // Every other case here seeds `tgEarnedToday` by hand and attempts ONE
      // write, which covers the rule beautifully and covered the CLIENT
      // nowhere. The live bug lived in that gap: the first bank of the day
      // agreed with the rule by coincidence — before.tgDate was yesterday, so
      // both sides used a previous total of zero — and every bank after it sent
      // zero again and was refused. Silently, because a failed bank cannot be
      // acted on mid-fight.
      //
      // So this one carries the running total FROM WHAT THE PREVIOUS WRITE
      // STORED rather than from a number typed here. The clock is wound back
      // fifteen seconds between banks, which is the timer the screen actually
      // uses — writing them back to back instead would fail on the RATE
      // ceiling and prove nothing about the total.
      await seed('users', PLAYER, { coins: 500, tgAt: agoSeconds(200000) });
      let running = 0;
      for (const pay of [10, 12, 40, 9, 300]) {
        const stored = (await readAsAdmin('users', PLAYER)).tgEarnedToday || 0;
        expect(stored, 'the previous bank did not land').toBe(running);
        running += pay;
        expect(await attempt(as(PLAYER), 'users', PLAYER, {
          coins: increment(pay), tgAt: serverTimestamp(),
          tgDate: '2026-08-13', tgEarnedToday: running,
        }), `bank of ${pay} refused`).toBe('allowed');
        await ageTigerClock(PLAYER, 15);
      }
      expect((await readAsAdmin('users', PLAYER)).coins).toBe(500 + running);
    });

    it('REFUSES A SESSION THAT KEEPS RESTARTING ITS OWN COUNT', async () => {
      // The failing shape, stated exactly. A client that reports only what THIS
      // bank paid — rather than the day's running total — would earn without
      // limit if the rule let it through, so the refusal is correct and the
      // client is what had to change.
      await seed('users', PLAYER, { coins: 500, tgAt: agoSeconds(200000) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(10), tgAt: serverTimestamp(),
        tgDate: '2026-08-13', tgEarnedToday: 10,
      })).toBe('allowed');
      // Spaced like the real timer, so the refusal below can only be about the
      // total. Back to back it would be refused by the RATE ceiling instead,
      // and would pass while proving nothing.
      await ageTigerClock(PLAYER, 15);
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(12), tgAt: serverTimestamp(),
        tgDate: '2026-08-13', tgEarnedToday: 12,
      })).toBe('denied');
      // The same write with the total carried forward is taken — which is what
      // makes the line above a statement about the total and nothing else.
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(12), tgAt: serverTimestamp(),
        tgDate: '2026-08-13', tgEarnedToday: 22,
      })).toBe('allowed');
    });

    /**
     * THE TIGER'S OWN PRESTIGE LADDER, on the turtle document.
     *
     * Same shape as the turtle's and safe for the same reason: all three claws
     * at ten before and at one after, in ONE write, level up by exactly one.
     * There is no way to spend that shape on anything but a full reset.
     *
     * What it costs is on the OTHER document and is the thing to keep in view —
     * the daily ceiling rose from 30,000 to 75,000 to make room for it, and
     * that ceiling is also what a forged claim can mint. Which is why the cap
     * at ten matters more than it looks.
     */
    describe('sending a maxed tiger round again', () => {
      const clawed = (over = {}) => ({
        name: 'Shelly', color: 'moss', pattern: 'plates',
        fortune: 1, speed: 1, shell: 1, satchel: 1, quest: null,
        huntName: 'Rajah', huntPower: 10, huntSpeed: 10, huntFury: 10, huntKills: 4000,
        ...over,
      });
      const round = (over = {}) => ({
        huntPower: 1, huntSpeed: 1, huntFury: 1, huntPrestige: 1, ...over,
      });

      it('takes a full reset from a fully-clawed tiger', async () => {
        await seed('turtles', PLAYER, clawed());
        expect(await attempt(as(PLAYER), 'turtles', PLAYER, round())).toBe('allowed');
      });

      it('REFUSES IT WITH A CLAW STILL SHORT', async () => {
        for (const claw of ['huntPower', 'huntSpeed', 'huntFury']) {
          await seed('turtles', PLAYER, clawed({ [claw]: 9 }));
          expect(await attempt(as(PLAYER), 'turtles', PLAYER, round()),
            `${claw} at 9 was let through`).toBe('denied');
        }
      });

      it('REFUSES CLAWS THAT DO NOT ACTUALLY RESET', async () => {
        // The whole price of the multiplier. Keeping a maxed claw through a
        // prestige is a permanent bonus for nothing.
        for (const claw of ['huntPower', 'huntSpeed', 'huntFury']) {
          await seed('turtles', PLAYER, clawed());
          expect(await attempt(as(PLAYER), 'turtles', PLAYER, round({ [claw]: 10 })),
            `${claw} stayed at 10`).toBe('denied');
        }
      });

      it('REFUSES A JUMP OF MORE THAN ONE LEVEL', async () => {
        await seed('turtles', PLAYER, clawed());
        expect(await attempt(as(PLAYER), 'turtles', PLAYER, round({ huntPrestige: 2 })))
          .toBe('denied');
        await seed('turtles', PLAYER, clawed({ huntPrestige: 3 }));
        expect(await attempt(as(PLAYER), 'turtles', PLAYER, round({ huntPrestige: 9 })))
          .toBe('denied');
      });

      it('counts up from where it was', async () => {
        await seed('turtles', PLAYER, clawed({ huntPrestige: 3 }));
        expect(await attempt(as(PLAYER), 'turtles', PLAYER, round({ huntPrestige: 4 })))
          .toBe('allowed');
      });

      it('STOPS AT THE TOP, which is what the raised daily ceiling was cut for', async () => {
        // Read out of the rule, like every other boundary here.
        await seed('turtles', PLAYER, clawed({ huntPrestige: HUNT_PRESTIGE_CAP - 1 }));
        expect(await attempt(as(PLAYER), 'turtles', PLAYER,
          round({ huntPrestige: HUNT_PRESTIGE_CAP }))).toBe('allowed');
        await seed('turtles', PLAYER, clawed({ huntPrestige: HUNT_PRESTIGE_CAP }));
        expect(await attempt(as(PLAYER), 'turtles', PLAYER,
          round({ huntPrestige: HUNT_PRESTIGE_CAP + 1 }))).toBe('denied');
      });

      it('REFUSES A LEVEL SMUGGLED IN WITHOUT THE RESET', async () => {
        // The cheapest exploit if the key list were loose: bump the number and
        // touch nothing else.
        await seed('turtles', PLAYER, clawed());
        expect(await attempt(as(PLAYER), 'turtles', PLAYER, { huntPrestige: 1 }))
          .toBe('denied');
        expect(await attempt(as(PLAYER), 'turtles', PLAYER, { huntPrestige: 10 }))
          .toBe('denied');
      });

      it('LEAVES THE KILL COUNT AND THE NAME ALONE', async () => {
        // Not in the key list, so a prestige cannot be spent as a free rename
        // or used to reset the creature ladder.
        await seed('turtles', PLAYER, clawed());
        expect(await attempt(as(PLAYER), 'turtles', PLAYER, round({ huntKills: 0 })))
          .toBe('denied');
        expect(await attempt(as(PLAYER), 'turtles', PLAYER, round({ huntName: 'Other' })))
          .toBe('denied');
      });

      it('does not touch the turtle’s own ladder', async () => {
        await seed('turtles', PLAYER, clawed());
        expect(await attempt(as(PLAYER), 'turtles', PLAYER, round({ prestige: 1 })))
          .toBe('denied');
        expect(await attempt(as(PLAYER), 'turtles', PLAYER, round({ fortune: 10 })))
          .toBe('denied');
      });

      it('CANNOT BE HATCHED INTO — a fresh turtle arrives with no ladder climbed', async () => {
        // Otherwise the cheapest exploit of all: hatch carrying a level, wake a
        // tiger, and collect the top multiplier having done nothing.
        let outcome = 'allowed';
        try {
          await setDoc(doc(as(PLAYER), 'turtles', PLAYER), {
            name: 'Cheat', color: 'moss', pattern: 'plates',
            fortune: 1, speed: 1, shell: 1, satchel: 1, quest: null,
            collectedAt: serverTimestamp(), createdAt: serverTimestamp(),
            huntPrestige: 10,
          });
        } catch { outcome = 'denied'; }
        expect(outcome).toBe('denied');
      });
    });

    // ── TURTLE WARFARE ────────────────────────────────────────────────────

    it('pays a treasury collection at the mining rate, and no faster', async () => {
      // The one true faucet in that game, so it is bounded by ELAPSED TIME at
      // the best possible production rate rather than by a flat ceiling — the
      // satchel shape. Four maxed mines make 1,280 an hour.
      await seed('users', PLAYER, { coins: 500, twAt: agoSeconds(36000) });   // 10h
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(12000), twAt: serverTimestamp(),
      })).toBe('allowed');
      // The same claim a minute later is worth about a minute's mining.
      await seed('users', PLAYER, { coins: 500, twAt: agoSeconds(60) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(12000), twAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('refuses a treasury bigger than any treasury could hold', async () => {
      await seed('users', PLAYER, { coins: 500, twAt: agoSeconds(9999999) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_TW_COLLECT + 1), twAt: serverTimestamp(),
      })).toBe('denied');
      await seed('users', PLAYER, { coins: 500, twAt: agoSeconds(9999999) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_TW_COLLECT), twAt: serverTimestamp(),
      })).toBe('allowed');
    });

    it('pays raid loot, and rate-limits the next raid', async () => {
      expect(TW_RAID_COOLDOWN, 'the raid clause has no cooldown at all').toBeGreaterThan(0);
      await seed('users', PLAYER, { coins: 500, twRaidAt: agoSeconds(TW_RAID_COOLDOWN + 10) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_TW_LOOT), twRaidAt: serverTimestamp(),
      })).toBe('allowed');
      await seed('users', PLAYER, { coins: 500, twRaidAt: agoSeconds(10) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_TW_LOOT), twRaidAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('KEEPS RAID LOOT SMALL — it is the one forgeable number in that game', async () => {
      // The battle runs on the raider's phone and nothing witnesses it, so this
      // ceiling is exactly what a forger can mint. It is deliberately a small
      // fraction of what the turtle already allows on a comparable clock.
      await seed('users', PLAYER, { coins: 500, twRaidAt: agoSeconds(99999) });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_TW_LOOT + 1), twRaidAt: serverTimestamp(),
      })).toBe('denied');
      expect(MAX_TW_LOOT).toBeLessThan(MAX_QUEST / 5);
    });

    it('PAYS FOR A GENERATED BASE, and stops at the day\'s cap', async () => {
      // THE ONLY CLAUSE IN THIS GAME THAT MINTS A COIN. Every other raid moves
      // them between two people; a generated base has nobody on the other end,
      // so what it pays is new money. The per-raid ceiling bounds one raid and
      // the running total bounds the day, and without the second a one-minute
      // cooldown at this ceiling is over two hundred thousand a day.
      expect(AI_COOLDOWN, 'the generated-raid clause has no cooldown').toBeGreaterThan(0);
      await seed('users', PLAYER, {
        coins: 500, twAiAt: agoSeconds(AI_COOLDOWN + 10), twAiDate: '2026-08-20', twAiToday: 0,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(MAX_AI_LOOT), twAiAt: serverTimestamp(),
        twAiDate: '2026-08-20', twAiToday: MAX_AI_LOOT,
      })).toBe('allowed');

      // One coin past the day's total, on a day already nearly spent.
      await seed('users', PLAYER, {
        coins: 500, twAiAt: agoSeconds(AI_COOLDOWN + 10),
        twAiDate: '2026-08-20', twAiToday: AI_DAILY_CAP - 10,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(11), twAiAt: serverTimestamp(),
        twAiDate: '2026-08-20', twAiToday: AI_DAILY_CAP + 1,
      }), 'a player banked past the daily cap').toBe('denied');
    });

    it('CANNOT BANK A GENERATED RAID WITHOUT ADDING IT TO THE DAY', async () => {
      // The gap that would make the cap decorative: take the coins, leave the
      // running total where it was, and every raid is the first of the day.
      await seed('users', PLAYER, {
        coins: 500, twAiAt: agoSeconds(9999), twAiDate: '2026-08-20', twAiToday: 5000,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(1000), twAiAt: serverTimestamp(),
        twAiDate: '2026-08-20', twAiToday: 5000,
      }), 'the total did not have to move').toBe('denied');
    });

    it('STARTS THE DAY OVER ON A NEW DATE, and not otherwise', async () => {
      // THIRTY HOURS, not the 9,999 SECONDS this used to use. The day is read
      // off the stamp of the last claim now rather than off a date string the
      // writer supplied, so "a new day" has to actually be one — 2.8 hours ago
      // is the same day and the cap correctly still binds. See
      // sameDayAsLastClaim, and the attack that made this necessary.
      await seed('users', PLAYER, {
        coins: 500, twAiAt: agoSeconds(60 * 60 * 30), twAiDate: '2026-08-19', twAiToday: AI_DAILY_CAP,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(100), twAiAt: serverTimestamp(),
        twAiDate: '2026-08-20', twAiToday: 100,
      }), 'a new day did not reset the cap').toBe('allowed');
    });

    it('KEEPS A GENERATED RAID WORTH LESS THAN A REAL ONE', async () => {
      // Raiding people has to stay the better game, or the social half of
      // Turtle Warfare dies and the faucet is what is left.
      expect(MAX_AI_LOOT).toBeLessThan(MAX_TW_LOOT);
    });

    it('lets an upgrade take coins, and never give them', async () => {
      await seed('users', PLAYER, { coins: 5000000 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(-1500), tgUpgradeAt: serverTimestamp(),
      })).toBe('allowed');
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(1500), tgUpgradeAt: serverTimestamp(),
      })).toBe('denied');
    });
  });
});

describe('the audit baseline', () => {
  // Everything the balance audit measures is relative to these two fields. A
  // player who could write their own would be able to declare any balance
  // correct — the one way to defeat the check without touching a coin.
  it('cannot be set by the player it is about', async () => {
    await seed('users', PLAYER, { coins: 999999 });
    expect(await attempt(as(PLAYER), 'users', PLAYER,
      { auditBase: 999999, auditAt: serverTimestamp() })).toBe('denied');
  });

  it('cannot be quietly moved alongside an otherwise-legal write', async () => {
    // The subtler version: ride it in on a real payout, where the rest of the
    // write is perfectly valid.
    await seed('users', PLAYER, { coins: 5000 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(45), dgLastHoleAwardAt: serverTimestamp(), dgEarnedToday: 45, auditBase: 999999,
    })).toBe('denied');
  });

  it('is set by an admin', async () => {
    await seed('users', PLAYER, { coins: 5000 });
    expect(await attempt(as('admin', ADMIN_EMAIL), 'users', PLAYER,
      { auditBase: 5000, auditAt: serverTimestamp() })).toBe('allowed');
  });

  it('lets an admin correct a balance and rebaseline in one write', async () => {
    // What the Fix button does. Admin writes bypass the validators by design;
    // what stops that being invisible is the Ledger Correction line it logs.
    await seed('users', PLAYER, { coins: 999999 });
    expect(await attempt(as('admin', ADMIN_EMAIL), 'users', PLAYER,
      { coins: 1450, auditBase: 1450, auditAt: serverTimestamp() })).toBe('allowed');
  });
});

// ── THE COIN LOG ────────────────────────────────────────────────────────────

/**
 * ── CLIENT ERROR REPORTS ────────────────────────────────────────────────────
 *
 * A collection any signed-in player can append to, which is the whole reason
 * these tests exist. Nothing in a report is trusted — it is a client's account
 * of its own crash — so what the rules have to hold is that it cannot be big,
 * cannot be attributed to somebody else, and cannot be read by the other
 * players, whose uids are in it.
 */
describe('client error reports', () => {
  const ERR = 'err1';
  const report = (over = {}) => ({
    uid: PLAYER, message: 'x is not a function', stack: 'at foo (index.js:1:1)',
    fingerprint: 'x is not a function::at foo', where: 'render',
    route: '/golf/game/:id', version: '2.61.0.0', at: serverTimestamp(), ...over,
  });

  const write = async (db, id, data) => {
    try { await setDoc(doc(db, 'clientErrors', id), data); return 'allowed'; }
    catch { return 'denied'; }
  };
  const canRead = async (db, id) => {
    try { await getDoc(doc(db, 'clientErrors', id)); return true; } catch { return false; }
  };

  it('LETS THE APP REPORT ITS OWN CRASH', async () => {
    expect(await write(as(PLAYER), ERR, report())).toBe('allowed');
  });

  it('WILL NOT LET ANYONE READ THEM BUT AN ADMIN', async () => {
    // Each line carries the uid of whoever hit the error. Who is crashing, and
    // on which screen, is not something the other players get to browse — and
    // that includes the person who wrote the line.
    await seed('clientErrors', ERR, {
      uid: PLAYER, message: 'x', stack: '', fingerprint: 'x', where: 'render',
      route: '/', version: '1', at: serverTimestamp(),
    });
    expect(await canRead(as(OTHER), ERR)).toBe(false);
    expect(await canRead(as(PLAYER), ERR), 'your own crash is still not yours to read').toBe(false);
    expect(await canRead(as('admin', ADMIN_EMAIL), ERR)).toBe(true);
  });

  it('REFUSES A REPORT SIGNED WITH SOMEBODY ELSE\'S NAME', async () => {
    // Otherwise a report can be made to look like another player is the one
    // whose app keeps falling over.
    expect(await write(as(PLAYER), ERR, report({ uid: OTHER }))).toBe('denied');
  });

  it('REFUSES A REPORT BIG ENOUGH TO BE A PAYLOAD', async () => {
    // A stack is a stack, not a channel for putting a megabyte of somebody's
    // heap into a collection an admin has to read. These mirror MAX_MESSAGE
    // and MAX_STACK in errorLog.js.
    expect(await write(as(PLAYER), ERR, report({ message: 'x'.repeat(301) }))).toBe('denied');
    expect(await write(as(PLAYER), ERR, report({ stack: 'x'.repeat(1201) }))).toBe('denied');
    expect(await write(as(PLAYER), ERR, report({ route: 'x'.repeat(121) }))).toBe('denied');
  });

  it('refuses a backdated report, and any field nobody asked for', async () => {
    // The version field's whole job is saying when a build started failing,
    // which a client-set clock would make meaningless.
    expect(await write(as(PLAYER), ERR, report({ at: new Date(Date.now() - 86400000) })))
      .toBe('denied');
    // And the shape is closed, so a report cannot smuggle in a field that some
    // future screen reads and trusts.
    expect(await write(as(PLAYER), ERR, report({ isAdmin: true }))).toBe('denied');
    expect(await write(as(PLAYER), ERR, report({ coins: 999999 }))).toBe('denied');
  });

  it('is write-once, and only an admin prunes it', async () => {
    await seed('clientErrors', ERR, {
      uid: PLAYER, message: 'x', stack: '', fingerprint: 'x', where: 'render',
      route: '/', version: '1', at: serverTimestamp(),
    });
    // A crash report that can be edited afterwards is a note.
    expect(await attempt(as(PLAYER), 'clientErrors', ERR, { message: 'nothing to see' }))
      .toBe('denied');
    try {
      await deleteDoc(doc(as(PLAYER), 'clientErrors', ERR));
      expect.unreachable('a player deleted their own crash report');
    } catch { /* expected — only an admin prunes */ }
  });

  it('REFUSES A REPORT FROM NOBODY AT ALL', async () => {
    expect(await write(env.unauthenticatedContext().firestore(), ERR, report())).toBe('denied');
  });

  it('STAYS WRITE-ONCE EVEN FOR AN ADMIN, now that faults can be resolved', async () => {
    // Resolution was very nearly a status field on the report, which would have
    // cost this property for nothing — a fault is fifty of these documents with
    // one cause, so the state belongs beside the fault, not on each crash.
    await seed('clientErrors', ERR, {
      uid: PLAYER, message: 'x', stack: '', fingerprint: 'x', where: 'render',
      route: '/', version: '1', at: serverTimestamp(),
    });
    expect(await attempt(as('admin', ADMIN_EMAIL), 'clientErrors', ERR, { status: 'resolved' }))
      .toBe('denied');
  });
});

describe('marking a fault resolved', () => {
  const KEY = 'eabc123';
  const mark = (over = {}) => ({
    resolvedThrough: 1700000000000, resolvedBy: 'admin', version: '2.0.0.0',
    note: '', at: serverTimestamp(), ...over,
  });
  const put = async (db, id, data) => {
    try { await setDoc(doc(db, 'errorTriage', id), data); return 'allowed'; }
    catch { return 'denied'; }
  };

  it('lets an admin mark and unmark', async () => {
    expect(await put(as('admin', ADMIN_EMAIL), KEY, mark())).toBe('allowed');
    expect(await put(as('admin', ADMIN_EMAIL), KEY, mark({ resolvedThrough: 0 }))).toBe('allowed');
  });

  it('LETS NOBODY ELSE NEAR IT', async () => {
    // The one thing this collection must not allow: a player marking a live bug
    // resolved takes it straight off the panel and out of the fixer's queue.
    expect(await put(as(PLAYER), KEY, mark())).toBe('denied');
    expect(await put(env.unauthenticatedContext().firestore(), KEY, mark())).toBe('denied');
  });

  it('is not readable by a player — it is a to-do list about crashes', async () => {
    await seed('errorTriage', KEY, mark());
    try {
      await getDoc(doc(as(PLAYER), 'errorTriage', KEY));
      expect.unreachable('a player read the triage queue');
    } catch { /* expected */ }
  });

  it('refuses a watermark that is not a whole number of milliseconds', async () => {
    expect(await put(as('admin', ADMIN_EMAIL), KEY, mark({ resolvedThrough: 'soon' })))
      .toBe('denied');
    expect(await put(as('admin', ADMIN_EMAIL), KEY, mark({ resolvedThrough: -1 })))
      .toBe('denied');
  });

  it('refuses unknown fields and oversized notes', async () => {
    expect(await put(as('admin', ADMIN_EMAIL), KEY, mark({ coins: 999999 }))).toBe('denied');
    expect(await put(as('admin', ADMIN_EMAIL), KEY, mark({ note: 'x'.repeat(301) })))
      .toBe('denied');
  });
});

describe('the coin log', () => {
  const LINE = 'line1';
  const line = (over = {}) => ({
    uid: PLAYER, name: 'Player', source: 'dailyBonus', amount: 100, stake: 0,
    detail: '', at: serverTimestamp(), ...over,
  });

  const write = async (db, id, data) => {
    try { await setDoc(doc(db, 'coinLog', id), data); return 'allowed'; }
    catch { return 'denied'; }
  };
  const read = async (db, id) => {
    try { await getDoc(doc(db, 'coinLog', id)); return 'allowed'; }
    catch { return 'denied'; }
  };
  const remove = async (db, id) => {
    try { await deleteDoc(doc(db, 'coinLog', id)); return 'allowed'; }
    catch { return 'denied'; }
  };

  it('lets a player log coins arriving', async () => {
    expect(await write(as(PLAYER), LINE, line())).toBe('allowed');
  });

  it('lets a player log coins LEAVING — half the point of the ledger', async () => {
    expect(await write(as(PLAYER), LINE,
      line({ source: 'shop', amount: -25000, stake: 25000 }))).toBe('allowed');
  });

  it("refuses a line signed with somebody else's name", async () => {
    // The one thing that would make the whole collection worthless: coins you
    // can attribute to another player.
    expect(await write(as(PLAYER), LINE, line({ uid: OTHER }))).toBe('denied');
  });

  /**
   * ── AN ADMIN MAY LOG A LINE ABOUT ANYBODY ─────────────────────────────────
   *
   * "The log system isn't showing everything for the coins."
   *
   * Four admin writes log under the TARGET's uid, because the question a line
   * answers is "where did THEIR coins come from": adminGrantCoins,
   * adminResetCoins, correctPlayerCoins and approving a custom-tag request.
   * Every one of them was refused here, silently — logCoins swallows its own
   * failures by design, so that a bookkeeping write can never cost somebody
   * their payout.
   *
   * Which left the hole pointing the wrong way: an admin could already write
   * any balance (`allow update: if isAdminEmail()` on users/{uid}, which is
   * what the Fix button and the grant controls use) and could not write the
   * line that recorded it. The one faucet with no ceiling at all was the only
   * one that left no trace. See the notes doc.
   */
  it('LETS AN ADMIN LOG A LINE ABOUT SOMEBODY ELSE', async () => {
    // Sabotage: drop `|| isAdminEmail()` and this is denied — which is the
    // state every admin grant shipped in.
    expect(await write(as('admin', ADMIN_EMAIL), LINE,
      line({ uid: OTHER, source: 'adminGrant', amount: 500000 }))).toBe('allowed');
  });

  it('and the correction the audit itself writes', async () => {
    // correctPlayerCoins logs under AUDIT_SOURCE so the Fix button's own
    // balance change is visible in the feed. It is the one line that MUST
    // exist for the page's claim about itself to be true.
    expect(await write(as('admin', ADMIN_EMAIL), LINE,
      line({ uid: OTHER, source: 'audit', amount: -400, detail: 'Corrected by an admin' })))
      .toBe('allowed');
  });

  it('WITHOUT LOOSENING THE SHAPE OF ONE', async () => {
    /**
     * The half that keeps the concession narrow. An admin may write a line
     * about anybody; they may not write a line of any shape. Every other
     * clause still applies, and if one of these came back allowed the
     * collection would stop being a record.
     */
    const bad = (over) => write(as('admin', ADMIN_EMAIL), LINE, line({ uid: OTHER, ...over }));
    expect(await bad({ at: new Date(2020, 0, 1) }), 'an admin backdated a line').toBe('denied');
    expect(await bad({ amount: 10000001 }), 'past the amount ceiling').toBe('denied');
    expect(await bad({ stake: -1 }), 'a negative stake').toBe('denied');
    expect(await bad({ note: 'hello' }), 'a field nobody asked for').toBe('denied');
    expect(await bad({ detail: 'x'.repeat(61) }), 'past the detail length').toBe('denied');
    // And still write-once, for the admin too — the whole point of a record.
    await seed('coinLog', 'line2', { ...line(), at: new Date() });
    expect(await attempt(as('admin', ADMIN_EMAIL), 'coinLog', 'line2', { amount: 5 }))
      .toBe('denied');
  });

  it('and an ORDINARY player still cannot, which is the control', async () => {
    // The clause is `own uid OR admin`. A build that had simply deleted the
    // uid check would pass every case above.
    expect(await write(as(PLAYER), LINE, line({ uid: OTHER }))).toBe('denied');
    expect(await write(as(OTHER), LINE, line({ uid: PLAYER }))).toBe('denied');
    // An unverified address is not an admin. `email` is a claim anybody can
    // mint by registering the address; `email_verified` is what Google sets
    // after a round trip to the inbox, and it is the whole gate. Built
    // explicitly rather than through `as`, which defaults it to true.
    const nearly = env.authenticatedContext('nearly', {
      email: ADMIN_EMAIL, email_verified: false,
    }).firestore();
    expect(await write(nearly, LINE, line({ uid: OTHER }))).toBe('denied');
  });

  it('refuses a backdated line', async () => {
    expect(await write(as(PLAYER), LINE, line({ at: new Date(2020, 0, 1) }))).toBe('denied');
  });

  it('refuses numbers too large to be real', async () => {
    expect(await write(as(PLAYER), LINE, line({ amount: 10000001 }))).toBe('denied');
    expect(await write(as(PLAYER), LINE, line({ amount: -10000001 }))).toBe('denied');
    expect(await write(as(PLAYER), LINE, line({ stake: -1 }))).toBe('denied');
  });

  it('refuses a field nobody asked for', async () => {
    expect(await write(as(PLAYER), LINE, line({ note: 'hello' }))).toBe('denied');
  });

  it('IS WRITE-ONCE — a line cannot be tidied up afterwards', async () => {
    // The point of a record. If somebody could turn a 500,000 grant into a
    // 5-coin one after the fact, the tracker would only ever show a clean
    // sheet.
    await seed('coinLog', LINE, { ...line(), at: new Date() });
    expect(await attempt(as(PLAYER), 'coinLog', LINE, { amount: 5 })).toBe('denied');
    expect(await remove(as(PLAYER), LINE)).toBe('denied');
  });

  it('is readable by an admin and by nobody else', async () => {
    await seed('coinLog', LINE, { ...line(), at: new Date() });
    expect(await read(as(PLAYER), LINE)).toBe('denied');
    expect(await read(as(OTHER), LINE)).toBe('denied');
    expect(await read(as('admin', ADMIN_EMAIL), LINE)).toBe('allowed');
  });

  it('lets an admin prune one', async () => {
    await seed('coinLog', LINE, { ...line(), at: new Date() });
    expect(await remove(as('admin', ADMIN_EMAIL), LINE)).toBe('allowed');
  });

  it('leaves the old casino collection readable and prunable, not stranded', async () => {
    // The lines written before this replaced the casino-only log. Dropping
    // their rules would leave real documents nothing could read or delete.
    const readAt = async (db, col, id) => {
      try { await getDoc(doc(db, col, id)); return 'allowed'; } catch { return 'denied'; }
    };
    await seed('casinoBets', 'old1', { uid: PLAYER, game: 'slots', at: new Date() });
    expect(await readAt(as('admin', ADMIN_EMAIL), 'casinoBets', 'old1')).toBe('allowed');
    expect(await readAt(as(PLAYER), 'casinoBets', 'old1')).toBe('denied');
    try {
      await deleteDoc(doc(as('admin', ADMIN_EMAIL), 'casinoBets', 'old1'));
    } catch { expect('an admin could not prune the old collection').toBe('prunable'); }
  });
});

// ── THE PINNED DAY ──────────────────────────────────────────────────────────

/**
 * THE REPORTED BUG: three challenges finished, and only one box collectable.
 *
 * A player completes all three of the day's challenges and taps Claim on each.
 * The first works. The next two are REFUSED — and the message they get talks
 * about their connection, because a rules denial is indistinguishable from a
 * network failure at the call site. It reads as "I did the work and cannot open
 * my boxes", which is exactly how it was reported.
 *
 * Two separate cooldowns are involved and both are reproduced here, because
 * fixing one and leaving the other would leave the same complaint standing.
 */
describe('claiming the day\'s three challenges one after another', () => {
  const seedFresh = () => seed('users', PLAYER, {
    coins: 500, chDate: '2026-08-13', chClaimedIds: [], chClaimed: [],
    freeBoxes: {}, inventory: [], lootOpens: 0,
  });

  it('TAKES THE FIRST CLAIM', async () => {
    await seedFresh();
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      chDate: '2026-08-13', chClaimedIds: ['a'], chClaimed: ['uncommon'],
      chLastClaimAt: serverTimestamp(), 'freeBoxes.loot_uncommon': 1,
    })).toBe('allowed');
  });

  /**
   * ── A CLAIM DOES NOT GET TO SAY WHAT DAY IT IS ───────────────────────────
   *
   * Found by the security sweep. The claim clause read "already claimed
   * today" off before.chDate vs after.chDate, and chDate was in its own
   * write: declare a new string, the claimed list counts for nothing, and a
   * Legendary box is yours every five seconds — 36,000,000 coins an hour
   * once opened. The rollover clause had been hardened against exactly this
   * and the claim clause had not. A claim now leaves the day alone; a new
   * day goes through the rollover, which pins it to the server clock.
   */
  it('[sweep] REFUSES A CLAIM THAT MOVES THE DAY', async () => {
    await seed('users', PLAYER, {
      coins: 500, chDate: '2026-08-13', chClaimedIds: ['a', 'b', 'c'], chClaimed: ['uncommon', 'rare', 'legendary'],
      chLastClaimAt: agoSeconds(60), freeBoxes: { loot_legendary: 1 }, inventory: [], lootOpens: 0,
    });
    for (const chDate of ['forged-day-2', '2026-08-14']) {
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        chDate, chClaimedIds: ['z'], chClaimed: ['uncommon', 'rare', 'legendary'],
        chLastClaimAt: serverTimestamp(), 'freeBoxes.loot_legendary': 2,
      }), `a claim declaring "${chDate}" restarted the day`).toBe('denied');
    }
  });

  /**
   * ── A CLAIM STOCKS ONE SHELF, AND ONLY THE THREE IT CAN EARN ─────────────
   *
   * Also the sweep's: the clause capped Uncommon, Rare and Legendary at five
   * and never mentioned Mythic or Eternal, so a claim could carry
   * `freeBoxes.loot_eternal: 1000000` alongside its one honest box. A free
   * Eternal box pays 1,500,000 with no item and no ledger — 4,500,000 coins
   * in four writes from a zero balance, then 1.8 billion an hour.
   */
  it('[sweep] REFUSES A CLAIM THAT TOUCHES A BOX IT DID NOT EARN', async () => {
    await seedFresh();
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      chDate: '2026-08-13', chClaimedIds: ['a'], chClaimed: ['uncommon'],
      chLastClaimAt: serverTimestamp(), 'freeBoxes.loot_uncommon': 1, 'freeBoxes.loot_eternal': 1000000,
    })).toBe('denied');
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      chDate: '2026-08-13', chClaimedIds: ['a'], chClaimed: ['uncommon'],
      chLastClaimAt: serverTimestamp(), 'freeBoxes.loot_uncommon': 1, 'freeBoxes.loot_mythic': 1,
    })).toBe('denied');
  });

  it('TAKES ALL THREE A FEW SECONDS APART — which it would not before', async () => {
    // The fix. The cooldown was a minute, so the second and third claims of a
    // completed day were refused and the card blamed the connection. It is five
    // seconds now, and the card waits and goes again rather than giving up, so
    // three taps land.
    // Read out of the rule's OWN body. Searching the whole file from the field
    // name found a duration belonging to a different rule entirely and
    // reported 60 after the change had landed.
    const CLAIM_COOLDOWN = Number(
      /duration\.value\((\d+), 's'\)/.exec(ruleBody('isValidChallengeClaim'))[1],
    );
    expect(CLAIM_COOLDOWN, 'a minute apart is the bug this reproduces')
      .toBeLessThanOrEqual(10);

    await seed('users', PLAYER, {
      coins: 500, chDate: '2026-08-13', chClaimedIds: ['a'], chClaimed: ['uncommon'],
      chLastClaimAt: agoSeconds(CLAIM_COOLDOWN + 2), freeBoxes: { loot_uncommon: 1 },
      inventory: [], lootOpens: 0,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      chDate: '2026-08-13', chClaimedIds: ['a', 'b'], chClaimed: ['uncommon', 'rare'],
      chLastClaimAt: serverTimestamp(), 'freeBoxes.loot_rare': 1,
    }), 'the second claim of the day').toBe('allowed');

    await seed('users', PLAYER, {
      coins: 500, chDate: '2026-08-13', chClaimedIds: ['a', 'b'],
      chClaimed: ['uncommon', 'rare'], chLastClaimAt: agoSeconds(CLAIM_COOLDOWN + 2),
      freeBoxes: { loot_uncommon: 1, loot_rare: 1 }, inventory: [], lootOpens: 0,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      chDate: '2026-08-13', chClaimedIds: ['a', 'b', 'c'],
      chClaimed: ['uncommon', 'rare', 'legendary'],
      chLastClaimAt: serverTimestamp(), 'freeBoxes.loot_legendary': 1,
    }), 'the third claim of the day').toBe('allowed');
  });

  it('STILL REFUSES A FOURTH — the daily limit was never the cooldown', async () => {
    // What actually bounds box minting is chClaimedIds, which the midnight
    // rollover is the only thing that clears. Shortening the cooldown must not
    // have loosened that.
    await seed('users', PLAYER, {
      coins: 500, chDate: '2026-08-13', chClaimedIds: ['a', 'b', 'c'],
      chClaimed: ['uncommon', 'rare', 'legendary'], chLastClaimAt: agoSeconds(600),
      freeBoxes: {}, inventory: [], lootOpens: 0,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      chDate: '2026-08-13', chClaimedIds: ['a', 'b', 'c', 'd'],
      chClaimed: ['uncommon', 'rare', 'legendary'],
      chLastClaimAt: serverTimestamp(), 'freeBoxes.loot_legendary': 1,
    })).toBe('denied');
  });

  it('still refuses a claim hammered in the same instant', async () => {
    // The cooldown is shorter, not gone. It is what stops a script running the
    // rollover-and-claim loop flat out.
    await seed('users', PLAYER, {
      coins: 500, chDate: '2026-08-13', chClaimedIds: ['a'], chClaimed: ['uncommon'],
      chLastClaimAt: agoSeconds(0), freeBoxes: { loot_uncommon: 1 },
      inventory: [], lootOpens: 0,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      chDate: '2026-08-13', chClaimedIds: ['a', 'b'], chClaimed: ['uncommon', 'rare'],
      chLastClaimAt: serverTimestamp(), 'freeBoxes.loot_rare': 1,
    })).toBe('denied');
  });

  it('and the SAME claim goes through once the cooldown has passed', async () => {
    // Which is what makes the case above a statement about the cooldown and
    // not about the shape of the write.
    await seed('users', PLAYER, {
      coins: 500, chDate: '2026-08-13', chClaimedIds: ['a'], chClaimed: ['uncommon'],
      chLastClaimAt: agoSeconds(600), freeBoxes: { loot_uncommon: 1 },
      inventory: [], lootOpens: 0,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      chDate: '2026-08-13', chClaimedIds: ['a', 'b'], chClaimed: ['uncommon', 'rare'],
      chLastClaimAt: serverTimestamp(), 'freeBoxes.loot_rare': 1,
    })).toBe('allowed');
  });

  it('REFUSES A SECOND BOX OPEN SECONDS AFTER THE FIRST', async () => {
    // The other half. Even once a claim lands, the box it banked cannot be
    // opened straight after the previous one — so "Open it" does nothing and
    // says the connection is at fault.
    await seed('users', PLAYER, {
      coins: 500, inventory: [], lootOpens: 3, lootLastOpenAt: agoSeconds(1),
      freeBoxes: { loot_rare: 1 },
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(0), lootOpens: increment(1), lootLastOpenAt: serverTimestamp(),
      inventory: ['car_usa'], 'freeBoxes.loot_rare': 0,
    })).toBe('denied');
  });

  it('takes that same open once its cooldown has passed', async () => {
    await seed('users', PLAYER, {
      coins: 500, inventory: [], lootOpens: 3, lootLastOpenAt: agoSeconds(30),
      freeBoxes: { loot_rare: 1 },
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(0), lootOpens: increment(1), lootLastOpenAt: serverTimestamp(),
      inventory: ['car_usa'], 'freeBoxes.loot_rare': 0,
    })).toBe('allowed');
  });
});

describe('the pinned challenge day', () => {
  const DAY = '2026-08-12';
  const pin = () => ({
    uncommon: 'uncommon_golfHoles_3', rare: 'rare_whRounds_10',
    legendary: 'legendary_golfBirdies_12', pinnedAt: serverTimestamp(),
  });

  const create = async (db, id, data) => {
    try { await setDoc(doc(db, 'challengeDays', id), data); return 'allowed'; }
    catch { return 'denied'; }
  };

  it('lets the first player of the day pin it', async () => {
    expect(await create(as(PLAYER), DAY, pin())).toBe('allowed');
  });

  it('will not let a player rewrite a day already pinned', async () => {
    // The whole promise: once the day is fixed, nothing moves it.
    await seed('challengeDays', DAY, {
      uncommon: 'a', rare: 'b', legendary: 'c', pinnedAt: new Date(),
    });
    expect(await attempt(as(PLAYER), 'challengeDays', DAY, { uncommon: 'easier' }))
      .toBe('denied');
  });

  it('lets an admin rewrite one, which is what a reset is', async () => {
    await seed('challengeDays', DAY, {
      uncommon: 'a', rare: 'b', legendary: 'c', pinnedAt: new Date(),
    });
    expect(await attempt(as('adminUid', ADMIN_EMAIL), 'challengeDays', DAY, { uncommon: 'x' }))
      .toBe('allowed');
  });

  it('refuses a pin with extra fields smuggled in', async () => {
    expect(await create(as(PLAYER), DAY, { ...pin(), coins: 99999 })).toBe('denied');
  });

  it('refuses a backdated pin', async () => {
    expect(await create(as(PLAYER), DAY, { ...pin(), pinnedAt: new Date(0) })).toBe('denied');
  });
});

// ── THE DAILY BONUS ─────────────────────────────────────────────────────────

describe('the daily login bonus', () => {
  // Reported as "couldn't claim their daily coins". The amounts live in two
  // places — a doubling formula in coins.js and a literal ladder in the rules
  // — and if they ever disagree the write is refused with no explanation.
  const bonusFor = (streak) => Math.min(100 * 2 ** (streak - 1), 25000);
  const claim = (streak, date = rulesCentralDay()) => ({
    coins: increment(bonusFor(streak)),
    lastBonusDate: date,
    lastDailyBonusAt: serverTimestamp(),
    bonusStreak: streak,
  });

  it('pays a first-ever claim', async () => {
    await seed('users', PLAYER, { coins: 100 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, claim(1))).toBe('allowed');
  });

  it('pays every rung of the streak the client can ask for', async () => {
    // The exact failure this is looking for: a streak whose amount the client
    // computes one way and the rule reads another. Walked rather than spot-
    // checked, because the two only diverge at the ends.
    for (let streak = 1; streak <= 12; streak++) {
      await seed('users', PLAYER, {
        coins: 5000, lastBonusDate: rulesCentralDay(-1), bonusStreak: streak - 1,
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, claim(streak)),
        `streak ${streak} (${bonusFor(streak)} coins) was refused`).toBe('allowed');
    }
  });

  it('pays a returning player starting over at 1', async () => {
    await seed('users', PLAYER, {
      coins: 5000, lastBonusDate: '2020-01-01', bonusStreak: 40,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, claim(1))).toBe('allowed');
  });

  it('refuses a second claim on the same day', async () => {
    await seed('users', PLAYER, {
      coins: 5000, lastBonusDate: rulesCentralDay(), bonusStreak: 3,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, claim(4))).toBe('denied');
  });

  /**
   * ── THE DATE IS NOT THE CLOCK ────────────────────────────────────────────
   *
   * Found by the security sweep: the rule required only that lastBonusDate
   * CHANGE, and the client chooses the string. Seeded at streak 9 — the
   * 25,000 rung — six claims with six different strings were all allowed in
   * under a second: 25,000 per write, not per day, from the app's own console
   * with a valid App Check token. The day now has to be the server's own
   * Central day (or the hour-early version of it, see centralDayStr), and
   * later than the last one.
   */
  it('[sweep] REFUSES A CLAIM WHOSE DATE IS NOT TODAY, however it differs', async () => {
    for (const date of ['x1', '2020-05-05', rulesCentralDay(1), rulesCentralDay(-2)]) {
      await seed('users', PLAYER, { coins: 5000, lastBonusDate: rulesCentralDay(), bonusStreak: 9 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, claim(10, date)),
        `a claim dated "${date}" was paid`).toBe('denied');
    }
  });

  it('[sweep] refuses a sweep of past dates from an empty history', async () => {
    await seed('users', PLAYER, { coins: 5000 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, claim(1, '2024-01-01'))).toBe('denied');
    await seed('users', PLAYER, { coins: 5000, lastBonusDate: '2024-01-01', bonusStreak: 1 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, claim(2, '2024-01-02'))).toBe('denied');
  });

  it('[sweep] refuses today twice even with the streak reset to 1', async () => {
    await seed('users', PLAYER, { coins: 5000, lastBonusDate: rulesCentralDay(), bonusStreak: 3 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, claim(1))).toBe('denied');
  });

  it('[sweep] still pays the winter hour, where the rules day runs an hour early', async () => {
    // Chicago is UTC-6 in winter and the rule uses a fixed -5h, so between
    // 11pm and midnight in winter the client's true date is one behind the
    // rule's. That claim has to go through.
    const winterClient = new Date(Date.now() - 6 * 3600 * 1000).toISOString().slice(0, 10);
    await seed('users', PLAYER, { coins: 5000, lastBonusDate: '2020-01-01', bonusStreak: 4 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, claim(1, winterClient))).toBe('allowed');
  });

  it('[sweep] pays a player whose date was reset to null by an admin', async () => {
    await seed('users', PLAYER, { coins: 5000, lastBonusDate: null, bonusStreak: 0 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, claim(1))).toBe('allowed');
  });

  it('refuses a claim for more than the streak is worth', async () => {
    await seed('users', PLAYER, { coins: 100 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      ...claim(1), coins: increment(25000),
    })).toBe('denied');
  });

  it('refuses a streak that jumps', async () => {
    await seed('users', PLAYER, {
      coins: 5000, lastBonusDate: rulesCentralDay(-1), bonusStreak: 1,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER, claim(9))).toBe('denied');
  });

  /**
   * A PROFILE THAT HAS NEVER HAD A `coins` FIELD.
   *
   * Reported by a brand-new account, signed up with Google, told to "check
   * your connection" on a connection that was fine.
   *
   * syncDisplayName is usually the first thing ever written to a new player's
   * document, and it wrote a display name and nothing else. `increment` treats
   * a missing field as ZERO; this rule reads `before.get('coins', 100)` and
   * demands the balance land on exactly that plus the payout. They disagree by
   * exactly a hundred, so the claim was refused.
   *
   * EVERY OTHER TEST IN THIS BLOCK SEEDS `coins`, which is precisely why none
   * of them saw it.
   */
  describe('the profile photo, which the client may not set', () => {
    /**
     * ── WHY THIS FIELD IS LOCKED ──────────────────────────────────────────
     *
     * A profile photo renders beside its owner's name in DMs, room chat,
     * lobbies, standings and every leaderboard — in front of the children who
     * play this. The browser used to write users/{uid}.photoURL directly, so
     * any check added to the app would have been advice: a person with
     * developer tools open skips it in seconds.
     *
     * It is in protectedUserFields() now. The setProfilePhoto Cloud Function
     * runs Vision SafeSearch and writes it with the Admin SDK, which bypasses
     * rules — making that function the only route to the field, and therefore
     * the only place the decision has to be enforced. Same shape as the coin
     * rules: bound it where the write happens.
     */
    it('REFUSES A CLIENT SETTING ITS OWN PHOTO', async () => {
      await seed('users', PLAYER, { displayName: 'Jack', coins: 100 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        photoURL: 'data:image/jpeg;base64,AAAA',
      }), 'the browser can still write its own photo, so moderation is optional')
        .toBe('denied');
    });

    it('refuses it alongside a change that WOULD be allowed on its own', async () => {
      // The smuggling case: a legal displayName edit carrying a photo with it.
      // hasAny over the protected list is what catches this, and a rule that
      // only inspected the field in isolation would not.
      await seed('users', PLAYER, { displayName: 'Jack', coins: 100 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        displayName: 'Jack Two',
        photoURL: 'data:image/jpeg;base64,AAAA',
      }), 'a photo rode in on a name change').toBe('denied');
    });

    it('AND SOMEBODY ELSE CANNOT SET YOURS EITHER', async () => {
      await seed('users', PLAYER, { displayName: 'Jack', coins: 100 });
      expect(await attempt(as(OTHER), 'users', PLAYER, {
        photoURL: 'data:image/jpeg;base64,AAAA',
      })).toBe('denied');
    });

    it('but a NAME change on its own still works — the lock is not too wide', async () => {
      // The control. Locking the whole document would pass every test above
      // and break the profile screen.
      await seed('users', PLAYER, { displayName: 'Jack', coins: 100 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, { displayName: 'Jack Two' }),
        'renaming yourself broke when the photo was locked').toBe('allowed');
    });

    it('AND A SIGNUP DATE RIDES THE SAME CLAUSE, with no rule of its own', async () => {
      /**
       * `joinedAt` was added for the admin signup list and is deliberately NOT
       * on protectedUserFields(), so it rides the plain profile-edit clause
       * and costs the rule budget nothing — `users/{uid}` sits at Firestore's
       * 1000-expression limit and a clause added there can break an unrelated
       * one. This is the case that proves no rule change was needed, which is
       * a claim worth a test rather than a reading.
       *
       * What it buys is a wrong row in a list only the owner reads: a client
       * can set its own. Nothing pays on it and nothing is gated on it. The
       * case below is the half that must stay true.
       */
      await seed('users', PLAYER, { displayName: 'Jack', coins: 100 });
      expect(await attempt(as(PLAYER), 'users', PLAYER,
        { joinedAt: new Date('2026-06-01T12:00:00Z') }),
      'an account could not record the day it was made').toBe('allowed');
    });

    it('and it buys nothing: coins still cannot ride along with it', async () => {
      // The reason a free-form field is safe here at all. If a profile edit
      // could carry a balance, every one of them would be a faucet.
      await seed('users', PLAYER, { displayName: 'Jack', coins: 100 });
      expect(await attempt(as(PLAYER), 'users', PLAYER,
        { joinedAt: new Date('2026-06-01T12:00:00Z'), coins: 999999 }),
      'a signup date smuggled a balance through').toBe('denied');
    });

    /**
     * ── AND AN ADMIN MUST STILL BE ABLE TO TAKE ONE DOWN ────────────────────
     *
     * Vision is a classifier and the thresholds are a judgement: "racy" is held
     * at LIKELY on purpose, because at POSSIBLE it refuses ordinary beach and
     * swimming photographs and this is a family app full of those. So a picture
     * that is unpleasant without being explicit gets through BY DESIGN, and
     * something has to be able to remove it afterwards.
     *
     * That is the admin photo panel, and it writes the field DIRECTLY rather
     * than through setProfilePhoto — a takedown needs no checking, there is
     * nothing left to look at, and routing it through a Cloud Function would
     * make the one action you want to work in a hurry the one that fails when
     * the function is cold or wedged on the very Vision quota that caused the
     * problem.
     *
     * It works because `allow write: if isAdminEmail()` sits FIRST in
     * users/{uid} and is OR'd ahead of every validator. That ordering is load
     * bearing for this and easy to lose in a reshuffle, which is why it is
     * pinned here rather than assumed.
     */
    it('AN ADMIN CAN CLEAR SOMEBODY ELSE\'S PHOTO', async () => {
      await seed('users', PLAYER, {
        displayName: 'Jack', coins: 100, photoURL: 'data:image/jpeg;base64,AAAA',
      });
      expect(await attempt(as('admin', ADMIN_EMAIL), 'users', PLAYER, { photoURL: null }),
        'an admin cannot take a photo down, so nothing can').toBe('allowed');
    });

    it('and an admin can also SET one — the panel is trusted, the player is not', async () => {
      // Not a hole, and worth stating rather than leaving to be discovered:
      // admins are already the only source of coins in this app. The line is
      // between a player and an admin, not between a takedown and a write.
      await seed('users', PLAYER, { displayName: 'Jack', coins: 100 });
      expect(await attempt(as('admin', ADMIN_EMAIL), 'users', PLAYER,
        { photoURL: 'data:image/jpeg;base64,BBBB' })).toBe('allowed');
    });

    /**
     * ── AND A PLAYER CANNOT EVEN CLEAR THEIR OWN, WHICH LOOKS WRONG ─────────
     *
     * Removing your own picture is obviously harmless — there is nothing left
     * to look at — so the instinct is that the lock should allow it. It does
     * not, and that is the right answer for a reason about the NEXT change
     * rather than this one: protectedUserFields() works on the field being
     * present in the write, not on its value, and carving out "but null is
     * fine" turns one rule anybody can check into two that have to agree.
     *
     * What this pins is a constraint on the CLIENT: the remove-photo path has
     * to call setProfilePhoto with { clear: true }, and anybody who later
     * "simplifies" it into a direct setDoc will find the button silently
     * failing in production and nowhere else. This test is where they find out
     * instead.
     *
     * A first version of this test asserted that another PLAYER could not
     * clear your photo. It passed with the photo lock removed entirely — the
     * owner-only rule was doing all the work, and the test three lines above
     * already covers that. Deleted rather than left looking like proof.
     */
    it('A PLAYER CANNOT CLEAR THEIR OWN PHOTO EITHER — it must go through the function',
      async () => {
        await seed('users', PLAYER, {
          displayName: 'Jack', coins: 100, photoURL: 'data:image/jpeg;base64,AAAA',
        });
        expect(await attempt(as(PLAYER), 'users', PLAYER, { photoURL: null }),
          'the client can write photoURL directly as long as the value is null')
          .toBe('denied');
      });
  });

  describe('on a profile created without a balance', () => {
    it('REFUSES AN INCREMENT, which is the bug as it was', async () => {
      await seed('users', PLAYER, { displayName: 'New Player' });
      expect(await attempt(as(PLAYER), 'users', PLAYER, claim(1)),
        'increment on a missing field is no longer refused — the fix below is moot')
        .toBe('denied');
    });

    it('ALLOWS THE ABSOLUTE BALANCE the client now writes', async () => {
      // What claimDailyBonus sends after the fix: the balance it read, or 100
      // when there was none, plus the payout — the same arithmetic, defaulting
      // the same way, as the rule itself.
      await seed('users', PLAYER, { displayName: 'New Player' });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: 100 + bonusFor(1),
        lastBonusDate: rulesCentralDay(),
        lastDailyBonusAt: serverTimestamp(),
        bonusStreak: 1,
      })).toBe('allowed');
    });

    it('still refuses an absolute balance that is simply wrong', async () => {
      await seed('users', PLAYER, { displayName: 'New Player' });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: 999999,
        lastBonusDate: rulesCentralDay(),
        lastDailyBonusAt: serverTimestamp(),
        bonusStreak: 1,
      })).toBe('denied');
    });
  });
});

// ── COINS OUT OF NOWHERE ────────────────────────────────────────────────────

describe('nobody but an admin can simply grant themselves coins', () => {
  it('refuses a bare balance change with nothing to justify it', async () => {
    await seed('users', PLAYER, { coins: 500 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, { coins: 999999999 })).toBe('denied');
  });

  it('refuses one dressed up with a timestamp the player chose', async () => {
    await seed('users', PLAYER, { coins: 500 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(1000000), slotsLastSpinAt: new Date(Date.now() + 60000),
      gambDay: gambDay(), gambNet: 1000000,
    })).toBe('denied');
  });

  it('refuses writing to somebody else\'s balance', async () => {
    await seed('users', OTHER, { coins: 500 });
    expect(await attempt(as(PLAYER), 'users', OTHER, { coins: increment(1000000) })).toBe('denied');
  });

  it('lets an admin grant coins, which is the one path that may', async () => {
    await seed('users', OTHER, { coins: 500 });
    expect(await attempt(as('adminUid', ADMIN_EMAIL), 'users', OTHER, { coins: 50000 })).toBe('allowed');
  });
});

// ── THE EVALUATION BUDGET ───────────────────────────────────────────────────

describe('the 1000-expression budget', () => {
  // Not visible anywhere in the text of a rule: it depends on how many
  // clauses a write is measured against before reaching its own. Crossing it
  // once already made every write to every user doc fail — see the note above
  // isValidTagResell — and the dispatcher has only grown since.
  const cases = {
    'equip an owned item': [{ inventory: ['frame_copper'], coins: 500, equipped: {} },
      { equipped: { profileFrame: 'frame_copper' } }],
    'buy from the shop': [{ inventory: [], coins: 50000 },
      { coins: increment(-10000), inventory: arrayUnion('frame_copper') }],
    'a friend-list edit': [{ coins: 500, friendUids: [] },
      { friendUids: arrayUnion('someone') }],
    'a casino settlement': [{ coins: 5000 },
      { coins: increment(400), slotsLastSpinAt: serverTimestamp(), gambDay: gambDay(), gambNet: 400 }],
    'a Word Hunt payout': [{ coins: 500 },
      { coins: increment(120), whFunLastAwardAt: serverTimestamp(), whFunDate: '2026-08-11', whFunEarnedToday: 120 }],
    'battle spoils': [{ coins: 500, ttBattleAt: new Date(Date.now() - 9000000) },
      { coins: increment(4000), ttBattleAt: serverTimestamp() }],
    'a hunt claim': [{ coins: 500, tgAt: new Date(Date.now() - 900000) },
      { coins: increment(4000), tgAt: serverTimestamp(),
        tgDate: '2026-08-13', tgEarnedToday: 4000 }],
    'a golf for-fun payout': [{ coins: 500 },
      { coins: increment(45), dgLastHoleAwardAt: serverTimestamp(),
        dgFunDate: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }),
        dgFunEarnedToday: 45 }],
  };

  // Asserted as "allowed", not as "didn't run out of budget" — see the note
  // on attempt(). Running out mid-evaluation is indistinguishable from a
  // refusal from the outside, so the way to catch it is to take writes that
  // MUST succeed and check that they do.
  for (const [name, [before, write]] of Object.entries(cases)) {
    it(`has budget left for ${name}`, async () => {
      await seed('users', PLAYER, before);
      expect(await attempt(as(PLAYER), 'users', PLAYER, write)).toBe('allowed');
    });
  }

  it('has budget left for a marketplace purchase, the deepest write there is', async () => {
    // Two cross-document reads, on the last branch of the dispatcher — if
    // anything is going to run out, it is this.
    await seed('listings', `${OTHER}__frame_copper`, {
      sellerUid: OTHER, sellerName: 'Them', itemId: 'frame_copper', kind: 'coins',
      price: 25000, wantItemId: '', status: 'open', createdAt: new Date(),
    });
    await seed('users', OTHER, { coins: 0, inventory: [] });
    await seed('users', PLAYER, { coins: 100000, inventory: [], mktAt: agoSeconds(60) });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(-25000), inventory: arrayUnion('frame_copper'),
      mktRef: `${OTHER}__frame_copper`, mktAt: serverTimestamp(),
    })).toBe('allowed');
  });
});

/**
 * ── DAILY CAPS THAT THE WRITER USED TO SET THE DAY FOR ──────────────────────
 *
 * Found by attacking the rules against this emulator, and both were real.
 *
 * The tiger's claim and the Warfare AI raid each cap what a player may earn in
 * a day. Both decided "is this the same day as last time" by comparing the
 * `before` and `after` copies of a day STRING — and the writer controls both
 * sides of that comparison. So every claim could ship a fresh day string, the
 * running total reset to zero, and the cap never bound anything:
 *
 *   · the tiger's 75,000 a day became 50 coins a second, ~4.3M a day;
 *   · the AI raid's 12,000 a day became 3,750 a minute, ~5.4M a day.
 *
 * The rules' own comments claimed the opposite — "the daily cap turns that
 * into a known, small number" — which is the worst kind of wrong, because it
 * is the sentence somebody reads instead of checking.
 *
 * The day now comes off the STAMP OF THE LAST CLAIM, which the same clause
 * already forces to equal `request.time`. See sameDayAsLastClaim.
 */
describe('a daily cap the player cannot reset', () => {
  it('REFUSES A TIGER CLAIM ONCE THE DAY IS SPENT, however the day is labelled', async () => {
    // The cap is already spent, and the previous claim was a moment ago —
    // which is what makes it TODAY as far as the rule is concerned now.
    await seed('users', PLAYER, {
      coins: 100, tgAt: agoSeconds(30), tgDate: '2026-08-24', tgEarnedToday: 75000,
    });
    // The attack: a brand new day string alongside the claim.
    const forged = await attempt(as(PLAYER), 'users', PLAYER, {
      coins: 100 + 1500, tgDate: '2026-08-24 forged',
      tgEarnedToday: 1500, tgAt: serverTimestamp(),
    });
    expect(forged, 'a fresh day string reset the tiger cap').toBe('denied');
    // And relabelling it as an ordinary date does not help either.
    const asDate = await attempt(as(PLAYER), 'users', PLAYER, {
      coins: 100 + 1500, tgDate: '2099-01-01',
      tgEarnedToday: 1500, tgAt: serverTimestamp(),
    });
    expect(asDate, 'a future day string reset the tiger cap').toBe('denied');
  });

  it('REFUSES AN AI RAID ONCE ITS DAY IS SPENT, the same way', async () => {
    await seed('users', PLAYER, {
      coins: 100, twAiAt: agoSeconds(120), twAiDate: '2026-08-24', twAiToday: 12000,
    });
    const forged = await attempt(as(PLAYER), 'users', PLAYER, {
      coins: 100 + 3750, twAiDate: '2026-08-24 forged',
      twAiToday: 3750, twAiAt: serverTimestamp(),
    });
    expect(forged, 'a fresh day string reset the AI raid cap').toBe('denied');
  });

  it('STILL LETS AN HONEST CLAIM THROUGH when the day really has rolled over', async () => {
    // The half that matters as much: a player whose last claim was YESTERDAY
    // must start again at zero. Refusing this would quietly cap the tiger at
    // 75,000 for life.
    await seed('users', PLAYER, {
      coins: 100, tgAt: agoSeconds(60 * 60 * 30), tgDate: '2026-08-23', tgEarnedToday: 75000,
    });
    const fresh = await attempt(as(PLAYER), 'users', PLAYER, {
      coins: 100 + 1500, tgDate: '2026-08-24',
      tgEarnedToday: 1500, tgAt: serverTimestamp(),
    });
    expect(fresh, "yesterday's total was carried into today").toBe('allowed');
  });

  it('still pays an ordinary claim inside the day', async () => {
    await seed('users', PLAYER, {
      coins: 100, tgAt: agoSeconds(60), tgDate: '2026-08-24', tgEarnedToday: 1000,
    });
    const ok = await attempt(as(PLAYER), 'users', PLAYER, {
      coins: 100 + 2000, tgDate: '2026-08-24',
      tgEarnedToday: 3000, tgAt: serverTimestamp(),
    });
    expect(ok, 'an honest tiger claim was refused').toBe('allowed');
  });
});

// ── PLACEMENT WATERMARKS ────────────────────────────────────────────────────

/**
 * THE BIGGEST MONEY IN THE GAME, AND IT HAD NO EMULATOR COVERAGE AT ALL.
 *
 * A placement prize is payable exactly once because the write that pays it
 * moves a watermark forward on the player's own document, and the rule refuses
 * a watermark that does not strictly advance. Daily Golf, Weekly Golf, the
 * Daily Racer and Word Hunt all rest on that line, and so does the golf
 * tournament at 260,000 a write.
 *
 * The line was `after > before` on a string, and nothing anywhere said what
 * kind of string. "2026-08-23a" is greater than "2026-08-23". So is
 * "2026-08-23aa", and so on for as long as anybody cares to keep typing — the
 * SAME day's prize, paid again on every write, without limit, and not one of
 * them looking odd from the outside.
 *
 * Two things hold it now, and they do different jobs. The mark must be a real
 * YYYY-MM-DD no later than the server's today, which makes the values it can
 * take the calendar and nothing else — that bounds the SHAPE and turns
 * "unlimited" into "finite". And a daily ledger caps what placements may pay
 * in a day however many writes arrive — that bounds the RATE, because a
 * watermark can still be walked forward one real day at a time.
 */
describe('placement watermarks', () => {
  const utcDay = (offset = 0) =>
    new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const TODAY = utcDay(0);
  const EARLIER = utcDay(-7);
  const gambDay = () => {
    const n = new Date();
    return n.getUTCFullYear() * 10000 + (n.getUTCMonth() + 1) * 100 + n.getUTCDate();
  };

  /** One Daily Golf win: the counter, the exact payout, the mark, the ledger. */
  const win = (through, over = {}) => ({
    golfWins: increment(1),
    coins: increment(5000),
    golfPlacementsThrough: through,
    plDay: gambDay(), plNet: 5000, ...over,
  });

  beforeEach(async () => {
    await seed('users', PLAYER, { coins: 500, golfWins: 0, golfPlacementsThrough: EARLIER });
  });

  it('pays a win and advances the mark', async () => {
    expect(await attempt(as(PLAYER), 'users', PLAYER, win(utcDay(-1)))).toBe('allowed');
  });

  it('REFUSES A MARK THAT IS NOT A DATE — the replay, in one write', async () => {
    // Append a character to the mark you already hold and the same day pays
    // again. Then append another. This was the whole exploit.
    expect(await attempt(as(PLAYER), 'users', PLAYER, win(`${EARLIER}a`))).toBe('denied');
  });

  it('refuses a mark that is nearly a date', async () => {
    // Checked against a few shapes rather than one, because a regex that
    // accepted any of these would still let the walk run.
    for (const mark of [`${EARLIER}T00:00:00`, '2026-8-24', '99999-01-01',
      `${EARLIER} `, 'zzzz']) {
      await seed('users', PLAYER, { coins: 500, golfWins: 0, golfPlacementsThrough: EARLIER });
      expect(await attempt(as(PLAYER), 'users', PLAYER, win(mark)), mark).toBe('denied');
    }
  });

  it('REFUSES A MARK IN THE FUTURE', async () => {
    // A real-looking date the calendar has not reached would settle days that
    // have not happened, and leave the mark somewhere no honest write could
    // advance past — so it also freezes the player's own future prizes.
    expect(await attempt(as(PLAYER), 'users', PLAYER, win(utcDay(3)))).toBe('denied');
  });

  it('still accepts TODAY, which is a day too generous on purpose', async () => {
    // The client stamps a CHICAGO date and this rule has UTC, which is never
    // behind it — so a legitimate mark can never actually exceed today-UTC.
    // The settle lives inside a catch that returns null, so being one day too
    // strict would mean players quietly not being paid with nothing on any
    // screen. One extra day is still one date.
    expect(await attempt(as(PLAYER), 'users', PLAYER, win(TODAY))).toBe('allowed');
  });

  it('REFUSES A MARK THAT GOES BACKWARDS', async () => {
    expect(await attempt(as(PLAYER), 'users', PLAYER, win(utcDay(-30)))).toBe('denied');
  });

  it('REFUSES A PAYOUT PAST THE DAY’S PLACEMENT CEILING', async () => {
    // What stops the walk. The shape check makes it finite; this makes it
    // small enough to notice and undo.
    await seed('users', PLAYER, {
      coins: 500, golfWins: 0, golfPlacementsThrough: EARLIER,
      plDay: gambDay(), plNet: 999000,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER,
      win(utcDay(-1), { plNet: 1004000 }))).toBe('denied');
  });

  it('still pays a win that fits inside the ceiling', async () => {
    // The other side of the boundary, so the test above is pinning the ceiling
    // rather than "big writes are refused".
    await seed('users', PLAYER, {
      coins: 500, golfWins: 0, golfPlacementsThrough: EARLIER,
      plDay: gambDay(), plNet: 900000,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER,
      win(utcDay(-1), { plNet: 905000 }))).toBe('allowed');
  });

  it('REFUSES A PAYOUT THAT LEAVES THE LEDGER ALONE', async () => {
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      golfWins: increment(1), coins: increment(5000),
      golfPlacementsThrough: utcDay(-1),
    })).toBe('denied');
  });

  it('REFUSES A LEDGER STAMPED WITH A DAY THAT IS NOT TODAY', async () => {
    await seed('users', PLAYER, {
      coins: 500, golfWins: 0, golfPlacementsThrough: EARLIER,
      plDay: gambDay(), plNet: 1000000,
    });
    expect(await attempt(as(PLAYER), 'users', PLAYER,
      win(utcDay(-1), { plDay: gambDay() + 1 }))).toBe('denied');
  });

  it('refuses a payout that does not match the placements claimed', async () => {
    // The arithmetic, which the mark and the ledger do not replace.
    expect(await attempt(as(PLAYER), 'users', PLAYER,
      win(utcDay(-1), { coins: increment(5001), plNet: 5001 }))).toBe('denied');
  });

  it('APPLIES THE SAME MARK RULE TO WEEKLY GOLF, THE RACER AND WORD HUNT', async () => {
    // One shared helper serves all four, so a fix that only reached Daily Golf
    // would be a fix in name. Each is exercised with the string that used to
    // work, and each has its own payout table.
    const cases = [
      ['weeklyGolfWins', 'weeklyGolfPlacementsThrough', 20000],
      ['racerWins', 'racerPlacementsThrough', 5000],
      ['wordHuntWins', 'wordHuntPlacementsThrough', 5000],
    ];
    for (const [winField, throughField, payout] of cases) {
      const base = { coins: 500, [winField]: 0, [throughField]: EARLIER };
      const write = (mark) => ({
        [winField]: increment(1), coins: increment(payout),
        [throughField]: mark, plDay: gambDay(), plNet: payout,
      });
      await seed('users', PLAYER, base);
      expect(await attempt(as(PLAYER), 'users', PLAYER, write(utcDay(-1))),
        `${throughField} refused an honest win`).toBe('allowed');
      await seed('users', PLAYER, base);
      expect(await attempt(as(PLAYER), 'users', PLAYER, write(`${EARLIER}a`)),
        `${throughField} took a mark that is not a date`).toBe('denied');
    }
  });
});

// ── THE SECOND SWEEP ────────────────────────────────────────────────────────

/**
 * Eight more ways to mint, steal or destroy, all found after the first six
 * were closed — and all of the same shape as those: a bound on ONE write
 * mistaken for a bound, on a write that can be repeated.
 *
 * The marketplace and jackpot cases have their own tests above, beside the
 * clauses they belong to. These are the rest.
 */
describe('the second sweep', () => {
  describe('the daily-challenge rollover', () => {
    // IT WAS A REFILLABLE FAUCET. The rollover asked only that `chDate`
    // CHANGE — a client string, free, no cooldown — so `{chDate: '2099-01-01',
    // chClaimed: []}` was legal instantly and as often as you liked. Each fake
    // day cleared the claim list and unlocked three more free boxes, and a
    // free box pays up to 50,000 while granting no item. MAX_FREE_BOXES
    // bounded the STOCK, and boxes are consumable, so it never bounded the
    // flow.
    const roll = (date) => ({ chDate: date, chProg: {}, chClaimed: [], chClaimedIds: [] });

    /**
     * The day the APP means, not the day UTC means.
     *
     * These fixtures all said utcDay(), and that is how a whole describe block
     * about the day rolling over managed to miss the day rolling over: `chDate`
     * is written by todayDateStr(), which asks for America/Chicago. For most of
     * the day the two agree, so the tests passed and went on passing — and for
     * the five hours they disagree, they were testing a write no client makes.
     */
    const centralDay = (o = 0) => new Date(Date.now() + o * 86400000)
      .toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });

    it('ROLLS OVER TO TODAY, once', async () => {
      await seed('users', PLAYER, {
        coins: 100, chDate: centralDay(-1), chClaimed: ['a'], chClaimedIds: ['a'],
        chProg: { x: 1 }, chLastClaimAt: agoSeconds(60 * 60 * 30),
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, roll(centralDay(0)))).toBe('allowed');
    });

    it('REFUSES A DAY THE WRITER INVENTED', async () => {
      await seed('users', PLAYER, {
        coins: 100, chDate: centralDay(-1), chClaimed: ['a'], chClaimedIds: ['a'],
        chProg: {}, chLastClaimAt: agoSeconds(60 * 60 * 30),
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, roll('2099-01-01'))).toBe('denied');
      expect(await attempt(as(PLAYER), 'users', PLAYER, roll('not-a-date'))).toBe('denied');
    });

    /**
     * ── THIS ONE CAN ONLY RUN IN THE EVENING, AND SAYS SO ─────────────────────
     *
     * The date bound used to be `<= dayStr(request.time)` — the UTC day — while
     * the value it bounds is the Central day. UTC runs five hours ahead, so from
     * 7pm Central onwards the bound had already ticked over to tomorrow and
     * accepted tomorrow's date: a rollover, three more free boxes, five hours
     * early, every single night.
     *
     * Proving that needs the clock to be inside those five hours, and the
     * emulator has no way to move `request.time` — it is the real wall clock. So
     * this asserts nothing at all outside the window, and skipIf is the only
     * honest way to say that: written as a plain assertion it PASSES with the
     * fix reverted for nineteen hours out of twenty-four, which is decoration
     * wearing a test's clothes. It was exactly that when first written here, and
     * a sabotage caught it.
     *
     * In CI it runs whenever a push lands in the evening Central, which over a
     * few days of ordinary work is often enough to be worth keeping.
     */
    const utcDayNow = new Date().toISOString().slice(0, 10);
    it.skipIf(utcDayNow === centralDay(0))(
      'REFUSES TOMORROW, even while UTC has already got there',
      async () => {
        await seed('users', PLAYER, {
          coins: 100, chDate: centralDay(-1), chClaimed: ['a'], chClaimedIds: ['a'],
          chProg: {}, chLastClaimAt: agoSeconds(60 * 60 * 30),
        });
        expect(await attempt(as(PLAYER), 'users', PLAYER, roll(centralDay(1)))).toBe('denied');
      },
    );

    it('REFUSES A SECOND ROLLOVER ON THE SAME DAY', async () => {
      // What turned three free boxes a day into three every few seconds.
      await seed('users', PLAYER, {
        coins: 100, chDate: centralDay(-1), chClaimed: ['a'], chClaimedIds: ['a'],
        chProg: {}, chLastClaimAt: agoSeconds(30),
      });
      expect(await attempt(as(PLAYER), 'users', PLAYER, roll(centralDay(0)))).toBe('denied');
    });

    /**
     * ── THE MORNING AFTER AN EVENING CLAIM ────────────────────────────────────
     *
     * Reported from a phone as "I cannot open the daily boxes this morning",
     * and it was every morning that followed an evening.
     *
     * `chDate` is the CENTRAL day — todayDateStr() asks for America/Chicago —
     * and the rollover guard asked its question in UTC. Central is five or six
     * hours behind, so a claim made after 7pm Central carries a stamp whose UTC
     * date is ALREADY TOMORROW. Come the next Central morning, the server's UTC
     * day and the stamp's UTC day are the same one, the guard reads that as "you
     * already claimed today", and the rollover is refused.
     *
     * The rollover write is what clears yesterday's counters, so refusing it
     * strands the whole card: chProg and chClaimed stay on yesterday, and
     * claimChallengeReward — which awaits ensureToday and does not swallow it —
     * throws. Hence boxes that cannot be opened, every morning, until roughly
     * 7pm made it look like it had fixed itself.
     *
     * WHY THE TESTS ABOVE ALL PASS ANYWAY, WHICH IS THE REAL LESSON HERE. They
     * speak `utcDay()` and date the previous claim `agoSeconds(60 * 60 * 30)` —
     * thirty hours, which is a different day in every timezone there is. The
     * fixture could not construct the one combination real players produce every
     * single night: a claim that is yesterday in Central and today in UTC. A
     * whole describe block about day rollover, and the day it used was not the
     * day the app uses.
     */
    /**
     * ── THIS TEST USED TO GO RED EVERY CENTRAL EVENING ───────────────────────
     *
     * The version below this comment built its "yesterday" from
     * `Math.min(startOfUtcDay, Date.now() - 60_000)` and then rolled to the day
     * AFTER it. Between 00:00 and roughly 05:00 UTC — which is Central evening,
     * a perfectly ordinary time to push — that min() picks "a minute ago",
     * whose Central day is TODAY, so the test asked to roll to TOMORROW. Rule
     * line ~1320 refuses a chDate later than the Central day, correctly, and the
     * suite went red for a reason that had nothing to do with anything anybody
     * had changed. A CI that is red five hours out of twenty-four is a CI whose
     * red means nothing, which is worse than not having it.
     *
     * ── AND THE SCENARIO GENUINELY CANNOT EXIST IN THAT WINDOW ───────────────
     *
     * The regression needs a claim that is YESTERDAY in Central and TODAY in
     * UTC. Central is five hours behind, so the instants that satisfy both are
     * 00:00–05:00 UTC — and to have already PASSED, "now" has to be later than
     * that. At 19:00 Central there is no such instant, so no fixture can
     * construct one; the bug it is about cannot happen at that hour either.
     *
     * So the rollover itself is asserted at every hour, because that must always
     * work, and the UTC-versus-Central discrimination is asserted only when the
     * clock can produce it — and says out loud when it cannot, rather than
     * quietly passing and looking like proof.
     *
     * THE GUARD IS STILL COVERED AT EVERY HOUR, and that was checked rather than
     * hoped: putting the bug back (centralDayStr counting in UTC again) at 00:30
     * UTC, when this test cannot discriminate, still fails "REFUSES TOMORROW,
     * even while UTC has already got there" below. So the five hours this one
     * cannot prove anything are not five hours of no coverage.
     */
    it('ROLLS OVER THE MORNING AFTER AN EVENING CLAIM', async () => {
      const central = (d) => d.toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
      const today = central(new Date());

      // The evening claim: the latest instant that is still the PREVIOUS Central
      // day. Found by stepping back an hour at a time rather than by doing
      // offset arithmetic, because the offset is -5 or -6 depending on daylight
      // saving and a fixture that is wrong twice a year is worse than a loop.
      let claimedAt = new Date();
      while (central(claimedAt) === today) {
        claimedAt = new Date(claimedAt.getTime() - 3600000);
      }
      const claimDay = central(claimedAt);

      await seed('users', PLAYER, {
        coins: 100, chDate: claimDay, chClaimed: ['a'], chClaimedIds: ['a'],
        chProg: { x: 1 }, chLastClaimAt: claimedAt,
      });

      // The write the app makes at breakfast. Rolling to TODAY's Central day is
      // the only roll a real client ever performs, and it must always be
      // allowed whatever hour the suite runs at.
      expect(
        await attempt(as(PLAYER), 'users', PLAYER, roll(today)),
        'the day moved on in Central but the guard was still counting in UTC',
      ).toBe('allowed');

      // What makes the assertion above discriminating rather than decorative:
      // the seeded claim has to be a DIFFERENT Central day and the SAME UTC day
      // as the rollover. When the clock cannot produce that, say so — a passing
      // test that could not have failed is the thing this repo keeps having to
      // delete.
      const utcDay = (d) => new Date(d).toISOString().slice(0, 10);
      const discriminating = claimDay !== today && utcDay(claimedAt) === utcDay(Date.now());
      if (!discriminating) {
        expect(claimDay, 'the fixture stopped being the previous Central day')
          .not.toBe(today);
        console.log('  note: run at %sZ — the UTC/Central collision this test is '
          + 'about cannot exist at this hour, so only the rollover itself is proved.',
        new Date().toISOString().slice(11, 16));
      }
    });

    it('STILL REFUSES A RE-ROLL LATER THE SAME CENTRAL EVENING', async () => {
      // The other half of the same confusion, and the reason the fix is not
      // simply to delete the guard. Before this, a claim at 6pm Central and a
      // rollover at 8pm Central were different UTC days — so the guard waved it
      // through and paid out three more boxes five hours early, every night.
      const central = (d) => d.toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
      const claimedAt = new Date(Date.now() - 60_000);

      await seed('users', PLAYER, {
        coins: 100, chDate: central(claimedAt), chClaimed: ['a'], chClaimedIds: ['a'],
        chProg: {}, chLastClaimAt: claimedAt,
      });

      const tomorrow = new Date(Date.parse(`${central(claimedAt)}T12:00:00Z`) + 86400000)
        .toISOString().slice(0, 10);
      expect(await attempt(as(PLAYER), 'users', PLAYER, roll(tomorrow))).toBe('denied');
    });
  });

  describe('a loot-box open that grants an item', () => {
    it('REFUSES ONE THAT PAID NOTHING', async () => {
      // `dCoins <= 0` bounds what an open can PAY and says nothing about what
      // it must COST — and zero is inside it. So a write granting a 3,000,000
      // cosmetic and moving no coins was legal, every three seconds: the whole
      // catalogue, including Dark Matter, which shopItemPrices() omits
      // precisely so it can never be bought.
      await seed('users', PLAYER, { coins: 5000000, inventory: [], lootOpens: 0 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        lootOpens: increment(1), lootLastOpenAt: serverTimestamp(),
        inventory: arrayUnion('frame_seraphim'),
      })).toBe('denied');
    });

    it('REFUSES ONE THAT PAID SOMETHING THAT IS NOT A BOX PRICE', async () => {
      await seed('users', PLAYER, { coins: 5000000, inventory: [], lootOpens: 0 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        coins: increment(-1), lootOpens: increment(1),
        lootLastOpenAt: serverTimestamp(), inventory: arrayUnion('frame_seraphim'),
      })).toBe('denied');
    });

    it('still lets every real box buy an item', async () => {
      // The other side, at every price — a bound that refused an honest open
      // would take the shop's dearest boxes offline silently.
      //
      // THE PRICES COME FROM THE CATALOGUE, NOT FROM THIS FILE. This listed
      // them by hand, and when the Uncommon box moved from 5,000 to 7,000 the
      // list here still said 5,000 — which the rule also still said, so the
      // test agreed with the rule while both disagreed with the game, and
      // "people can't buy uncommon boxes" arrived by word of mouth. Read out
      // of lootBox.js the way the ceilings are read out of the rules.
      const catalogue = fs.readFileSync('src/utils/economy/lootBox.js', 'utf8');
      const prices = [...catalogue.matchAll(/^\s+price: (\d+), min:/gm)].map(m => Number(m[1]));
      // A FLOOR, not the number. Pinning it at six is what made this fail when
      // the Sovereign box was added — a true failure, because the rule needed
      // its price too, but it reported as "could not read the box prices"
      // rather than as the box being unopenable. The count only has to be
      // high enough that a regex which quietly stopped matching is caught.
      expect(prices.length, 'could not read the box prices out of lootBox.js')
        .toBeGreaterThanOrEqual(6);
      for (const price of prices) {
        // Enough to afford the dearest box. This was a flat 5,000,000, which
        // is under the Sovereign box's 25,000,000 price, so the open would
        // have been refused for having no money and reported as the rule
        // refusing an honest open.
        await seed('users', PLAYER, { coins: price * 2, inventory: [], lootOpens: 0 });
        expect(await attempt(as(PLAYER), 'users', PLAYER, {
          coins: increment(-price), lootOpens: increment(1),
          lootLastOpenAt: serverTimestamp(), inventory: arrayUnion('frame_seraphim'),
        }), `a ${price} box was refused`).toBe('allowed');
      }
    });
  });

  describe('a shielded base', () => {
    const base = (over = {}) => ({
      ownerUid: PLAYER, vault: 9000, layout: [], troops: {}, camp: 1,
      shieldUntil: agoSeconds(-60 * 60 * 22), ...over,
    });

    it('REFUSES A RAID ON A BASE THAT IS ALREADY SHIELDED', async () => {
      // The raid required a NEW shield in the future and never read the
      // existing one, and there is no cooldown — so the bound the comment
      // claimed ("once per base per eight hours") was really "once per write".
      // A stranger on a timer pinned any player's treasury at zero for ever.
      await seed('bases', PLAYER, base());
      expect(await attempt(as(OTHER), 'bases', PLAYER, {
        vault: 0, vaultAt: serverTimestamp(),
        shieldUntil: new Date(Date.now() + 8 * 3600000),
        lastRaidedAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('REFUSES A SHIELD THAT IS ONLY SECONDS WIDE', async () => {
      // Without a floor the shield could satisfy "in the future" and restore
      // the every-200ms drain with one extra field.
      await seed('bases', PLAYER, base({ shieldUntil: agoSeconds(60) }));
      expect(await attempt(as(OTHER), 'bases', PLAYER, {
        vault: 0, vaultAt: serverTimestamp(),
        shieldUntil: new Date(Date.now() + 60000),
        lastRaidedAt: serverTimestamp(),
      })).toBe('denied');
    });

    it('lets a raid through once the shield has expired', async () => {
      await seed('bases', PLAYER, base({ shieldUntil: agoSeconds(60) }));
      expect(await attempt(as(OTHER), 'bases', PLAYER, {
        vault: 0, vaultAt: serverTimestamp(),
        shieldUntil: new Date(Date.now() + 8 * 3600000),
        lastRaidedAt: serverTimestamp(),
      })).toBe('allowed');
    });
  });

  describe('a claim on a 1-of-1 tag', () => {
    const claim = async (uid, tagId) => {
      try {
        await setDoc(doc(as(uid), 'shopTags', tagId),
          { ownerUid: uid, claimedAt: Date.now() });
        return 'allowed';
      } catch { return 'denied'; }
    };

    it('REFUSES A CLAIM BY SOMEBODY WHO DOES NOT HOLD THE TAG', async () => {
      // Sixteen writes and zero coins claimed every unique tag in the game —
      // and because shop.js creates the claim inside the purchase batch
      // against a create-only rule, a squatted id made the whole purchase fail
      // for everybody, for ever.
      // WRITTEN AS A CAPTURED RESULT, not as expect.fail inside a try. The
      // first version did that, and the try's own catch swallowed the failure
      // — so the test passed with the rule deleted. Found by sabotage.
      await seed('users', PLAYER, { coins: 100000, inventory: [] });
      expect(await claim(PLAYER, 'tag_goat'), 'an unpaid tag claim was allowed')
        .toBe('denied');
    });

    it('lets somebody who actually bought it claim it', async () => {
      // The other side, so the test above pins UNPAID rather than "claims are
      // refused" — a rule that refused every claim would take unique tags out
      // of the shop entirely, and shop.js creates the claim inside the
      // purchase batch, so the whole purchase would fail.
      await seed('users', PLAYER, { coins: 100000, inventory: ['tag_goat'] });
      expect(await claim(PLAYER, 'tag_goat'), 'a paid tag claim was refused')
        .toBe('allowed');
    });

    it('LETS AN ADMIN CLEAR A SQUATTED CLAIM', async () => {
      // Delete was owner-only with no admin branch, so recovering a squat
      // meant an admin taking ownership of the doc first and then deleting it.
      await seed('shopTags', 'tag_goat', { ownerUid: OTHER, claimedAt: Date.now() });
      try {
        await deleteDoc(doc(as('admin', ADMIN_EMAIL), 'shopTags', 'tag_goat'));
      } catch {
        expect.fail('an admin could not clear a squatted tag');
      }
    });
  });

  describe('somebody else’s friend list', () => {
    it('REFUSES WIPING IT', async () => {
      // No uid check of any kind: `{friendUids: []}` on anybody's document
      // un-friended them from everyone.
      await seed('users', PLAYER, { coins: 100, friendUids: ['a', 'b', 'c'] });
      expect(await attempt(as(OTHER), 'users', PLAYER, { friendUids: [] })).toBe('denied');
    });

    it('REFUSES PUTTING A THIRD PARTY ON SOMEBODY ELSE’S LIST', async () => {
      // A stranger may only ever add or remove THEMSELF. Writing a third
      // party onto a victim's list is an edit of somebody else's social graph.
      //
      // Note what is deliberately NOT refused: writing a stranger onto your
      // OWN list. Befriending puts B in A's list and A in B's, so the
      // self-write half legitimately names somebody else — an earlier version
      // of this rule constrained both and would have broken every friend
      // request in the app. This test found that.
      await seed('users', PLAYER, { coins: 100, friendUids: [] });
      expect(await attempt(as(OTHER), 'users', PLAYER, {
        friendUids: ['somebody_else'],
      })).toBe('denied');
    });

    it('lets you write your own list freely — that is how befriending works', async () => {
      await seed('users', PLAYER, { coins: 100, friendUids: [] });
      expect(await attempt(as(PLAYER), 'users', PLAYER, {
        friendUids: [OTHER],
      })).toBe('allowed');
    });

    it('still lets you add and remove YOURSELF', async () => {
      await seed('users', PLAYER, { coins: 100, friendUids: [] });
      expect(await attempt(as(OTHER), 'users', PLAYER, { friendUids: [OTHER] }))
        .toBe('allowed');
      await seed('users', PLAYER, { coins: 100, friendUids: [OTHER, 'x'] });
      expect(await attempt(as(OTHER), 'users', PLAYER, { friendUids: ['x'] }))
        .toBe('allowed');
    });
  });
});

/**
 * ── DELETING YOUR ACCOUNT ────────────────────────────────────────────────────
 *
 * Self-serve deletion is not a nicety: an app store will not list an app that
 * creates accounts and cannot delete them, and GDPR/CCPA ask the same. With no
 * server there is nobody to do it on the player's behalf, so the client does
 * it — which means the rules have to permit exactly this and nothing more.
 *
 * The interesting half is not "can I delete my own things". It is that giving
 * every one of these collections a delete permission must not hand anybody a
 * way to delete SOMEBODY ELSE'S. Each case below is paired with its refusal.
 */
describe('deleting your own account', () => {
  const otherDb = () => as(OTHER);

  describe('the profile document', () => {
    it('LETS YOU DELETE YOUR OWN — it is the name, photo, coins and every stat', async () => {
      await seed('users', PLAYER, { coins: 100, displayName: 'Jack' });
      expect(await attemptDelete(as(PLAYER), 'users', PLAYER)).toBe('allowed');
    });

    it('REFUSES TO LET ANYBODY DELETE SOMEBODY ELSE', async () => {
      await seed('users', PLAYER, { coins: 100, displayName: 'Jack' });
      expect(await attemptDelete(otherDb(), 'users', PLAYER)).toBe('denied');
    });

    it('refuses a signed-out delete', async () => {
      await seed('users', PLAYER, { coins: 100 });
      expect(await attemptDelete(env.unauthenticatedContext().firestore(), 'users', PLAYER))
        .toBe('denied');
    });

    it('STILL LETS AN ORDINARY WRITE THROUGH — the expression budget survived', async () => {
      // users/{uid} has twice hit Firestore's 1000-expression budget, and the
      // budget is charged against the whole match block rather than the clause
      // a request happens to match. So adding ANY clause here risks breaking
      // every ordinary write a player makes. This is the canary.
      await seed('users', PLAYER, { coins: 100, xp: 0 });
      expect(await attempt(as(PLAYER), 'users', PLAYER, { xp: increment(5) }))
        .toBe('allowed');
    });
  });

  describe('the friend code', () => {
    it('LETS THE OWNER GIVE UP THEIR OWN CODE', async () => {
      await seed('friendCodes', 'ABC123', { uid: PLAYER });
      expect(await attemptDelete(as(PLAYER), 'friendCodes', 'ABC123')).toBe('allowed');
    });

    it('REFUSES ANYBODY ELSE, so a code cannot be freed up and taken', async () => {
      await seed('friendCodes', 'ABC123', { uid: PLAYER });
      expect(await attemptDelete(otherDb(), 'friendCodes', 'ABC123')).toBe('denied');
    });

    it('is still not UPDATABLE by anyone, which is how it cannot be stolen', async () => {
      await seed('friendCodes', 'ABC123', { uid: PLAYER });
      expect(await attempt(as(PLAYER), 'friendCodes', 'ABC123', { uid: OTHER }))
        .toBe('denied');
    });
  });

  describe('your base', () => {
    it('LETS YOU DELETE YOUR OWN', async () => {
      await seed('bases', PLAYER, { vault: 0, layout: [] });
      expect(await attemptDelete(as(PLAYER), 'bases', PLAYER)).toBe('allowed');
    });

    it('REFUSES TO LET A RAIDER DELETE THE BASE THEY ARE ATTACKING', async () => {
      // The whole point of Warfare is that a raid damages a base. If a raider
      // could delete one outright, the game's central object would be
      // destructible by the person with the most reason to destroy it.
      await seed('bases', PLAYER, { vault: 5000, layout: [] });
      expect(await attemptDelete(otherDb(), 'bases', PLAYER)).toBe('denied');
    });
  });

  describe('direct messages', () => {
    const THREAD = `${PLAYER}_${OTHER}`;

    it('LETS A PARTY TO THE THREAD DELETE ITS MESSAGES', async () => {
      // Messages are a subcollection, so deleting the thread document alone
      // would strand every message inside it beyond anybody's reach.
      await seed('dmThreads', THREAD, { uids: [PLAYER, OTHER] });
      await seedSub('dmThreads', THREAD, 'messages', 'm1', { uid: OTHER, text: 'hi' });
      expect(await attemptDeleteSub(as(PLAYER), 'dmThreads', THREAD, 'messages', 'm1'))
        .toBe('allowed');
    });

    it('REFUSES SOMEBODY WHO IS NOT IN THE CONVERSATION', async () => {
      await seed('dmThreads', THREAD, { uids: [PLAYER, OTHER] });
      await seedSub('dmThreads', THREAD, 'messages', 'm1', { uid: PLAYER, text: 'hi' });
      expect(await attemptDeleteSub(as('stranger'), 'dmThreads', THREAD, 'messages', 'm1'))
        .toBe('denied');
    });
  });

  describe('the things that were already deletable, still are', () => {
    it('your own score rows', async () => {
      await seed('dailyGolfScores', `2026-01-01_${PLAYER}`, { uid: PLAYER, date: '2026-01-01' });
      expect(await attemptDelete(as(PLAYER), 'dailyGolfScores', `2026-01-01_${PLAYER}`))
        .toBe('allowed');
    });

    it('but NOT somebody else\'s score row', async () => {
      await seed('dailyGolfScores', `2026-01-01_${PLAYER}`, { uid: PLAYER, date: '2026-01-01' });
      expect(await attemptDelete(otherDb(), 'dailyGolfScores', `2026-01-01_${PLAYER}`))
        .toBe('denied');
    });

    it('a friendship you are half of', async () => {
      await seed('friendships', `${PLAYER}_${OTHER}`, { uids: [PLAYER, OTHER] });
      expect(await attemptDelete(as(PLAYER), 'friendships', `${PLAYER}_${OTHER}`))
        .toBe('allowed');
    });

    it('but NOT one you are no part of', async () => {
      await seed('friendships', `${PLAYER}_${OTHER}`, { uids: [PLAYER, OTHER] });
      expect(await attemptDelete(as('stranger'), 'friendships', `${PLAYER}_${OTHER}`))
        .toBe('denied');
    });
  });
});


/**
 * ── REPORTING A PROFILE PHOTO ───────────────────────────────────────────────
 *
 * The third leg of photo moderation. Vision checks every picture before it is
 * written, the admin panel is a gallery of all of them, and this is how a
 * player who sees something wrong says so without having to find an adult
 * first — which for a child is the difference between the check happening
 * today and happening never.
 *
 * The thing these tests are really protecting is that a report button, which
 * by design is available to everybody about anybody, cannot be turned into a
 * write amplifier or a way to read who reported whom.
 */
describe('photoReports', () => {
  const REPORTER = 'reporter1';
  const TARGET = 'target1';
  const idFor = (from, to) => `${from}_${to}`;
  const report = (over = {}) => ({
    reporterUid: REPORTER, targetUid: TARGET, targetName: 'Someone', reason: '', ...over,
  });
  /** A guest session: an anonymous Firebase sign-in, which is what guest.js makes. */
  const asGuest = (uid) => env.authenticatedContext(uid, {
    email: `${uid}@example.com`,
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore();

  const put = async (db, id, data) => {
    try { await setDoc(doc(db, 'photoReports', id), data); return 'allowed'; }
    catch { return 'denied'; }
  };

  it('lets a player report somebody else', async () => {
    expect(await put(as(REPORTER), idFor(REPORTER, TARGET), report()), 'the button does nothing')
      .toBe('allowed');
  });

  it('THE DOC ID MUST MATCH THE REPORTER AND TARGET', async () => {
    /**
     * The whole anti-spam property rests on this. The id is deterministic —
     * `{reporter}_{target}` — so reporting the same person twice overwrites one
     * document. If the client could choose any id, one annoyed player could
     * write a thousand documents by varying it, and the panel's "how many
     * people reported this" would count taps rather than people.
     */
    expect(await put(as(REPORTER), 'anything-i-like', report()),
      'a reporter can choose the document id, so one person can report a thousand times')
      .toBe('denied');
    expect(await put(as(REPORTER), idFor(REPORTER, 'someone-else'), report()),
      'the id and the payload can disagree').toBe('denied');
  });

  it('AND YOU CANNOT REPORT AS SOMEBODY ELSE', async () => {
    expect(await put(as('mallory'), idFor(REPORTER, TARGET), report())).toBe('denied');
  });

  it('nor report yourself, which is only ever a mistake or noise', async () => {
    expect(await put(as(REPORTER), idFor(REPORTER, REPORTER),
      report({ targetUid: REPORTER }))).toBe('denied');
  });

  it('REFUSES A REPORT FROM A GUEST', async () => {
    // Guests are throwaway anonymous sessions, so a report from one is
    // unattributable and costs nothing to abuse — sign in and it counts.
    expect(await put(asGuest(REPORTER), idFor(REPORTER, TARGET), report())).toBe('denied');
  });

  it('and from nobody at all', async () => {
    expect(await put(env.unauthenticatedContext().firestore(),
      idFor(REPORTER, TARGET), report())).toBe('denied');
  });

  it('BOUNDS WHAT A REPORT CAN CARRY', async () => {
    // Everything a client writes is bounded. Without this the reason field is
    // an unmetered write of any size into a collection anybody can create in.
    expect(await put(as(REPORTER), idFor(REPORTER, TARGET),
      report({ reason: 'x'.repeat(301) })), 'an unbounded reason was accepted').toBe('denied');
    expect(await put(as(REPORTER), idFor(REPORTER, TARGET),
      report({ targetName: 'x'.repeat(61) })), 'an unbounded name was accepted').toBe('denied');
    expect(await put(as(REPORTER), idFor(REPORTER, TARGET),
      report({ reason: 'x'.repeat(300) })), 'a reason at the limit was refused').toBe('allowed');
  });

  it('NO IMAGE IS EVER STORED IN A REPORT', async () => {
    /**
     * The point of the previous release was that a photo lives in exactly one
     * document. A report that carried a copy of the picture would recreate the
     * hole in a new collection — an image written by an ordinary client, in a
     * place something might later render it.
     *
     * The rule does not enumerate allowed fields, so this asserts the property
     * that actually matters: whatever else a report carries, the bound on it
     * is small enough that an image cannot fit.
     */
    expect(await put(as(REPORTER), idFor(REPORTER, TARGET),
      report({ reason: `data:image/jpeg;base64,${'A'.repeat(400)}` })),
      'a photo fitted inside a report').toBe('denied');
  });

  it('ONLY AN ADMIN CAN READ WHO REPORTED WHOM', async () => {
    // Not the reported person, and not a bystander. A reporter being
    // identifiable to the person they reported is how a report button stops
    // being used.
    await seed('photoReports', idFor(REPORTER, TARGET), report());
    const canRead = async (db) => {
      try { await getDoc(doc(db, 'photoReports', idFor(REPORTER, TARGET))); return 'allowed'; }
      catch { return 'denied'; }
    };
    expect(await canRead(as(TARGET)), 'the reported player can see who reported them')
      .toBe('denied');
    expect(await canRead(as('bystander'))).toBe('denied');
    expect(await canRead(as(REPORTER)), 'even the reporter does not need to read it back')
      .toBe('denied');
    expect(await canRead(as('admin', ADMIN_EMAIL))).toBe('allowed');
  });

  it('and only an admin clears one', async () => {
    await seed('photoReports', idFor(REPORTER, TARGET), report());
    try {
      await deleteDoc(doc(as(REPORTER), 'photoReports', idFor(REPORTER, TARGET)));
      expect.unreachable('a reporter deleted their own report');
    } catch { /* expected */ }
    try {
      await deleteDoc(doc(as('admin', ADMIN_EMAIL), 'photoReports', idFor(REPORTER, TARGET)));
    } catch {
      expect.unreachable('an admin could not clear a report');
    }
  });
});


/**
 * ── PERFORMANCE SAMPLES ─────────────────────────────────────────────────────
 *
 * How fast the app actually is on real phones, which perf-budget.mjs cannot
 * say: it gates the BYTES a launch costs, and a build well under budget can
 * still take eight seconds on an old phone on one bar.
 *
 * What these protect is the bound. This is a collection every signed-in player
 * writes to on every session, which is the shape that becomes a bill and a junk
 * pile the first time somebody leaves a tab reloading. The bound is the
 * document id — one per player per day — and an average is only worth reading
 * if the count it divides by cannot be set to anything.
 */
describe('perfSamples', () => {
  const DAY = '2026-08-30';
  const idFor = (uid, day) => `${uid}_${day}`;
  const sample = (over = {}) => ({
    uid: PLAYER, day: DAY, version: '2.75.0.0', route: '/home', n: 1,
    lcpMax: 1800, lcpSum: 1800, lcpN: 1,
    at: serverTimestamp(), ...over,
  });
  const asGuest = (uid) => env.authenticatedContext(uid, {
    email: `${uid}@example.com`,
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore();
  const put = async (db, id, data) => {
    try { await setDoc(doc(db, 'perfSamples', id), data); return 'allowed'; }
    catch { return 'denied'; }
  };

  it('lets a player record their own session', async () => {
    expect(await put(as(PLAYER), idFor(PLAYER, DAY), sample()),
      'the monitor cannot write anything at all').toBe('allowed');
  });

  it('THE ID IS THE BOUND, so it has to match the sender and the day', async () => {
    // One document per player per day is the only thing stopping this
    // collection growing once per page view. If the client picks the id, that
    // bound does not exist — a tab reloading in a loop writes for ever.
    expect(await put(as(PLAYER), 'whatever-i-like', sample()),
      'a player can choose the id, so the per-day bound does not exist')
      .toBe('denied');
    expect(await put(as(PLAYER), idFor(PLAYER, '2026-08-31'), sample()),
      'the id and the day it claims can disagree').toBe('denied');
    expect(await put(as(PLAYER), idFor(OTHER, DAY), sample({ uid: OTHER })),
      'a player can write a sample for somebody else').toBe('denied');
  });

  it('REFUSES A COUNT THAT WOULD MAKE EVERY AVERAGE A LIE', async () => {
    // `n` is what the panel divides by. Left unbounded, one write makes every
    // typical figure in the panel meaningless — and a wrong number that looks
    // fine is worse than a missing one.
    expect(await put(as(PLAYER), idFor(PLAYER, DAY), sample({ n: 0 }))).toBe('denied');
    expect(await put(as(PLAYER), idFor(PLAYER, DAY), sample({ n: -5 }))).toBe('denied');
    expect(await put(as(PLAYER), idFor(PLAYER, DAY), sample({ n: 100000 }))).toBe('denied');
  });

  it('REFUSES A TIMING THAT IS NOT A MEASUREMENT', async () => {
    // The client rejects these too (MAX_PLAUSIBLE_MS), which is the half that
    // holds when the client is ours. This is the half that holds when it isn't.
    expect(await put(as(PLAYER), idFor(PLAYER, DAY), sample({ lcpMax: 999999999 })),
      'one absurd reading can dominate every chart in the panel').toBe('denied');
    expect(await put(as(PLAYER), idFor(PLAYER, DAY), sample({ lcpMax: -1 }))).toBe('denied');
    expect(await put(as(PLAYER), idFor(PLAYER, DAY), sample({ slowestTap: 5, slowestTapMax: 999999 })))
      .toBe('denied');
  });

  it('and a backdated sample, so a build cannot be blamed for another one', async () => {
    expect(await put(as(PLAYER), idFor(PLAYER, DAY),
      sample({ at: new Date(Date.now() - 86400000) }))).toBe('denied');
  });

  it('REFUSES A GUEST, whose uid is new every session', async () => {
    // Keyed by uid, and an anonymous session gets a fresh one each time — so
    // every guest visit would create a document nothing ever writes to again,
    // which is the unbounded collection the id bound exists to prevent.
    expect(await put(asGuest(PLAYER), idFor(PLAYER, DAY), sample())).toBe('denied');
  });

  it('LETS THE DAY BE ADDED TO, unlike a crash report', async () => {
    // Deliberately different from clientErrors, which is write-once. Each
    // session merges into the day's document; a daily measurement that cannot
    // be updated is one session a day.
    await put(as(PLAYER), idFor(PLAYER, DAY), sample());
    expect(await put(as(PLAYER), idFor(PLAYER, DAY),
      sample({ n: 2, lcpMax: 2400, lcpSum: 4200, lcpN: 2 })),
      'a second session of the day could not be recorded').toBe('allowed');
  });

  it('A PLAYER READS THEIR OWN DAY AND NOBODY ELSE\'S', async () => {
    /**
     * This used to be admin-only for both, and that is what emptied the
     * collection. perfMonitor merges into the day's document, so it MUST read
     * the day's worst readings before it can beat them — Firestore has no max
     * transform, which is why gamePlays could drop its read (increment) and
     * this cannot. The refused getDoc threw before the write was attempted,
     * the monitor's catch swallowed it, and the only rows that ever landed
     * belonged to the one account allowed to read: "it always says 1 player".
     */
    await seed('perfSamples', idFor(PLAYER, DAY), sample({ at: null }));
    const canRead = async (db) => {
      try { await getDoc(doc(db, 'perfSamples', idFor(PLAYER, DAY))); return 'allowed'; }
      catch { return 'denied'; }
    };
    expect(await canRead(as(PLAYER)), 'the monitor cannot read the day it is merging into')
      .toBe('allowed');
    expect(await canRead(as(OTHER)), 'a player can read when somebody else was using the app')
      .toBe('denied');
    expect(await canRead(as('admin', ADMIN_EMAIL))).toBe('allowed');
  });

  it('AND STILL CANNOT SWEEP THE COLLECTION', async () => {
    // The own-document read is bounded by the uid in the id. Listing has no
    // such bound, so it stays shut: this is a record of who was using the app
    // and when, and that is not for other players to enumerate.
    await seed('perfSamples', idFor(PLAYER, DAY), sample({ at: null }));
    const canList = async (db) => {
      try { await getDocs(collection(db, 'perfSamples')); return 'allowed'; }
      catch { return 'denied'; }
    };
    expect(await canList(as(PLAYER)), 'a player can enumerate everybody\'s usage log')
      .toBe('denied');
    expect(await canList(as('admin', ADMIN_EMAIL)), 'the Speed panel cannot load')
      .toBe('allowed');
  });
});


/**
 * ── WHICH GAMES ACTUALLY GET PLAYED ─────────────────────────────────────────
 *
 * "Can you also make an admin stat where it tells me what is the most
 * frequently played games?" — one row per player, per day, per game.
 *
 * Same shape as perfSamples above and the same reasoning, which is worth
 * stating once more because the obvious alternative is so much simpler: a
 * single `gameStats/{game}` counter would be thirteen documents instead of
 * many, and it CANNOT BE GUARDED. The only rule you can write for a shared
 * `plays` field is "new value == old value + 1", and that lets one script
 * inflate a game's total forever, one write at a time, until the ranking says
 * whatever the attacker wanted it to say. Keyed by uid and day, a forged write
 * only ever reaches that player's own row for that one day.
 */
describe('gamePlays', () => {
  const DAY = '2026-08-30';
  const idFor = (uid, day, game) => `${uid}_${day}_${game}`;
  const play = (over = {}) => ({
    uid: PLAYER, day: DAY, game: 'blackjack', n: 1, at: serverTimestamp(), ...over,
  });
  const asGuest = (uid) => env.authenticatedContext(uid, {
    email: `${uid}@example.com`,
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore();
  const put = async (db, id, data) => {
    try { await setDoc(doc(db, 'gamePlays', id), data); return 'allowed'; }
    catch { return 'denied'; }
  };

  it('lets a player record opening a game', async () => {
    expect(await put(as(PLAYER), idFor(PLAYER, DAY, 'blackjack'), play()),
      'nothing can be counted at all').toBe('allowed');
  });

  it('THE ID IS THE BOUND — sender, day and game all have to match it', async () => {
    // Without this the whole design is pointless: a client that picks its own
    // id can write a row per page view, or a row under somebody else's name,
    // and the per-player-per-day ceiling stops meaning anything.
    expect(await put(as(PLAYER), 'whatever-i-like', play()),
      'a player can choose the id, so the per-day bound does not exist')
      .toBe('denied');
    expect(await put(as(PLAYER), idFor(PLAYER, '2026-08-31', 'blackjack'), play()),
      'the id and the day it claims can disagree').toBe('denied');
    expect(await put(as(PLAYER), idFor(PLAYER, DAY, 'craps'), play()),
      'the id and the GAME it claims can disagree — one game can be counted '
      + 'under another name').toBe('denied');
    expect(await put(as(PLAYER), idFor(OTHER, DAY, 'blackjack'), play({ uid: OTHER })),
      'a player can log a play for somebody else').toBe('denied');
  });

  it('REFUSES A COUNT THAT WOULD DECIDE THE RANKING ON ITS OWN', async () => {
    // The count IS the answer this collection exists to give. Unbounded, one
    // write makes a game the most played in the app for ever — and a ranking
    // that is wrong while looking fine is worse than no ranking.
    expect(await put(as(PLAYER), idFor(PLAYER, DAY, 'blackjack'), play({ n: 0 }))).toBe('denied');
    expect(await put(as(PLAYER), idFor(PLAYER, DAY, 'blackjack'), play({ n: -5 }))).toBe('denied');
    expect(await put(as(PLAYER), idFor(PLAYER, DAY, 'blackjack'), play({ n: 999999 }))).toBe('denied');
    expect(await put(as(PLAYER), idFor(PLAYER, DAY, 'blackjack'), play({ n: 1.5 }))).toBe('denied');
  });

  it('REFUSES A GAME THAT IS NOT ONE OF OURS', async () => {
    // A key off the list is a typo or an invention, and either way it surfaces
    // in the panel as a game nobody has heard of, next to the real ones.
    expect(await put(as(PLAYER), idFor(PLAYER, DAY, 'chess'), play({ game: 'chess' })))
      .toBe('denied');
    expect(await put(as(PLAYER), idFor(PLAYER, DAY, ''), play({ game: '' })))
      .toBe('denied');
  });

  it('REFUSES EXTRA FIELDS, so a row cannot carry anything else', async () => {
    expect(await put(as(PLAYER), idFor(PLAYER, DAY, 'blackjack'),
      play({ note: 'hello' }))).toBe('denied');
  });

  it('and a backdated row, so today cannot be written into last week', async () => {
    expect(await put(as(PLAYER), idFor(PLAYER, DAY, 'blackjack'),
      play({ at: new Date(Date.now() - 86400000) }))).toBe('denied');
  });

  it('REFUSES A GUEST, whose uid is new every session', async () => {
    // Keyed by uid, and an anonymous session gets a fresh one each time, so
    // every guest visit would leave a document nothing ever writes to again.
    expect(await put(asGuest(PLAYER), idFor(PLAYER, DAY, 'blackjack'), play()))
      .toBe('denied');
  });

  it('LETS THE DAY BE ADDED TO', async () => {
    // A second visit to the same game on the same day has to be able to raise
    // the count, or every row is stuck at one and the ranking is a list of
    // which games were touched rather than how often.
    await put(as(PLAYER), idFor(PLAYER, DAY, 'blackjack'), play());
    expect(await put(as(PLAYER), idFor(PLAYER, DAY, 'blackjack'), play({ n: 2 })),
      'a second visit could not be recorded').toBe('allowed');
  });

  it('ONLY AN ADMIN READS THEM', async () => {
    // Aggregate and dull, but still a per-player record of who opened what and
    // when. Same reasoning as coinLog: that is nobody else's business.
    await seed('gamePlays', idFor(PLAYER, DAY, 'blackjack'), play({ at: null }));
    const canRead = async (db) => {
      try { await getDoc(doc(db, 'gamePlays', idFor(PLAYER, DAY, 'blackjack'))); return 'allowed'; }
      catch { return 'denied'; }
    };
    expect(await canRead(as(OTHER))).toBe('denied');
    expect(await canRead(as(PLAYER)), 'a player can enumerate their own play history')
      .toBe('denied');
    expect(await canRead(as('admin', ADMIN_EMAIL))).toBe('allowed');
  });

  it('WHICH MEANS THE COUNTER MUST NEVER READ ONE — it did, for a month', async () => {
    /**
     * The case above and this one are two halves of one fact, and only the
     * first half was ever written down.
     *
     * A player may not read their own row — deliberate, and right. noteGamePlay
     * nonetheless opened with a getDoc to find the day's running total so it
     * could write total + 1. For every non-admin that read threw
     * permission-denied before the write was attempted, the catch swallowed it,
     * and NO PLAY WAS EVER RECORDED. The only rows in the collection belonged
     * to the one account allowed to read it, so the admin panel reported that
     * one person played everything — which is what it was told.
     *
     * An increment needs no read, and the ceiling still holds: Firestore
     * resolves the transform before evaluating request.resource, so `n <= 500`
     * is checked against the value that will actually land.
     */
    const bump = async (db, times) => {
      for (let i = 0; i < times; i++) {
        await setDoc(doc(db, 'gamePlays', idFor(PLAYER, DAY, 'slots')), {
          uid: PLAYER, day: DAY, game: 'slots', n: increment(1), at: serverTimestamp(),
        }, { merge: true });
      }
    };
    await expect(bump(as(PLAYER), 3),
      'an ordinary player cannot count their own play without reading a row '
      + 'they are not allowed to read').resolves.toBeUndefined();
    const stored = await readAsAdmin('gamePlays', idFor(PLAYER, DAY, 'slots'));
    expect(stored.n, 'the increments did not add up').toBe(3);
  });

  it('STILL REFUSES AN INCREMENT THAT WOULD CARRY THE COUNT PAST THE CAP', async () => {
    /**
     * The bound has to survive the switch, and this is the only way to know it
     * does: a transform the rule could not see through would leave `n <= 500`
     * as a ceiling in name only, and the numbers in this collection are the
     * whole of what it is for.
     *
     * MERGED, like the client merges. A bare setDoc REPLACES the document, so
     * the increment applies to a field that is not there, resolves to 1, and is
     * allowed however high the stored count was — which is a true fact about a
     * write this app never makes, and it is what this case asserted on the
     * first attempt.
     */
    const bumpMerged = async (db) => {
      try {
        await setDoc(doc(db, 'gamePlays', idFor(PLAYER, DAY, 'slots')), {
          uid: PLAYER, day: DAY, game: 'slots', n: increment(1), at: serverTimestamp(),
        }, { merge: true });
        return 'allowed';
      } catch { return 'denied'; }
    };
    await seed('gamePlays', idFor(PLAYER, DAY, 'slots'),
      { uid: PLAYER, day: DAY, game: 'slots', n: 499, at: null });
    expect(await bumpMerged(as(PLAYER)), 'the 500th open was refused').toBe('allowed');
    expect(await bumpMerged(as(PLAYER)),
      'the rule cannot see through an increment, so the per-day ceiling is a '
      + 'ceiling in name only').toBe('denied');
  });
});


/**
 * ── THE FOUR HOLES A SECURITY SWEEP FOUND ───────────────────────────────────
 *
 * "Are we able to do some security checks now throughout the app?"
 *
 * Every payout clause in this file turned out to be sound: each pairs a
 * per-write ceiling with a server-stamped cooldown or a server-day ledger, and
 * none could be compounded. What was NOT sound was the state those clauses
 * measure against. Every bound in this file is computed from `before`, and two
 * separate paths let an attacker choose what `before` was.
 *
 * These are written as the exploit, not as the rule, so that they keep failing
 * if the rule is ever rewritten in a way that happens to re-open the same door
 * by another route.
 */
describe('the admin gate', () => {
  const asEmail = (uid, email, verified) => env.authenticatedContext(uid, {
    email, email_verified: verified,
  }).firestore();

  it('REFUSES AN UNVERIFIED ADMIN EMAIL', async () => {
    /**
     * The worst hole this app has had, and one line.
     *
     * isAdminEmail() trusted `request.auth.token.email` with no
     * email_verified check, and Firebase puts that claim in the token the
     * instant an account is registered — verification is never required for it
     * to appear. Email/Password sign-up is enabled (CreateAccount.jsx), so
     * anyone could register the address, get a token claiming it, and inherit
     * `allow write: if isAdminEmail()` on users/{uid}: arbitrary balances for
     * any account, plus read of coinLog, clientErrors, photoReports and every
     * player's play history.
     */
    const db = asEmail('attacker', ADMIN_EMAIL, false);
    let out;
    try { await setDoc(doc(db, 'users', OTHER), { coins: 999999999 }, { merge: true }); out = 'allowed'; }
    catch { out = 'denied'; }
    expect(out, 'an UNVERIFIED token claiming the admin address has admin powers')
      .toBe('denied');
  });

  it('REFUSES A PLACEHOLDER ADDRESS NOBODY IN THIS FAMILY OWNS', async () => {
    /**
     * 'admin@gmail.com' sat in the list beside the real one. It is a
     * placeholder that is almost certainly not registered in this project, so
     * it was not the owner's account — it was an unclaimed account, and
     * whoever registered it first became an admin of this app.
     */
    for (const verified of [true, false]) {
      const db = asEmail('squatter', 'admin@gmail.com', verified);
      let out;
      try { await setDoc(doc(db, 'users', OTHER), { coins: 5 }, { merge: true }); out = 'allowed'; }
      catch { out = 'denied'; }
      expect(out, `admin@gmail.com (verified=${verified}) is still an admin`).toBe('denied');
    }
  });

  it('still lets the real admin in', async () => {
    // The other half. A gate that denies everybody is not a fix.
    const db = asEmail('owner', ADMIN_EMAIL, true);
    let out;
    try { await setDoc(doc(db, 'users', OTHER), { coins: 5 }, { merge: true }); out = 'allowed'; }
    catch { out = 'denied'; }
    expect(out, 'the owner locked themselves out').toBe('allowed');
  });
});

/**
 * ── THE EASTER EGG'S ONE-SHOT ───────────────────────────────────────────────
 *
 * Eighteen taps across three screens pay 10,000,000,000 coins — four hundred
 * times the grand jackpot, ten thousand times the daily gambling cap, and an
 * order of magnitude past anything else that can be won in the game. The taps protect nothing: they are in
 * the bundle, which is on every phone.
 *
 * The entire bound is `eggFoundAt`. The claimEasterEgg Cloud Function reads it
 * in a transaction and refuses a second claim, and the only reason that holds
 * is that a client cannot touch the field. It is on protectedUserFields(), so
 * the plain profile-edit clause at the end of the dispatcher — the one that
 * allows anything NOT on that list — refuses it.
 *
 * If the name ever falls off that list, a player clears the stamp and claims
 * another ten billion, and another. These are the cases that would notice.
 */
describe('the easter egg stamp', () => {
  const stamped = () => seed('users', PLAYER, { coins: 500, eggFoundAt: new Date() });

  it('CANNOT BE CLEARED BY ITS OWNER, which is the whole bound', async () => {
    // Sabotage: take 'eggFoundAt' out of protectedUserFields() and both of
    // these come back allowed — and the egg pays for ever.
    await stamped();
    expect(await attempt(as(PLAYER), 'users', PLAYER, { eggFoundAt: deleteField() }))
      .toBe('denied');
    expect(await attempt(as(PLAYER), 'users', PLAYER, { eggFoundAt: null }))
      .toBe('denied');
  });

  it('cannot be set by its owner either', async () => {
    // The other direction is harmless to the economy — it only locks somebody
    // out of their own prize — but a field a client may write at all is one
    // the function's read cannot be trusted against.
    await seed('users', PLAYER, { coins: 500 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, { eggFoundAt: new Date() }))
      .toBe('denied');
  });

  it('cannot be cleared by ANOTHER player', async () => {
    await stamped();
    expect(await attempt(as(OTHER), 'users', PLAYER, { eggFoundAt: deleteField() }))
      .toBe('denied');
  });

  it('AND THE COINS CANNOT BE TAKEN ALONGSIDE IT', async () => {
    // The shape a forger would actually send: pay myself the prize and stamp
    // it, in one write, the way the function does. No clause admits it.
    await seed('users', PLAYER, { coins: 500 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(1000000000), eggFoundAt: new Date(),
    })).toBe('denied');
    expect(await attempt(as(PLAYER), 'users', PLAYER, { coins: increment(1000000000) }))
      .toBe('denied');
  });

  it('IS CLEARABLE BY AN ADMIN, which is the reset button', async () => {
    // The control. Every case above would pass against a build where nothing
    // could write the field at all — including the Settings button that is
    // supposed to hand somebody another go.
    await stamped();
    expect(await attempt(as('admin', ADMIN_EMAIL), 'users', PLAYER,
      { eggFoundAt: deleteField() })).toBe('allowed');
  });

  it('and an ordinary profile edit still goes through', async () => {
    // The clause this rides on is the plain profile edit, and adding a name to
    // protectedUserFields() lengthens the list every one of those is measured
    // against. If that had broken, renaming yourself would stop working.
    await stamped();
    expect(await attempt(as(PLAYER), 'users', PLAYER, { displayName: 'Renamed' }))
      .toBe('allowed');
  });
});

describe('creating your own user document', () => {
  /**
   * ── A NEW DOCUMENT IS NOT A LOOPHOLE ────────────────────────────────────
   *
   * `allow create` pinned coins, winStreak and longestWinStreak, and left the
   * other ~85 names on protectedUserFields() free. Those fields are what every
   * payout clause measures against, and `allow delete` lets a player remove
   * their own document — so "delete and re-create" was a way to choose the
   * starting state that every bound in this file is computed from.
   *
   * Each case below is a separate faucet that opened from that one gap.
   */
  const create = async (db, uid, data) => {
    try { await setDoc(doc(db, 'users', uid), data); return 'allowed'; }
    catch { return 'denied'; }
  };
  const base = { coins: 100, winStreak: 0, longestWinStreak: 0 };

  it('REFUSES A SEEDED FREE-BOX STOCK', async () => {
    // isValidFreeBoxOpen bounds one open to 50,000 coins and never checks the
    // remaining stock — the <= 5 ceiling lives only on the claim path. A
    // million free boxes is 50,000 coins every three seconds, for ever.
    expect(await create(as(PLAYER), PLAYER,
      { ...base, freeBoxes: { loot_legendary: 1000000 }, lootOpens: 0 }))
      .toBe('denied');
  });

  it('REFUSES A SEEDED GAMBLING LEDGER', async () => {
    // gambleLedgerOk takes the prior day's net from the document. Seeded at
    // -1e9, the 1,000,000-a-day casino cap becomes 1,001,000,000 a day.
    expect(await create(as(PLAYER), PLAYER,
      { ...base, gambDay: '2026-09-01', gambNet: -1000000000 })).toBe('denied');
  });

  it('REFUSES A BACKDATED PLACEMENT WATERMARK', async () => {
    // The watermark must strictly advance, and it does. But starting it at
    // 1970 means twenty thousand days of prizes are still owed, at up to
    // 70,000 coins a write.
    expect(await create(as(PLAYER), PLAYER,
      { ...base, golfPlacementsThrough: '1970-01-01', plNet: -1000000000 }))
      .toBe('denied');
  });

  it('REFUSES A SEEDED INVENTORY', async () => {
    // Includes the items deliberately absent from shopItemPrices() so they
    // cannot be bought at any price — which could then be listed on the
    // marketplace and sold to real players for real coins.
    expect(await create(as(PLAYER), PLAYER,
      { ...base, inventory: ['frame_eternal', 'banner_darkmatter'] })).toBe('denied');
  });

  it('REFUSES A SEEDED PROFILE PHOTO, which is the moderation bypass', async () => {
    /**
     * Ranked above the coin faucets, given who plays this.
     *
     * photoURL is refused to the client so that setProfilePhoto — a Cloud
     * Function running SafeSearch, which fails closed — is the only way a
     * picture reaches a profile. That refusal was on UPDATE only. A throwaway
     * account could put an unmoderated image beside a name in room chat, DMs,
     * lobbies and every leaderboard in the game.
     */
    expect(await create(as(PLAYER), PLAYER,
      { ...base, photoURL: 'data:image/png;base64,AAAA' })).toBe('denied');
  });

  it('REFUSES A SEEDED BONUS STREAK', async () => {
    // Skips the nine-day ladder to its top rung on a day-old account.
    expect(await create(as(PLAYER), PLAYER, { ...base, bonusStreak: 8 })).toBe('denied');
  });

  it('REFUSES A SEEDED AUDIT BASELINE, which is the detection control', async () => {
    // protectedUserFields' own comment: "a player who could move their own
    // would be able to declare any balance correct".
    expect(await create(as(PLAYER), PLAYER, { ...base, auditBase: 99999999 })).toBe('denied');
  });

  it('REFUSES A GUEST DECLARING THEMSELVES NOT A GUEST', async () => {
    const guest = env.authenticatedContext(PLAYER, {
      email: `${PLAYER}@example.com`,
      firebase: { sign_in_provider: 'anonymous' },
    }).firestore();
    expect(await create(guest, PLAYER, { ...base, guest: false })).toBe('denied');
  });

  it('STILL LETS A REAL FIRST WRITE THROUGH', async () => {
    /**
     * The half that matters more than any of the above: this must not break
     * signing up. These are the three writes the app actually makes first —
     * ensureUserDoc's {coins:100}, syncDisplayName's {displayName, coins:100},
     * and syncGuestFlag's {guest:true} from an anonymous session.
     */
    expect(await create(as(PLAYER), PLAYER, { coins: 100 }),
      'a new player cannot create their own profile').toBe('allowed');
    expect(await create(as(OTHER), OTHER, { displayName: 'Bo', coins: 100 }))
      .toBe('allowed');
    const guest = env.authenticatedContext('anon1', {
      email: 'anon1@example.com',
      firebase: { sign_in_provider: 'anonymous' },
    }).firestore();
    expect(await create(guest, 'anon1', { guest: true }),
      'a guest session cannot stamp itself as a guest').toBe('allowed');
  });
});

describe('unsolicited direct messages', () => {
  it('REFUSES A THREAD OPENED OFF YOUR OWN FRIEND LIST', async () => {
    /**
     * The cross-user half of this was fixed and the note recording it is still
     * in the rules: "writing your OWN list to name a stranger satisfied the
     * dmThreads precondition and forced an unsolicited DM thread on them".
     * Only the half that writes SOMEBODY ELSE'S list was closed.
     *
     * dmThreads create checked the writer's own friendUids — a field the
     * writer may set freely — so the precondition was one the attacker
     * supplied. Victim uids are enumerable: the users list read is open and
     * documented as accepted, and so is friendCodes.
     */
    await seed('users', PLAYER, { friendUids: [] });
    await seed('users', OTHER, { friendUids: [] });
    const db = as(PLAYER);
    // Step one: name the stranger on your own list. This is allowed and is
    // meant to be — it is your list.
    try { await updateDoc(doc(db, 'users', PLAYER), { friendUids: [OTHER] }); } catch { /* fine */ }
    let out;
    try {
      await setDoc(doc(db, 'dmThreads', `${PLAYER}_${OTHER}`), { uids: [PLAYER, OTHER] });
      out = 'allowed';
    } catch { out = 'denied'; }
    expect(out, 'anybody can force a DM thread on any player they can name')
      .toBe('denied');
  });

  it('still opens a thread when the OTHER person has you as a friend', async () => {
    await seed('users', PLAYER, { friendUids: [OTHER] });
    await seed('users', OTHER, { friendUids: [PLAYER] });
    let out;
    try {
      await setDoc(doc(as(PLAYER), 'dmThreads', `${PLAYER}_${OTHER}`), { uids: [PLAYER, OTHER] });
      out = 'allowed';
    } catch { out = 'denied'; }
    expect(out, 'real friends can no longer message each other').toBe('allowed');
  });
});

describe('warfare base shields', () => {
  it('REFUSES A SHIELD SET ON A FRESHLY CREATED BASE', async () => {
    /**
     * `allow update` pins shieldUntil to its previous value precisely so
     * nobody can self-serve immunity. `allow delete` is owner-allowed and
     * `allow create` only checked the vault — so delete-and-recreate handed
     * out a thousand-year shield and took the player out of the raid pool for
     * good while leaving them free to raid everybody else.
     */
    let out;
    try {
      await setDoc(doc(as(PLAYER), 'bases', PLAYER),
        { vault: 0, shieldUntil: new Date('3000-01-01') });
      out = 'allowed';
    } catch { out = 'denied'; }
    expect(out, 'a player can make themselves permanently unraidable').toBe('denied');
  });

  it('still lets an ordinary base be created', async () => {
    let out;
    try { await setDoc(doc(as(OTHER), 'bases', OTHER), { vault: 0 }); out = 'allowed'; }
    catch { out = 'denied'; }
    expect(out, 'nobody can start a base at all').toBe('allowed');
  });
});


/**
 * ── THE THANK-YOU BOXES ─────────────────────────────────────────────────────
 *
 * "When you have logged on 7 times (7 different days) then you get a mythic
 * box. Then it resets and goes again", plus an eternal box at 21 days.
 *
 * This is a FAUCET, so the rule is the control and the client is advice. The
 * two things that must hold are that a day cannot be conjured and that a box
 * cannot be claimed twice — everything below is one of those two.
 */
describe('the login-day counter', () => {
  const put = async (db, uid, data) => {
    try { await updateDoc(doc(db, 'users', uid), data); return 'allowed'; }
    catch { return 'denied'; }
  };
  const seedUser = (over = {}) => seed('users', PLAYER, {
    coins: 100, winStreak: 0, longestWinStreak: 0, lifeDays: 0,
    mythicDaysThrough: 0, eternalDaysThrough: 0, freeBoxes: {}, ...over,
  });

  it('credits the first day', async () => {
    await seedUser();
    expect(await put(as(PLAYER), PLAYER,
      { lifeDays: 1, lifeDayAt: serverTimestamp(), lifeDayKey: '2026-09-02' }))
      .toBe('allowed');
  });

  it('REFUSES A SECOND DAY INSIDE THE COOLDOWN', async () => {
    // The whole bound. Without it a script credits 365 days in a second and
    // walks away with fifty mythic boxes.
    await seedUser({ lifeDays: 1, lifeDayAt: new Date() });
    expect(await put(as(PLAYER), PLAYER, { lifeDays: 2, lifeDayAt: serverTimestamp() }),
      'a day can be credited immediately after the last one').toBe('denied');
  });

  it('credits a day once the cooldown has passed', async () => {
    await seedUser({ lifeDays: 4, lifeDayAt: new Date(Date.now() - 21 * 3600 * 1000),
      lifeDayKey: '2026-09-01' });
    expect(await put(as(PLAYER), PLAYER,
      { lifeDays: 5, lifeDayAt: serverTimestamp(), lifeDayKey: '2026-09-02' }))
      .toBe('allowed');
  });

  it('REFUSES A JUMP OF MORE THAN ONE DAY', async () => {
    await seedUser({ lifeDays: 1, lifeDayAt: new Date(Date.now() - 48 * 3600 * 1000) });
    expect(await put(as(PLAYER), PLAYER, { lifeDays: 99, lifeDayAt: serverTimestamp() }))
      .toBe('denied');
    expect(await put(as(PLAYER), PLAYER, { lifeDays: 3, lifeDayAt: serverTimestamp() }))
      .toBe('denied');
  });

  it('REFUSES A CLIENT-CHOSEN TIMESTAMP', async () => {
    /**
     * The reason the stamp is pinned to request.time and not merely compared
     * against the previous one. Backdating what gets WRITTEN is how a client
     * makes the next write look like it came a day later: credit a day, stamp
     * it 48 hours ago, and the cooldown is already satisfied for the one after.
     *
     * ── THIS TEST WAS VACUOUS AS FIRST WRITTEN AND THAT IS THE WHOLE NOTE ───
     *
     * It seeded lifeDayAt at NOW, so the write was already inside the 20-hour
     * cooldown and was denied by that — with `request.time == after.lifeDayAt`
     * deleted, it still passed. It proved the cooldown twice and the pin not at
     * all. The seed has to CLEAR the cooldown so the pin is the only thing left
     * standing between the write and an "allowed".
     */
    await seedUser({ lifeDays: 1, lifeDayAt: new Date(Date.now() - 48 * 3600 * 1000),
      lifeDayKey: '2026-09-01' });
    const key = { lifeDayKey: '2026-09-02' };
    expect(await put(as(PLAYER), PLAYER,
      { lifeDays: 2, lifeDayAt: new Date(Date.now() - 48 * 3600 * 1000), ...key }),
      'a backdated stamp was written, so tomorrow\'s day is already due').toBe('denied');
    expect(await put(as(PLAYER), PLAYER,
      { lifeDays: 2, lifeDayAt: new Date(Date.now() + 48 * 3600 * 1000), ...key }),
      'a client-chosen stamp reached the document').toBe('denied');
    // And the control: the SAME write with a server stamp is allowed, so the
    // two above are failing on the stamp and not on the seed.
    expect(await put(as(PLAYER), PLAYER,
      { lifeDays: 2, lifeDayAt: serverTimestamp(), ...key })).toBe('allowed');
  });

  it('REFUSES A SECOND DAY ON THE SAME DAY KEY', async () => {
    /**
     * The client sends the Central date it counted for. A string the client
     * chooses is not a control on its own — the cooldown above bounds the rate
     * — but requiring it to CHANGE can only ever make this stricter, and it is
     * what makes "once per calendar day" the same promise on the server as on
     * the screen.
     */
    await seedUser({ lifeDays: 4, lifeDayAt: new Date(Date.now() - 48 * 3600 * 1000),
      lifeDayKey: '2026-09-02' });
    expect(await put(as(PLAYER), PLAYER, {
      lifeDays: 5, lifeDayAt: serverTimestamp(), lifeDayKey: '2026-09-02',
    }), 'a day already counted was counted again').toBe('denied');
    // And the same write with tomorrow's key is fine.
    expect(await put(as(PLAYER), PLAYER, {
      lifeDays: 5, lifeDayAt: serverTimestamp(), lifeDayKey: '2026-09-03',
    })).toBe('allowed');
  });

  it('THE ADMIN IS BOUND BY THE COOLDOWN NOW, LIKE EVERYONE ELSE', async () => {
    /**
     * The root cause of five rounds of "the thank-you counter went up again",
     * and the reason every one of those fixes was client-side.
     *
     * users/{uid} carried `allow write: if isAdminEmail()` — unconditional, and
     * evaluated FIRST, so for the owner's account the whole write was answered
     * before isValidLoginDay ever ran. Seven opens were seven days and paid a
     * Mythic box, while every ordinary player was correctly stuck on one. Each
     * round then found a real client bug, fixed it, and the count kept
     * climbing, because the client was the only thing checking.
     *
     * The report that ended it names the shape exactly: "if I log onto a
     * different computer, and then log onto my phone, it increases the total."
     * The per-device latch is localStorage, a second machine has its own, and
     * behind it there was nothing but advice.
     *
     * So the bypass now carves out any write touching `lifeDayAt` — the one
     * field only a credit writes — and that write falls through to the ordinary
     * dispatcher instead.
     */
    const ADMIN_UID = 'owner1';
    const admin = () => env.authenticatedContext(ADMIN_UID,
      { email: ADMIN_EMAIL, email_verified: true }).firestore();

    // Credited an hour ago. Nowhere near the 20-hour gap.
    await seed('users', ADMIN_UID, {
      coins: 100, lifeDays: 4,
      lifeDayAt: new Date(Date.now() - 1 * 3600 * 1000), lifeDayKey: '2026-09-03',
    });
    expect(await put(admin(), ADMIN_UID, {
      lifeDays: 5, lifeDayAt: serverTimestamp(), lifeDayKey: '2026-09-03',
    }), 'the owner can still credit a second day inside the cooldown — this is '
      + 'the bug the last five rounds were chasing in the client')
      .toBe('denied');

    // The SAME write from a second device, which is what was reported: a fresh
    // localStorage means no latch, so nothing client-side stops it. The rule
    // has to, and the day key being reused is the second reason it does.
    expect(await put(admin(), ADMIN_UID, {
      lifeDays: 5, lifeDayAt: serverTimestamp(), lifeDayKey: '2026-09-04',
    }), 'a new day key is not enough on its own — the 20-hour gap still applies')
      .toBe('denied');
  });

  it('and can still credit an honest day once the gap is clear', async () => {
    // The other side of the boundary. A rule that refused the owner outright
    // would be a different bug with the same symptom, and this card is the one
    // place the owner would not notice for a week.
    const ADMIN_UID = 'owner2';
    const admin = env.authenticatedContext(ADMIN_UID,
      { email: ADMIN_EMAIL, email_verified: true }).firestore();
    await seed('users', ADMIN_UID, {
      coins: 100, lifeDays: 4,
      lifeDayAt: new Date(Date.now() - 48 * 3600 * 1000), lifeDayKey: '2026-09-01',
    });
    expect(await put(admin, ADMIN_UID, {
      lifeDays: 5, lifeDayAt: serverTimestamp(), lifeDayKey: '2026-09-03',
    })).toBe('allowed');
  });

  it('KEEPS EVERY OTHER ADMIN POWER, which the carve-out must not touch', async () => {
    /**
     * The bypass is how every admin tool in this app works — coin grants,
     * renames, bonus resets, and the day-count repair in Settings. Narrowing it
     * by one field is only safe if the rest is provably untouched, and the
     * failure mode is not subtle: the owner loses their own admin panel.
     *
     * The repair is the one to watch. It writes `lifeDays` and NOTHING else, on
     * purpose, and it must keep going through the bypass — it exists to correct
     * a count inflated during the years this rule did not apply.
     */
    const ADMIN_UID = 'owner3';
    const admin = () => env.authenticatedContext(ADMIN_UID,
      { email: ADMIN_EMAIL, email_verified: true }).firestore();
    await seed('users', ADMIN_UID, {
      coins: 100, lifeDays: 22, lifeDayAt: new Date(), lifeDayKey: '2026-09-03',
    });

    expect(await put(admin(), ADMIN_UID, { lifeDays: 15 }),
      'the day-count repair in Settings is refused — it writes lifeDays alone '
      + 'and must still reach the bypass').toBe('allowed');
    expect(await put(admin(), ADMIN_UID, { coins: 999999 }),
      'admin coin grants are refused').toBe('allowed');
    expect(await put(admin(), ADMIN_UID, { displayName: 'Renamed' }),
      'admin renames are refused').toBe('allowed');
  });

  it('and an ordinary player still cannot touch somebody else', async () => {
    // The carve-out splits `allow write` into create/delete plus a narrowed
    // update. Splitting an allow statement is exactly where a stray grant gets
    // introduced, so the plainest possible check that it did not.
    await seed('users', 'victim', { coins: 100 });
    expect(await put(as(PLAYER), 'victim', { coins: 999999 })).toBe('denied');
  });

  it('REFUSES A DAY THAT ALSO PAYS COINS', async () => {
    // An OUTCOME assertion, and worth saying which control produces it: not
    // anything inside isValidLoginDay, but the clause's own
    // `affected.hasOnly(['lifeDays', 'lifeDayAt'])`, which stops a write
    // carrying `coins` from ever reaching the validator. Stated here because
    // the obvious "fix" if this ever fails is to add a coins clause to the
    // validator, and that would be adding an expression to answer a question
    // hasOnly has already answered.
    await seedUser({ lifeDays: 1, lifeDayAt: new Date(Date.now() - 48 * 3600 * 1000) });
    expect(await put(as(PLAYER), PLAYER,
      { lifeDays: 2, lifeDayAt: serverTimestamp(), coins: 999999 })).toBe('denied');
  });
});

describe('claiming a thank-you box', () => {
  const put = async (db, uid, data) => {
    try { await updateDoc(doc(db, 'users', uid), data); return 'allowed'; }
    catch { return 'denied'; }
  };
  const seedUser = (over = {}) => seed('users', PLAYER, {
    coins: 100, winStreak: 0, longestWinStreak: 0, lifeDays: 0,
    mythicDaysThrough: 0, eternalDaysThrough: 0, freeBoxes: {}, ...over,
  });

  it('pays a mythic box on the seventh day', async () => {
    await seedUser({ lifeDays: 7 });
    expect(await put(as(PLAYER), PLAYER,
      { mythicDaysThrough: 7, 'freeBoxes.loot_mythic': 1 })).toBe('allowed');
  });

  it('REFUSES A CLAIM BEFORE THE DAYS ARE THERE', async () => {
    await seedUser({ lifeDays: 6 });
    expect(await put(as(PLAYER), PLAYER,
      { mythicDaysThrough: 7, 'freeBoxes.loot_mythic': 1 }),
      'a box can be claimed on day six').toBe('denied');
  });

  it('[sweep] REFUSES A CLAIM THAT ALSO STOCKS ANOTHER SHELF', async () => {
    // The clause checked its own box's count and nothing about the other
    // four keys, so a seventh-day Mythic claim could carry
    // `loot_eternal: 999` with it. Found by the security sweep.
    await seedUser({ lifeDays: 7 });
    expect(await put(as(PLAYER), PLAYER,
      { mythicDaysThrough: 7, 'freeBoxes.loot_mythic': 1, 'freeBoxes.loot_eternal': 999 })).toBe('denied');
    expect(await put(as(PLAYER), PLAYER,
      { mythicDaysThrough: 7, 'freeBoxes.loot_mythic': 1, 'freeBoxes.loot_legendary': 5 })).toBe('denied');
  });

  it('REFUSES THE SAME BOX TWICE', async () => {
    // The watermark is what makes a box payable exactly once. A second claim
    // at the same day count has no days left behind it.
    await seedUser({ lifeDays: 7, mythicDaysThrough: 7, freeBoxes: { loot_mythic: 1 } });
    expect(await put(as(PLAYER), PLAYER,
      { mythicDaysThrough: 14, 'freeBoxes.loot_mythic': 2 })).toBe('denied');
  });

  it('REFUSES A WATERMARK THAT MOVES BY ANYTHING BUT THE LADDER', async () => {
    // Moving it by one and banking a box each time is seven boxes a week.
    await seedUser({ lifeDays: 21 });
    expect(await put(as(PLAYER), PLAYER,
      { mythicDaysThrough: 1, 'freeBoxes.loot_mythic': 1 })).toBe('denied');
    expect(await put(as(PLAYER), PLAYER,
      { mythicDaysThrough: 21, 'freeBoxes.loot_mythic': 1 })).toBe('denied');
  });

  it('REFUSES MORE THAN ONE BOX PER CLAIM', async () => {
    await seedUser({ lifeDays: 21 });
    expect(await put(as(PLAYER), PLAYER,
      { mythicDaysThrough: 7, 'freeBoxes.loot_mythic': 3 })).toBe('denied');
  });

  it('REFUSES A CLAIM THAT ALSO CREDITS A DAY', async () => {
    // Otherwise the two clauses compose into a loop: claim, gain a day, claim.
    //
    // Enforced by `affected.hasOnly(['mythicDaysThrough', 'freeBoxes'])` rather
    // than by isValidLoginBoxClaim. The validator DID check it, until deleting
    // that check failed nothing — hasOnly refuses the write before the
    // validator runs. Left as an outcome assertion so widening hasOnly later
    // cannot open the loop silently.
    await seedUser({ lifeDays: 7 });
    expect(await put(as(PLAYER), PLAYER,
      { mythicDaysThrough: 7, 'freeBoxes.loot_mythic': 1, lifeDays: 8 })).toBe('denied');
  });

  it('REFUSES A CLAIM THAT ALSO PAYS COINS', async () => {
    // Same shape as the one above: hasOnly is the control, this is the outcome.
    await seedUser({ lifeDays: 7 });
    expect(await put(as(PLAYER), PLAYER,
      { mythicDaysThrough: 7, 'freeBoxes.loot_mythic': 1, coins: 500000 })).toBe('denied');
  });

  it('REFUSES A MYTHIC WATERMARK BUYING AN ETERNAL BOX', async () => {
    // The cheap ladder must not pay the dear box.
    await seedUser({ lifeDays: 21 });
    expect(await put(as(PLAYER), PLAYER,
      { mythicDaysThrough: 7, 'freeBoxes.loot_eternal': 1 })).toBe('denied');
  });

  it('pays the eternal box at twenty-one days, on its own watermark', async () => {
    await seedUser({ lifeDays: 21, mythicDaysThrough: 21 });
    expect(await put(as(PLAYER), PLAYER,
      { eternalDaysThrough: 21, 'freeBoxes.loot_eternal': 1 })).toBe('allowed');
  });

  it('REFUSES THE ETERNAL BOX AT SEVEN DAYS', async () => {
    await seedUser({ lifeDays: 7 });
    expect(await put(as(PLAYER), PLAYER,
      { eternalDaysThrough: 21, 'freeBoxes.loot_eternal': 1 })).toBe('denied');
  });

  it('LETS A RETURNING PLAYER CLAIM BOTH BOXES THEY BANKED', async () => {
    // Fifteen days away is two mythic boxes earned. Advancing by seven each
    // time is what hands over the second one rather than swallowing it.
    await seedUser({ lifeDays: 15 });
    expect(await put(as(PLAYER), PLAYER,
      { mythicDaysThrough: 7, 'freeBoxes.loot_mythic': 1 })).toBe('allowed');
    expect(await put(as(PLAYER), PLAYER,
      { mythicDaysThrough: 14, 'freeBoxes.loot_mythic': 2 })).toBe('allowed');
  });
});

describe('opening a big free box', () => {
  const seedUser = (over = {}) => seed('users', PLAYER, {
    coins: 100, winStreak: 0, longestWinStreak: 0, lootOpens: 0,
    inventory: [], freeBoxes: {}, ...over,
  });
  const open = async (data) => {
    try { await updateDoc(doc(as(PLAYER), 'users', PLAYER), data); return 'allowed'; }
    catch { return 'denied'; }
  };

  it('LETS A MYTHIC FREE BOX ACTUALLY BE OPENED', async () => {
    /**
     * The gap that would have made the whole feature a dud. isValidFreeBoxOpen
     * knew about three box ids, so a granted Mythic box counted as zero spent
     * and the open was simply refused — a reward the player could look at and
     * never use.
     */
    await seedUser({ freeBoxes: { loot_mythic: 1 } });
    // 250,000 is the Mythic PRICE, which is the most a free open can pay: the
    // only coins a free open moves are a duplicate refund, and that is
    // min(item.price, tier.price). Not the tier's 1,200,000 `max` — that is
    // what an ITEM out of the box can be worth, and an item arrives in the
    // inventory rather than as coins.
    expect(await open({
      coins: 100 + 250000, lootOpens: 1, lootLastOpenAt: serverTimestamp(),
      'freeBoxes.loot_mythic': 0,
    })).toBe('allowed');
  });

  it('KEEPS THE CEILING PER TIER, so a cheap box cannot pay a dear price', async () => {
    // A blanket ceiling raised to three million would throw away the 50,000
    // bound on every other free box to make room for this feature.
    await seedUser({ freeBoxes: { loot_uncommon: 1 } });
    expect(await open({
      coins: 100 + 900000, lootOpens: 1, lootLastOpenAt: serverTimestamp(),
      'freeBoxes.loot_uncommon': 0,
    }), 'an uncommon free box paid nine hundred thousand').toBe('denied');
    // And the 50,000 bound that was there before this feature is still exactly
    // where it was — one coin over is refused.
    await seedUser({ freeBoxes: { loot_uncommon: 1 } });
    expect(await open({
      coins: 100 + 50001, lootOpens: 1, lootLastOpenAt: serverTimestamp(),
      'freeBoxes.loot_uncommon': 0,
    }), 'the pre-existing 50,000 ceiling moved').toBe('denied');
  });

  it('bounds the mythic box at its own price', async () => {
    // One coin over. A ceiling that is merely "big" is not a bound, and the
    // interesting failure is always at the edge — 2,500,000 would be refused by
    // a rule that had thrown the bound away entirely and kept the Eternal one.
    await seedUser({ freeBoxes: { loot_mythic: 1 } });
    expect(await open({
      coins: 100 + 250001, lootOpens: 1, lootLastOpenAt: serverTimestamp(),
      'freeBoxes.loot_mythic': 0,
    }), 'a mythic box paid more than a mythic box costs').toBe('denied');
  });

  it('lets the eternal box pay its own, larger price', async () => {
    // The other side of the per-tier ceiling: 1,500,000 is refused for a Mythic
    // box and allowed for an Eternal one, which is the whole point of picking
    // the ceiling by the box that was spent.
    await seedUser({ freeBoxes: { loot_eternal: 1, loot_mythic: 1 } });
    expect(await open({
      coins: 100 + 1500000, lootOpens: 1, lootLastOpenAt: serverTimestamp(),
      'freeBoxes.loot_eternal': 0,
    })).toBe('allowed');
    await seedUser({ freeBoxes: { loot_mythic: 1 } });
    expect(await open({
      coins: 100 + 1500000, lootOpens: 1, lootLastOpenAt: serverTimestamp(),
      'freeBoxes.loot_mythic': 0,
    }), 'a mythic box paid an eternal price').toBe('denied');
  });

  it('REFUSES AN OPEN THAT SPENDS NO BOX', async () => {
    await seedUser({ freeBoxes: { loot_mythic: 2 } });
    expect(await open({
      coins: 100 + 250000, lootOpens: 1, lootLastOpenAt: serverTimestamp(),
    })).toBe('denied');
  });
});



/**
 * ── SELLING AN ITEM BACK FOR HALF ───────────────────────────────────────────
 *
 * "Make it so that you can sell items back to the shop for 50%."
 *
 * The refund is read out of the same price table a purchase is checked
 * against, so the two can never disagree. What can go wrong is all about the
 * ARITHMETIC and about what a resell is allowed to touch on the way past.
 */
/**
 * ── SMUGGLING ITEMS INTO A PURCHASE ─────────────────────────────────────────
 *
 * `isValidShopPurchase` was missing `newInv.hasAll(oldInv)`, which all nine of
 * its sibling inventory clauses have. It checked that the array GREW BY ONE
 * and that the LAST entry was a real priced item that had been paid for, and
 * said nothing whatever about the other entries — so a perfectly legal
 * 250-coin purchase could rewrite the array on the way past and carry any id
 * in the game with it. No cooldown, no counter, no forged shape.
 *
 * It minted 4,973,750 coins in twenty writes against this emulator, and the
 * coins were not the worst of it: the same write granted a 1-of-1 tag with no
 * claim doc in `shopTags`, which is two players wearing one name.
 *
 * It is older than the deep end and the deep end did not cause it. It was
 * found by handing the deep end's threat model to a review pass, which replied
 * that the forged loot open the whole model was built on is not even needed.
 *
 * docs/firestore-rules-notes.md#smuggling-items-into-a-purchase.
 */
describe('buying an item from the shop', () => {
  const put = async (db, data) => {
    try { await updateDoc(doc(db, 'users', PLAYER), data); return 'allowed'; }
    catch { return 'denied'; }
  };
  // 250 and 5,000. Two cheap items, so "bought one, kept the rest" can be
  // asked without the price doing any of the work.
  const CHEAP = ['cards_turtle', 250];

  it('BUYS ONE THING AND KEEPS WHAT WAS ALREADY THERE', async () => {
    // The control. Everything below is a refusal, and a refusal proves nothing
    // if the honest write is refused too.
    await seed('users', PLAYER, {
      coins: 100000, inventory: ['cards_shark'], equipped: {} });
    expect(await put(as(PLAYER), {
      coins: 100000 - CHEAP[1], inventory: ['cards_shark', CHEAP[0]],
    }), 'an ordinary purchase is refused').toBe('allowed');
  });

  it('REFUSES A PURCHASE THAT REWRITES THE REST OF THE INVENTORY', async () => {
    /**
     * The hole itself, in the exact shape that worked: pay for the 250-coin
     * item, and replace the entry that was already there with something else.
     * The array still grows by one and the last entry is still honestly paid
     * for, which is all the clause used to ask.
     *
     * Sabotage: delete `newInv.hasAll(oldInv)` and every one of these flips to
     * 'allowed'.
     */
    for (const smuggled of [
      'frame_millionaire',  // 1,000,000, and sellable — this is the faucet
      'frame_infinity',     // 1,500,000,000, the deep end
      'frame_eternal',      // the God set, which no price table sells at all
      'tag_goat',           // a 1-of-1 tag, with no claim doc in shopTags
      'retry_daily_golf',   // a free retry token
    ]) {
      await seed('users', PLAYER, {
        coins: 100000, inventory: ['cards_shark'], equipped: {} });
      expect(await put(as(PLAYER), {
        coins: 100000 - CHEAP[1], inventory: [smuggled, CHEAP[0]],
      }), `${smuggled} was smuggled in on a ${CHEAP[1]}-coin purchase`)
        .toBe('denied');
    }
  });

  it('AND REFUSES ONE THAT SIMPLY DROPS SOMETHING, which is the same clause', async () => {
    // The other direction. Two held, two after, one of them new — it grows by
    // the arithmetic the old clause used and loses an item.
    await seed('users', PLAYER, {
      coins: 100000, inventory: ['cards_shark', 'frame_gold'], equipped: {} });
    expect(await put(as(PLAYER), {
      coins: 100000 - CHEAP[1], inventory: ['cards_shark', 'frame_silver', CHEAP[0]],
    }), 'a purchase swapped one owned item for another').toBe('denied');
  });

  it('REFUSES A PURCHASE THAT CANNOT BE AFFORDED', async () => {
    /**
     * The arithmetic is exact (`after.coins == before.coins - price`) and had
     * no floor under it, so a balance of nothing bought the 1,500,000,000 ring
     * and sat at -1,500,000,000. It minted nothing — the deep end cannot be
     * sold back — but a negative balance is a number every screen in the app
     * formats and none of them expects.
     *
     * Sabotage: delete `after.get('coins', 0) >= 0` and both halves of this
     * flip to 'allowed'.
     */
    await seed('users', PLAYER, { coins: 1000, inventory: [], equipped: {} });
    expect(await put(as(PLAYER), {
      coins: 1000 - 1500000000, inventory: arrayUnion('frame_infinity'),
    }), 'a 1,500,000,000 ring was bought with 1,000 coins').toBe('denied');
    // And the boundary, from both sides: exactly affordable is fine, one coin
    // short is not.
    await seed('users', PLAYER, { coins: 5000000, inventory: [], equipped: {} });
    expect(await put(as(PLAYER), {
      coins: 0, inventory: arrayUnion('banner_obsidian'),
    }), 'spending your whole balance is refused').toBe('allowed');
    await seed('users', PLAYER, { coins: 4999998, inventory: [], equipped: {} });
    expect(await put(as(PLAYER), {
      coins: -2, inventory: arrayUnion('banner_obsidian'),
    }), 'a purchase two coins short went through').toBe('denied');
  });

  it('and the smuggled item cannot be laundered through a sell-back either', async () => {
    /**
     * The second half of the faucet, kept as its own case because the two
     * clauses are independent: even if a smuggle got through, the resell is
     * what turns it into money. Seeded directly rather than smuggled, so this
     * still asks its question if the clause above ever regresses.
     */
    await seed('users', PLAYER, {
      coins: 0, inventory: ['frame_millionaire'], equipped: {} });
    expect(await put(as(PLAYER), { coins: 500000, inventory: [] }),
      'the sell-back path itself is broken, so this proves nothing')
      .toBe('allowed');
    // ...which is exactly why the deep end is capped: the same write with the
    // 1,500,000,000 ring pays 750,000,000.
    await seed('users', PLAYER, {
      coins: 0, inventory: ['frame_infinity'], equipped: {} });
    expect(await put(as(PLAYER), { coins: 750000000, inventory: [] }))
      .toBe('denied');
  });
});

/**
 * ── THE SOVEREIGN BOX ───────────────────────────────────────────────────────
 *
 * "Make it so that people can get these from boxes."
 *
 * isValidLootBoxOpen does not price the item a box grants — it cannot afford
 * to — so it names the BOX PRICES instead, as literals. A tier whose price is
 * not in that list is a box that cannot be opened at all, and the failure is a
 * PERMISSION_DENIED on a paid tap with nothing on screen to explain it. That
 * is the whole reason these cases exist: the client half of this change is
 * forty lines of catalogue and the rules half is one number.
 */
describe('opening a Sovereign box', () => {
  const put = async (db, data) => {
    try { await updateDoc(doc(db, 'users', PLAYER), data); return 'allowed'; }
    catch { return 'denied'; }
  };
  const SOVEREIGN = 25000000;

  it('TAKES THE BOX PRICE AND HANDS OVER AN ITEM', async () => {
    // Sabotage: drop `paid == 25000000` from isValidLootBoxOpen and this is
    // the only thing in the repo that notices.
    await seed('users', PLAYER, {
      coins: 100000000, inventory: [], lootOpens: 0, equipped: {} });
    expect(await put(as(PLAYER), {
      coins: 100000000 - SOVEREIGN,
      inventory: arrayUnion('banner_obsidian'),
      lootOpens: 1,
      lootLastOpenAt: serverTimestamp(),
    }), 'a Sovereign box cannot be opened at all').toBe('allowed');
  });

  it('AND REFUSES AN OPEN THAT DID NOT PAY THE BOX PRICE', async () => {
    // The box prices are the only thing standing between an open and a free
    // item, so a near miss has to be refused as flatly as nothing at all.
    for (const paid of [SOVEREIGN - 2, SOVEREIGN + 2, 1500000 + 2, 0]) {
      await seed('users', PLAYER, {
        coins: 100000000, inventory: [], lootOpens: 0, equipped: {} });
      expect(await put(as(PLAYER), {
        coins: 100000000 - paid,
        inventory: arrayUnion('banner_obsidian'),
        lootOpens: 1,
        lootLastOpenAt: serverTimestamp(),
      }), `an open was accepted for ${paid}`).toBe('denied');
    }
  });

  it('AND A DUPLICATE REFUND STILL CANNOT LEAVE YOU UP ON THE DEAL', async () => {
    /**
     * The bound that had to move with the new price. A duplicate pays back
     * min(item, box), so a Sovereign open that grants nothing nets as much as
     * -25,000,000 — which the old lower bound of -1,500,000 refused outright.
     *
     * Widening it caps a LOSS, never a gain: `dCoins <= 0` is the half that
     * matters and has not moved. This checks both.
     */
    await seed('users', PLAYER, {
      coins: 100000000, inventory: [], lootOpens: 0, equipped: {} });
    expect(await put(as(PLAYER), {
      coins: 100000000 - SOVEREIGN + 20000000,  // paid 25M, refunded 20M
      lootOpens: 1, lootLastOpenAt: serverTimestamp(),
    }), 'a Sovereign duplicate refund is refused').toBe('allowed');
    // One coin of profit is not a refund.
    await seed('users', PLAYER, {
      coins: 100000000, inventory: [], lootOpens: 0, equipped: {} });
    expect(await put(as(PLAYER), {
      coins: 100000002, lootOpens: 1, lootLastOpenAt: serverTimestamp(),
    }), 'an open paid out more than it cost').toBe('denied');
  });

  it('and it is not a box anybody can be GIVEN', async () => {
    /**
     * isValidFreeBoxOpen lists the tiers a free box may be spent on, and
     * loot_sovereign is deliberately not among them: a duplicate refunds up to
     * 25,000,000, a hundred times the largest ceiling in that clause.
     *
     * So even with a stocked counter the open is refused. The client half —
     * that nothing grants one — is held in deepEnd.test.js; this is the half
     * that holds if a client ever tries.
     */
    await seed('users', PLAYER, {
      coins: 1000, inventory: [], lootOpens: 0, equipped: {},
      freeBoxes: { loot_sovereign: 1 } });
    expect(await put(as(PLAYER), {
      'freeBoxes.loot_sovereign': 0,
      inventory: arrayUnion('banner_obsidian'),
      lootOpens: 1, lootLastOpenAt: serverTimestamp(),
    }), 'a free Sovereign box was opened').toBe('denied');
  });
});

describe('selling an item back to the shop', () => {
  const put = async (db, data) => {
    try { await updateDoc(doc(db, 'users', PLAYER), data); return 'allowed'; }
    catch { return 'denied'; }
  };
  // frame_copper is an ordinary catalogue item; its price is read from the
  // rules' own table by buying it in the first test, so nothing here hard-codes
  // a number that a re-pricing could make stale.
  const ITEM = 'frame_copper';

  it('PAYS EXACTLY HALF OF WHAT THE ITEM COSTS', async () => {
    /**
     * The whole feature in one assertion, and the reason it is written as
     * buy-then-sell rather than against a typed price: if the catalogue moves,
     * this follows it. A test that hard-coded 5,000 would keep passing while
     * the shop charged something else.
     */
    await seed('users', PLAYER, { coins: 100000, inventory: [], equipped: {} });
    expect(await put(as(PLAYER), {
      coins: increment(-10000), inventory: arrayUnion(ITEM),
    }), 'the control purchase was refused, so the price below is guesswork')
      .toBe('allowed');
    // Bought for 10,000 — so it sells for exactly 5,000, and not 4,999 or 5,001.
    await seed('users', PLAYER, { coins: 90000, inventory: [ITEM], equipped: {} });
    expect(await put(as(PLAYER), { coins: 95000, inventory: [] })).toBe('allowed');
  });

  it('PRICES THE NEW FLOOR ITEMS, one out of each enlarged map', async () => {
    /**
     * The 28 cosmetics added to unclog the Legendary, Mythic and Common boxes
     * put nine more entries into carPrices(), nine into ballPrices() and ten
     * into trailPrices(). Both halves of that need proving on a real ruleset:
     *
     * THE PRICE IS THERE. shopPrices.test.js checks the catalogue against the
     * rules text, which catches a missing entry but not a ruleset that no
     * longer compiles or evaluates. Selling one is the end-to-end version.
     *
     * THE BUDGET STILL HOLDS. Map entries are charged to Firestore's
     * 1000-expression budget — a hundred of them added to shopItemPrices() is
     * exactly what forced the animals' kit into a table of its own. A sell
     * write is the most expensive path in the dispatcher (see the note above
     * the resell group), so the three biggest maps are each exercised here
     * rather than trusting that nine more entries are free.
     */
    for (const [item, price] of [
      ['car_penumbra', 150000],   // carPrices, the dearest new entry
      ['ball_pebble', 460],       // ballPrices, the cheapest
      ['trail_wildfire', 25000],  // trailPrices, on the Legendary floor
    ]) {
      await seed('users', PLAYER, { coins: 1000000, inventory: [item], equipped: {} });
      expect(await put(as(PLAYER), { coins: 1000000 + price / 2, inventory: [] }),
        `${item} could not be sold back — its rule price is missing or the `
        + 'expression budget was crossed by the enlarged map').toBe('allowed');
      // And the same write one coin over, so the assertion above is pinning the
      // price rather than reporting that any sale at all is allowed.
      await seed('users', PLAYER, { coins: 1000000, inventory: [item], equipped: {} });
      expect(await put(as(PLAYER), { coins: 1000000 + price / 2 + 1, inventory: [] }),
        `${item} sold back for more than half`).toBe('denied');
    }
  });

  it('REFUSES A REFUND OF MORE THAN HALF', async () => {
    await seed('users', PLAYER, { coins: 90000, inventory: [ITEM], equipped: {} });
    expect(await put(as(PLAYER), { coins: 95001, inventory: [] })).toBe('denied');
    await seed('users', PLAYER, { coins: 90000, inventory: [ITEM], equipped: {} });
    expect(await put(as(PLAYER), { coins: 100000, inventory: [] }),
      'an item sold back for its full price').toBe('denied');
  });

  it('refuses a refund of less than half, which would be a silent short-change', async () => {
    await seed('users', PLAYER, { coins: 90000, inventory: [ITEM], equipped: {} });
    expect(await put(as(PLAYER), { coins: 94999, inventory: [] })).toBe('denied');
  });

  it('REFUSES SELLING SOMETHING THAT WAS NEVER OWNED', async () => {
    // Coins out of nothing. The inventory has to actually shrink.
    await seed('users', PLAYER, { coins: 90000, inventory: [], equipped: {} });
    expect(await put(as(PLAYER), { coins: 95000, inventory: [] })).toBe('denied');
  });

  it('REFUSES SELLING TWO ITEMS AND BEING PAID FOR ONE — or the reverse', async () => {
    await seed('users', PLAYER, {
      coins: 90000, inventory: [ITEM, 'frame_gold'], equipped: {} });
    expect(await put(as(PLAYER), { coins: 95000, inventory: [] }),
      'two items left the inventory in one sale').toBe('denied');
  });

  it('CLEARS THE SLOT WHEN THE ITEM BEING SOLD IS WORN', async () => {
    // Selling the frame off your own head has to take it off in the same
    // write. Leaving it on renders a cosmetic the player no longer owns.
    await seed('users', PLAYER, {
      coins: 90000, inventory: [ITEM], equipped: { profileFrame: ITEM } });
    expect(await put(as(PLAYER), { coins: 95000, inventory: [], equipped: {} }))
      .toBe('allowed');
    await seed('users', PLAYER, {
      coins: 90000, inventory: [ITEM], equipped: { profileFrame: ITEM } });
    expect(await put(as(PLAYER), { coins: 95000, inventory: [] }),
      'the sold item is still equipped').toBe('denied');
  });

  it('REFUSES A SALE THAT QUIETLY RE-EQUIPS SOMETHING ELSE', async () => {
    // A resell may clear the slot it emptied. It may not be a free equip of
    // everything else while nobody is looking.
    await seed('users', PLAYER, {
      coins: 90000, inventory: [ITEM, 'frame_gold', 'banner_forest'], equipped: {} });
    expect(await put(as(PLAYER), {
      coins: 95000, inventory: ['frame_gold', 'banner_forest'],
      equipped: { profileFrame: 'frame_gold', banner: 'banner_forest' },
    })).toBe('denied');
  });

  it('REFUSES SELLING A UNIQUE TAG THROUGH THIS PATH', async () => {
    /**
     * A tag is 1-of-1 and its ownership lives in a claim document that the
     * tag-resell path releases. Selling one here would take the coins, drop the
     * item and leave the claim standing — so nobody could ever buy that tag
     * again, and the only sign would be a tag permanently missing from the shop.
     *
     * The tag's own path still works and pays its own flat price; that is what
     * the next assertion checks, so this is not merely "tags cannot be sold".
     */
    const tag = 'tag_goober';
    await seed('users', PLAYER, { coins: 90000, inventory: [tag], equipped: {} });
    // Half of the tag's own catalogue price, whatever that is — the point is
    // that NO amount goes through this path, so a few plausible ones are tried.
    for (const paid of [90000 + 2500, 90000 + 5000, 90000 + 7500, 90000 + 12500]) {
      await seed('users', PLAYER, { coins: 90000, inventory: [tag], equipped: {} });
      expect(await put(as(PLAYER), { coins: paid, inventory: [] }),
        `a unique tag was sold for ${paid - 90000}, orphaning its claim`)
        .toBe('denied');
    }
    await seed('users', PLAYER, { coins: 90000, inventory: [tag], equipped: {} });
    expect(await put(as(PLAYER), { coins: 100000, inventory: [] }),
      'the tag path itself is broken, so the test above proves nothing')
      .toBe('allowed');
  });

  it('REFUSES SELLING SOMETHING THE SHOP DOES NOT SELL', async () => {
    // A loot-box-only item has no catalogue price, so there is no half of it.
    // Without the table lookup this clause would pay out for anything at all.
    await seed('users', PLAYER, {
      coins: 90000, inventory: ['frame_darkmatter'], equipped: {} });
    expect(await put(as(PLAYER), { coins: 95000, inventory: [] })).toBe('denied');
  });

  /**
   * ── THE DEEP END IS FINAL SALE ────────────────────────────────────────────
   *
   * Sixteen cosmetics now run from 5,000,000 to 1,500,000,000, and they are
   * the first items in the game that cannot be sold back. The reason is not
   * tidiness, and it is not a product decision either:
   *
   *   isValidLootBoxOpen DOES NOT PRICE THE ITEM A BOX HANDS OVER. It cannot —
   *   that means reading a 199-entry map inside these rules, which has taken
   *   this path past Firestore's 1000-expression ceiling before and broke
   *   every item grant in the game. So it checks one new id, not-God, and a
   *   box price paid; any other item, for 2,000 coins, every three seconds.
   *
   * Half of 1,000,000 out of a forged open is survivable (+498,000). Half of
   * 1,500,000,000 is +749,998,000 every three seconds. So `prices[sold] <=
   * 1000000` bounds the refund rather than listing ids, because a list is a
   * thing somebody has to remember to add to and the next deep-end item would
   * be exploitable the day it shipped.
   *
   * docs/firestore-rules-notes.md#final-sale.
   */
  describe('the deep end', () => {
    // The dearest and the cheapest of the sixteen, so the clause is exercised
    // at both ends of the range rather than on one convenient number.
    const DEAREST = ['frame_infinity', 1500000000];
    const CHEAPEST = ['banner_obsidian', 5000000];

    it('CAN BE BOUGHT — otherwise the shelf is decoration', async () => {
      /**
       * The control, and it has to come first: every refusal below would also
       * pass if these items were simply absent from the price table, which is
       * the most likely way this ships broken. A purchase is the one direction
       * that proves the entry exists and the enlarged map still evaluates
       * inside the expression budget.
       */
      for (const [item, price] of [DEAREST, CHEAPEST]) {
        await seed('users', PLAYER, { coins: 2000000000, inventory: [], equipped: {} });
        expect(await put(as(PLAYER), {
          coins: 2000000000 - price, inventory: arrayUnion(item),
        }), `${item} cannot be bought, so its rule price is missing`)
          .toBe('allowed');
        // And not for a coin less, which pins the price rather than reporting
        // that any purchase at all gets through.
        await seed('users', PLAYER, { coins: 2000000000, inventory: [], equipped: {} });
        expect(await put(as(PLAYER), {
          coins: 2000000000 - price + 2, inventory: arrayUnion(item),
        }), `${item} was bought for less than it costs`).toBe('denied');
      }
    });

    it('CANNOT BE SOLD BACK, at half or at any other number', async () => {
      /**
       * Sabotage: delete `prices[sold] <= 1000000` from isValidShopResell and
       * the first assertion flips to 'allowed' — a 750-million-coin refund on
       * an item a forged loot open hands over for 2,000.
       */
      for (const [item, price] of [DEAREST, CHEAPEST]) {
        for (const paid of [price / 2, price, price / 4, 1, 0]) {
          await seed('users', PLAYER, { coins: 1000, inventory: [item], equipped: {} });
          expect(await put(as(PLAYER), { coins: 1000 + paid, inventory: [] }),
            `${item} was sold back for ${paid}`).toBe('denied');
        }
      }
    });

    it('AND THE CEILING LETS THE DEAREST SELLABLE ITEM THROUGH', async () => {
      /**
       * The half that makes the bound honest rather than a feature removal.
       * 1,000,000 is the Millionaire pair's own price, so nothing a player can
       * sell today lost its sell-back — and this is the assertion that fails
       * if somebody lowers the number to be safe.
       */
      await seed('users', PLAYER, {
        coins: 1000, inventory: ['frame_millionaire'], equipped: {} });
      expect(await put(as(PLAYER), { coins: 501000, inventory: [] }),
        'the ceiling has dropped below the dearest sellable item, so the '
        + 'Millionaire frame can no longer be sold back').toBe('allowed');
    });

    it('and a sale is still refused when the item was never owned', async () => {
      // The ceiling is an extra clause, not a replacement for the rest of
      // them: a deep-end id nobody holds must not become a way in.
      await seed('users', PLAYER, { coins: 1000, inventory: [], equipped: {} });
      expect(await put(as(PLAYER), { coins: 751000000, inventory: [] }))
        .toBe('denied');
    });
  });
});

/**
 * ── ROOM CHAT ───────────────────────────────────────────────────────────────
 *
 * The most player-harmful hole this app has had, and not a coin exploit.
 *
 * These three subcollections were `allow read, write: if request.auth != null`
 * and nothing else. A message carried `uid`, `name` and `photoURL`, all
 * supplied by the writer, none of them checked. So from a browser console
 * anybody signed in could post under another player's name and face, in a chat
 * children use — and could rewrite or delete anything anybody had already said,
 * because `write` covers update and delete.
 */
describe('room chat', () => {
  const ROOM = 'ROOM01';
  const msg = (over = {}) => ({ uid: PLAYER, text: 'hello', at: null, ...over });
  const send = async (db, data, id = 'm1') => {
    try {
      await setDoc(doc(db, 'golfRooms', ROOM, 'chat', id),
        { ...data, createdAt: serverTimestamp() });
      return 'allowed';
    } catch { return 'denied'; }
  };

  it('lets a player say something as themselves', async () => {
    const { at, ...m } = msg();
    void at;
    expect(await send(as(PLAYER), m), 'nobody can chat at all now').toBe('allowed');
  });

  it('REFUSES A MESSAGE SENT UNDER SOMEBODY ELSE\'S uid', async () => {
    // The forgery this exists to stop.
    const { at, ...m } = msg({ uid: OTHER });
    void at;
    expect(await send(as(PLAYER), m),
      'a player can post a message that appears to be from someone else')
      .toBe('denied');
  });

  it('REFUSES A NAME OR A PHOTO IN THE MESSAGE AT ALL', async () => {
    /**
     * Not merely "an unvalidated name is refused" — the FIELDS are refused, so
     * a future client cannot quietly start denormalising them back in and
     * reopen this. Same argument as the profile photo: the name and face come
     * from users/{uid}, which another player cannot write.
     */
    const { at, ...m } = msg();
    void at;
    expect(await send(as(PLAYER), { ...m, name: 'Grant' }),
      'a message can carry a display name again').toBe('denied');
    expect(await send(as(PLAYER), { ...m, photoURL: 'data:image/jpeg;base64,AAAA' }),
      'a message can carry an image again').toBe('denied');
  });

  it('BOUNDS THE MESSAGE, and refuses an empty one', async () => {
    const { at, ...m } = msg();
    void at;
    expect(await send(as(PLAYER), { ...m, text: 'x'.repeat(301) })).toBe('denied');
    expect(await send(as(PLAYER), { ...m, text: '' })).toBe('denied');
    expect(await send(as(PLAYER), { ...m, text: 'x'.repeat(300) }),
      'a message at the limit was refused').toBe('allowed');
  });

  it('refuses a backdated message, which sorts itself wherever it likes', async () => {
    try {
      await setDoc(doc(as(PLAYER), 'golfRooms', ROOM, 'chat', 'm2'),
        { uid: PLAYER, text: 'earlier', createdAt: new Date(Date.now() - 86400000) });
      expect.unreachable('a message could be backdated');
    } catch { /* expected */ }
  });

  it('SAID THINGS STAY SAID — nobody edits a message, not even its author',
    async () => {
      await seedSub('golfRooms', ROOM, 'chat', 'm3', { uid: PLAYER, text: 'the original' });
      expect(await attempt(as(OTHER), 'golfRooms/' + ROOM + '/chat', 'm3', { text: 'changed' }),
        'anybody can rewrite what somebody else said').toBe('denied');
      expect(await attempt(as(PLAYER), 'golfRooms/' + ROOM + '/chat', 'm3', { text: 'changed' }),
        'a message can be edited after the fact').toBe('denied');
    });

  it('AND ONLY THE AUTHOR OR AN ADMIN TAKES ONE BACK', async () => {
    await seedSub('golfRooms', ROOM, 'chat', 'm4', { uid: PLAYER, text: 'mine' });
    expect(await attemptDeleteSub(as(OTHER), 'golfRooms', ROOM, 'chat', 'm4'),
      'anybody can delete anybody\'s message').toBe('denied');
    expect(await attemptDeleteSub(as(PLAYER), 'golfRooms', ROOM, 'chat', 'm4'))
      .toBe('allowed');

    await seedSub('golfRooms', ROOM, 'chat', 'm5', { uid: PLAYER, text: 'mine' });
    expect(await attemptDeleteSub(as('admin', ADMIN_EMAIL), 'golfRooms', ROOM, 'chat', 'm5'),
      'an admin cannot remove a message').toBe('allowed');
  });

  it('holds for every room type, not just golf', async () => {
    // Was the same swallowed-assertion shape as the word-hunt cases below and
    // could not fail either; see the note on attemptList.
    for (const col of [...['fivecrownRooms', 'grandPrixRooms']]) {
      expect(await attemptSetSub(as(PLAYER), col, ROOM, 'chat', 'x',
        { uid: OTHER, text: 'forged', createdAt: serverTimestamp() }),
        `${col} chat accepts a forged sender`).toBe('denied');
    }
  });
});

describe('who may write a room, and what', () => {
  /**
   * The rooms were `allow update` to any signed-in player, whole document, so
   * a player not on turn could rewrite the deck, every hand and the scores -
   * accepted for a family as "cheating within the game", not for a public
   * site. There is no server to judge a move; these say WHO may write WHAT.
   * The host may write anything. A non-host may write only the shapes a real
   * client sends, each pinned below against the one thing it must not open.
   * docs/firestore-rules-notes.md#rooms has the full list.
   */
  const ROOM = 'CARD01';
  const HOST = 'host1';
  /** Six face-down cards, the way dealMultiplayer lays them. */
  const hand = (v) => Array.from({ length: 6 }, (_, i) => ({ value: `${v}${i}`, suit: 's', faceUp: false }));
  const ROSTER = [{ uid: HOST, name: 'H' }, { uid: PLAYER, name: 'P' }, { uid: OTHER, name: 'O' }];
  const SEATS = [{ uid: HOST, name: 'H', isAI: false }, { uid: PLAYER, name: 'P', isAI: false }, { uid: OTHER, name: 'O', isAI: false }];
  const playing = (over = {}) => ({
    code: ROOM, hostUid: HOST, status: 'playing',
    players: ROSTER,
    ready: {}, presence: {}, leftPlayers: {},
    gameState: {
      phase: 'playing', currentPlayerUid: PLAYER, round: 1,
      hands: { [HOST]: hand('h'), [PLAYER]: hand('p'), [OTHER]: hand('o') }, setupFlips: { [HOST]: 2, [PLAYER]: 2, [OTHER]: 2 },
      deck: [9, 8], discard: [7], players: SEATS,
    },
    ...over,
  });
  const setup = () => playing({ gameState: { ...playing().gameState, phase: 'setup', setupFlips: { [HOST]: 2, [PLAYER]: 0, [OTHER]: 0 } } });
  /** OTHER's hand with card `idx` turned face up - the peek. */
  const peeked = (idx) => hand('o').map((c, i) => (i === idx ? { ...c, faceUp: true } : c));

  /**
   * ── READYING UP, IN EVERY SHAPE A LOBBY SENDS ────────────────────────────
   *
   * "At times, when someone readies up in a lobby, it doesn't actually make
   * them ready. It shows it on their screen but on everyone else's it doesn't
   * show that they are ready."
   *
   * The first question was whether these rules were refusing it, and the
   * answer is no — which is worth KEEPING as cases rather than as a memory,
   * because it is what sent the investigation to the client (a write Firestore
   * had applied locally and never managed to send) instead of to the ruleset.
   *
   * Every combination the six screens actually produce is below. A `ready`
   * write is a field path, so `roomKeys()` sees `ready` alone; the shapes that
   * could have gone wrong are a room with no `ready` map yet, a room with a
   * presence map (roomPresenceOk also inspects the diff), and the host, who
   * only gained a button of their own in 2.138.
   */
  /**
   * ── LEAVING A ROOM FROM A PHASE WHERE THE ROSTER IS FROZEN ───────────────
   *
   * A member may write `players` only while the phase is `lobby`, and the end
   * of a round is `reveal` — which is where people actually leave. So the
   * departed stayed on the roster with their `ready` key deleted and the gate
   * waited on them for ever: "we can not start another game til all 5 ready
   * up, but we don't have 5 anymore".
   *
   * `left` is how they reach the room from there. Own key, every phase.
   */
  /**
   * ── JOINING A ROOM THAT IS ALREADY BEING PLAYED ──────────────────────────
   *
   * "If I am playing a round with my gf and my mom also wants to play, we
   * don't want to have to close the room and reopen a new game just to invite
   * my mom."
   *
   * The roster clause admitted a join only while the phase was `lobby`. The
   * reveal is between rounds — it is where the next round is decided and
   * where somebody would be invited to it — so it is admitted too. A round in
   * PROGRESS is not, and that is the half this describe exists to pin: the
   * original reason for the freeze was that a roster change mid-round forced
   * the reveal before the people still playing had submitted.
   */
  describe('joining between rounds', () => {
    const TWO = [{ uid: HOST, name: 'H' }, { uid: PLAYER, name: 'P' }];
    const mid = (phase) => ({
      code: ROOM, hostUid: HOST, status: phase === 'reveal' ? 'waiting' : 'playing',
      players: TWO, ready: {}, loaded: {}, left: {}, phase, gameState: null,
    });
    const joined = [...TWO, { uid: OTHER, name: 'O' }];

    it('IS ALLOWED ON THE REVEAL, which is the whole request', async () => {
      // Sabotage: take 'reveal' back out of the phase list and this fails.
      await seed('wordHuntRooms', ROOM, mid('reveal'));
      expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { players: joined }),
        'a third player could not be let in between rounds').toBe('allowed');
    });

    it('IS STILL REFUSED WHILE A ROUND IS BEING PLAYED', async () => {
      // The freeze that was there first, and the reason for it: a roster
      // change mid-round forced the reveal before the others had submitted.
      for (const phase of ['playing', 'loading']) {
        await seed('wordHuntRooms', ROOM, mid(phase));
        expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { players: joined }),
          `${phase}: somebody was dropped into a live round`).toBe('denied');
      }
    });

    it('AND A JOINER STILL CANNOT WRITE ANYBODY ELSE ONTO THE ROSTER', async () => {
      // rosterJoinOrLeave is what keeps this to "append yourself": the widened
      // phase must not have widened WHAT may be written.
      await seed('wordHuntRooms', ROOM, mid('reveal'));
      expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM,
        { players: [...TWO, { uid: 'somebody-else', name: 'X' }] }),
      'a player added a stranger to the room').toBe('denied');
      expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM,
        { players: [{ uid: HOST, name: 'H' }] }),
      'a player removed somebody else from the room').toBe('denied');
    });

    it('and leaving on the reveal still works, which is how it got here', async () => {
      await seed('wordHuntRooms', ROOM, mid('reveal'));
      expect(await attempt(as(PLAYER), 'wordHuntRooms', ROOM,
        { players: TWO.filter(p => p.uid !== PLAYER) })).toBe('allowed');
    });
  });

  describe('saying you have left', () => {
    const waitingRoom = (over = {}) => ({
      code: ROOM, hostUid: HOST, status: 'playing', players: ROSTER,
      ready: {}, loaded: {}, left: {}, phase: 'reveal', gameState: null, ...over,
    });

    it('IS ALLOWED IN EVERY PHASE, which is the point of it', async () => {
      for (const phase of ['lobby', 'loading', 'playing', 'reveal']) {
        await seed('wordHuntRooms', ROOM, waitingRoom({ phase }));
        expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { [`left.${OTHER}`]: true }),
          `${phase}: a member could not say they had left`).toBe('allowed');
      }
    });

    it('CANNOT BE SET ON SOMEBODY ELSE', async () => {
      // Otherwise it is a way to take a rival off the roster mid-round, which
      // is worse than the bug it fixes: their words would stop being waited
      // for and the round could be cut short around them.
      await seed('wordHuntRooms', ROOM, waitingRoom());
      expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { [`left.${PLAYER}`]: true }),
        'a player marked somebody else as gone').toBe('denied');
    });

    it('can be cleared again, because rejoining must not leave a ghost', async () => {
      await seed('wordHuntRooms', ROOM, waitingRoom({ left: { [OTHER]: true } }));
      expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { [`left.${OTHER}`]: deleteField() }))
        .toBe('allowed');
    });

    it('AND THE ROSTER IS STILL FROZEN WHILE A ROUND IS BEING PLAYED', async () => {
      /**
       * This read `phase: 'reveal'` when it was written, because the roster
       * was then frozen everywhere but the lobby — and `left` existed exactly
       * to reach a room from the reveal without touching it.
       *
       * The reveal is open now, so that people can be invited between rounds
       * ("we don't want to have to close the room and reopen a new game just
       * to invite my mom"). The invariant this case is really about never
       * moved: a round IN PROGRESS stays frozen, because a roster change
       * mid-round forced the reveal before the others had submitted. So it is
       * pointed at that phase rather than deleted — `left` is still the only
       * way out of a live round, which is what the cases above check.
       */
      await seed('wordHuntRooms', ROOM, waitingRoom({ phase: 'playing' }));
      expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM,
        { players: ROSTER.filter(p => p.uid !== OTHER) }),
      'a member rewrote the roster during a live round').toBe('denied');
    });
  });

  describe('readying up', () => {
    const ROOMS = ['golfRooms', 'fivecrownRooms', 'grandPrixRooms'];
    const waiting = (over = {}) => ({
      code: ROOM, hostUid: HOST, status: 'waiting', players: ROSTER,
      ready: {}, presence: {}, leftPlayers: {}, gameState: null, ...over,
    });

    it('IS ALLOWED FOR A MEMBER, IN EVERY ROOM COLLECTION', async () => {
      for (const col of ROOMS) {
        await seed(col, ROOM, waiting());
        expect(await attempt(as(OTHER), col, ROOM, { [`ready.${OTHER}`]: true }),
          `${col}: a member could not ready up`).toBe('allowed');
      }
    });

    it('is allowed with a presence map already on the room', async () => {
      // roomPresenceOk reads the diff too, and a lobby that has been open a
      // while has presence stamps on it.
      for (const col of ROOMS) {
        await seed(col, ROOM, waiting({ presence: { [HOST]: Date.now(), [OTHER]: Date.now() } }));
        expect(await attempt(as(OTHER), col, ROOM, { [`ready.${OTHER}`]: true }),
          `${col}: refused once the room had presence stamps`).toBe('allowed');
      }
    });

    it('is allowed when the room has no ready map at all', async () => {
      // `ownEntriesOnly` defaults the missing side to {}. A room created
      // before the field existed, or one whose host never readied, hits this.
      for (const col of ROOMS) {
        await seed(col, ROOM, { code: ROOM, hostUid: HOST, status: 'waiting', players: ROSTER, gameState: null });
        expect(await attempt(as(OTHER), col, ROOM, { [`ready.${OTHER}`]: true }),
          `${col}: refused a room with no ready map`).toBe('allowed');
      }
    });

    it('is allowed for THE HOST, who now readies up like everybody else', async () => {
      for (const col of ROOMS) {
        await seed(col, ROOM, waiting());
        expect(await attempt(as(HOST), col, ROOM, { [`ready.${HOST}`]: true }),
          `${col}: the host could not ready up`).toBe('allowed');
      }
    });

    it('is allowed in both directions, so a change of mind is not refused', async () => {
      for (const col of ROOMS) {
        await seed(col, ROOM, waiting({ ready: { [OTHER]: true } }));
        expect(await attempt(as(OTHER), col, ROOM, { [`ready.${OTHER}`]: false }),
          `${col}: a member could not un-ready`).toBe('allowed');
      }
    });

    it('AND STILL REFUSES READYING SOMEBODY ELSE UP', async () => {
      // The half that keeps the five above worth having: this is what
      // ownEntriesOnly is for, and a rule loose enough to pass them all by
      // simply allowing the field would fail here.
      for (const col of ROOMS) {
        await seed(col, ROOM, waiting());
        expect(await attempt(as(OTHER), col, ROOM, { [`ready.${PLAYER}`]: true }),
          `${col}: a player readied somebody else up`).toBe('denied');
      }
    });
  });

  it('A PLAYER NOT ON TURN CANNOT TOUCH THE GAME; the player on turn and the host can', async () => {
    for (const col of ['golfRooms', 'fivecrownRooms']) {
      await seed(col, ROOM, playing());
      expect(await attempt(as(OTHER), col, ROOM, { 'gameState.deck': [1] }),
        `${col}: a player not on turn rewrote the deck`).toBe('denied');
      expect(await attempt(as(OTHER), col, ROOM, { 'gameState.hands': { [OTHER]: [10, 10] } }),
        `${col}: a player not on turn dealt themselves a hand`).toBe('denied');
      expect(await attempt(as(OTHER), col, ROOM, { 'gameState.currentPlayerUid': OTHER }),
        `${col}: a player not on turn took the turn`).toBe('denied');
      expect(await attempt(as(PLAYER), col, ROOM, { 'gameState.deck': [1], 'gameState.currentPlayerUid': OTHER, lastActivityAt: 1 }),
        `${col}: the player on turn could not move`).toBe('allowed');
      expect(await attempt(as(HOST), col, ROOM, { 'gameState.deck': [1], 'gameState.hands': { [OTHER]: [4] } }),
        `${col}: the host could not play an AI turn or deal`).toBe('allowed');
    }
  });

  it('own bookkeeping is open; somebody else\'s is not', async () => {
    await seed('golfRooms', ROOM, playing({ status: 'waiting' }));
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`ready.${OTHER}`]: true })).toBe('allowed');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`ready.${PLAYER}`]: true }),
      'a member readied somebody else').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`presence.${OTHER}`]: 5 })).toBe('allowed');
    // The roster: join (appended, under your own uid) and leave (one fewer)
    // while waiting - never a rename, never a stranger, never mid-game. The
    // review of the first version rewrote the lobby roster whole.
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { players: [ROSTER[0], ROSTER[1]] }),
      'a member could not leave the lobby').toBe('allowed');
    await seed('golfRooms', ROOM, playing({ status: 'waiting', players: [ROSTER[0], ROSTER[1]] }));
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { players: [ROSTER[0], ROSTER[1], { uid: OTHER, name: 'Me' }] }),
      'a member could not join the lobby').toBe('allowed');
    await seed('golfRooms', ROOM, playing({ status: 'waiting', players: [ROSTER[0], ROSTER[1]] }));
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { players: [ROSTER[0], ROSTER[1], { uid: 'ghost', name: 'G' }] }),
      'a member seated a stranger').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { players: [ROSTER[0], { uid: PLAYER, name: 'Loser' }] }),
      'a member renamed a rival').toBe('denied');
    // A SECOND SEAT FOR YOURSELF. nextPlayerUid finds your first seat, so
    // [H, P, O, O] gives O two turns per lap. Found by the review of the
    // second version. And a kick: the entry gone from a lobby must be yours.
    for (const col of ['golfRooms', 'fivecrownRooms', 'grandPrixRooms']) {
      await seed(col, ROOM, playing({ status: 'waiting' }));
      expect(await attempt(as(OTHER), col, ROOM, { players: [...ROSTER, { uid: OTHER, name: 'Me' }] }),
        `${col}: a member seated themselves twice`).toBe('denied');
      expect(await attempt(as(OTHER), col, ROOM, { players: [ROSTER[0], ROSTER[2]] }),
        `${col}: a member kicked a rival from the lobby`).toBe('denied');
      expect(await attempt(as(OTHER), col, ROOM, { players: [ROSTER[0], ROSTER[1]] }),
        `${col}: a member could not leave the lobby`).toBe('allowed');
    }
    await seed('golfRooms', ROOM, playing({ status: 'waiting', players: Array.from({ length: 8 }, (_, i) => ({ uid: `p${i}`, name: `${i}` })) }));
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { players: [...Array.from({ length: 8 }, (_, i) => ({ uid: `p${i}`, name: `${i}` })), { uid: OTHER, name: 'O' }] }),
      'a ninth seat was added to a full room').toBe('denied');
    await seed('golfRooms', ROOM, playing());
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { players: [{ uid: OTHER, name: 'O' }] }),
      'a member rewrote the roster mid-game').toBe('denied');
    expect(await attempt(as(HOST), 'golfRooms', ROOM, { players: [{ uid: HOST, name: 'H' }] }),
      'the host could not kick').toBe('allowed');
  });

  it('IN SETUP A PLAYER MAY TURN THEIR OWN CARDS FACE UP - never change them, never anybody else\'s', async () => {
    await seed('golfRooms', ROOM, setup());
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`gameState.hands.${OTHER}`]: peeked(2), [`gameState.setupFlips.${OTHER}`]: 1 }),
      'a player could not peek at their own cards').toBe('allowed');
    await seed('golfRooms', ROOM, setup());
    // THE RE-DEAL. The first version let a member write their own entry
    // whole: six cards of their choosing, repeatable. Found by the review.
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`gameState.hands.${OTHER}`]: hand('ace') }),
      'a player dealt themselves a hand').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`gameState.hands.${OTHER}`]: peeked(0).slice(0, 5) }),
      'a player shortened their hand').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { 'gameState.hands.stranger9': hand('x') }),
      'a player seated a hand under a uid that was never dealt').toBe('denied');
    expect(await attempt(as('stranger9'), 'golfRooms', ROOM, { 'gameState.hands.stranger9': hand('x') }),
      'a stranger dealt themselves in').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`gameState.hands.${PLAYER}`]: hand('ace') }),
      "a player changed somebody else's hand in setup").toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { 'gameState.deck': [1] }),
      'a player touched the deck in setup').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`gameState.setupFlips.${PLAYER}`]: 2 }),
      "a player flipped somebody else's cards for them").toBe('denied');
    // The phase is the host's to move: a non-host skipping everyone's peek
    // was an information edge. The host effect advances it.
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`gameState.hands.${OTHER}`]: peeked(2), [`gameState.setupFlips.${OTHER}`]: 1, 'gameState.phase': 'playing' }),
      'a non-host moved the phase on').toBe('denied');
    expect(await attempt(as(HOST), 'golfRooms', ROOM, { 'gameState.phase': 'playing' }),
      'the host could not move the phase on').toBe('allowed');
  });

  it('A PEEK NEVER RUNS BACKWARDS - a card that was face up stays up, and the count is the cards showing', async () => {
    // Found by the review of the second version: faceUp could move either
    // way and nothing bounded setupFlips, so a member could hide their two
    // revealed cards from every opponent, swap which card showed, or hold
    // their count under 2 and park the room in setup for ever.
    const showing = (...idxs) => hand('o').map((c, i) => (idxs.includes(i) ? { ...c, faceUp: true } : c));
    const midPeek = () => playing({ gameState: { ...setup().gameState, hands: { ...setup().gameState.hands, [OTHER]: showing(2) }, setupFlips: { [HOST]: 2, [PLAYER]: 0, [OTHER]: 1 } } });
    await seed('golfRooms', ROOM, midPeek());
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`gameState.hands.${OTHER}`]: showing(2, 4), [`gameState.setupFlips.${OTHER}`]: 2 }),
      'a player could not make their second peek').toBe('allowed');
    await seed('golfRooms', ROOM, midPeek());
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`gameState.hands.${OTHER}`]: hand('o'), [`gameState.setupFlips.${OTHER}`]: 0 }),
      'a player hid a card they had shown').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`gameState.hands.${OTHER}`]: showing(4) }),
      'a player swapped which card shows').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`gameState.setupFlips.${OTHER}`]: 0 }),
      'a player wound their flip count back').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`gameState.setupFlips.${OTHER}`]: 2 }),
      'a player counted a peek they never made').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`gameState.hands.${OTHER}`]: showing(2, 4), [`gameState.setupFlips.${OTHER}`]: 1 }),
      'a player showed a card without counting it').toBe('denied');
  });

  it('leaving hands your own seat to AI and nothing else; the last human out closes the room', async () => {
    await seed('golfRooms', ROOM, playing());
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`leftPlayers.${OTHER}`]: true, 'gameState.players': [SEATS[0], SEATS[1], { ...SEATS[2], isAI: true, wasHuman: true }] }),
      'a member could not leave').toBe('allowed');
    await seed('golfRooms', ROOM, playing());
    // THE ROSTER REWRITE. Golf's winner is the minimum over gameState.players,
    // so dropping rivals won every game; a renamed rival is the name-forgery
    // the chat rules were hardened against. Found by the review.
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`leftPlayers.${OTHER}`]: false, 'gameState.players': [SEATS[2]] }),
      'a member dropped their rivals from the game').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`leftPlayers.${OTHER}`]: false, 'gameState.players': [SEATS[0], { ...SEATS[1], name: 'Loser' }, SEATS[2]] }),
      'a member renamed a rival').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`leftPlayers.${OTHER}`]: false, 'gameState.players': [SEATS[0], { ...SEATS[1], isAI: true }, SEATS[2]] }),
      "a member handed a rival's seat to AI").toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`leftPlayers.${OTHER}`]: false, 'gameState.players': [SEATS[2], SEATS[1], SEATS[0]] }),
      'a member reordered the seats').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`leftPlayers.${OTHER}`]: true, 'gameState.deck': [1] }),
      'leaving was a way to touch the deck').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`leftPlayers.${PLAYER}`]: true }),
      'a member marked somebody else as gone').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { status: 'cancelled', [`leftPlayers.${OTHER}`]: true }),
      'the last human out could not close the room').toBe('allowed');
    await seed('golfRooms', ROOM, playing());
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { status: 'finished' }),
      'a member ended the game').toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { status: 'cancelled', cancelReason: 'abandoned' }),
      "Five Crowns' idle sweep, which any client runs, could not close an abandoned room").toBe('allowed');
  });

  it('A RACE PASSENGER WRITES THEIR OWN CAR AND NOTHING THAT DECIDES THE RESULT', async () => {
    await seed('grandPrixRooms', ROOM, { code: ROOM, hostUid: HOST, status: 'playing', players: [{ uid: HOST }, { uid: OTHER }], ready: {}, loaded: {}, presence: {} });
    expect(await attempt(as(OTHER), 'grandPrixRooms', ROOM, { [`loaded.${OTHER}`]: true })).toBe('allowed');
    expect(await attempt(as(OTHER), 'grandPrixRooms', ROOM, { raceStartAt: 1 }),
      'a passenger fired the start').toBe('denied');
    expect(await attempt(as(OTHER), 'grandPrixRooms', ROOM, { status: 'finished', results: [{ uid: OTHER, place: 1 }] }),
      'a passenger wrote the results').toBe('denied');
    expect(await attempt(as(HOST), 'grandPrixRooms', ROOM, { status: 'finished', results: [{ uid: HOST, place: 1 }] }),
      'the host could not finish the race').toBe('allowed');
    // The live feed: your car, or an AI car the host simulates - never another human's.
    expect(await attemptSetSub(as(OTHER), 'grandPrixRooms', ROOM, 'live', OTHER, { lap: 1 })).toBe('allowed');
    expect(await attemptSetSub(as(OTHER), 'grandPrixRooms', ROOM, 'live', HOST, { lap: 99 }),
      "a passenger wrote another human's position").toBe('denied');
    expect(await attemptSetSub(as(OTHER), 'grandPrixRooms', ROOM, 'live', 'ai-1', { lap: 1 })).toBe('allowed');
  });
});

describe('word hunt friends rooms', () => {
  const ROOM = 'WH1234';
  /** A guest session: an anonymous Firebase sign-in, which is what guest.js makes. */
  const asGuest = (uid) => env.authenticatedContext(uid, {
    email: `${uid}@example.com`, firebase: { sign_in_provider: 'anonymous' },
  }).firestore();
  const put = async (db, path, id, data) => {
    try { await setDoc(doc(db, path, id), data); return 'allowed'; } catch { return 'denied'; }
  };

  it('A GUEST CANNOT HOST - in any of the four room collections', async () => {
    // "A guest user is able to host a word hunt room." The host screens of
    // the other three games sit behind a client gate; Word Hunt's host button
    // did not, and the rule behind all four (roomCreateOk) never asked. It
    // does now. A member's create is unchanged, and joining is not touched.
    for (const col of ['wordHuntRooms', 'golfRooms', 'fivecrownRooms', 'grandPrixRooms']) {
      expect(await put(asGuest(PLAYER), col, ROOM, { code: ROOM, hostUid: PLAYER, phase: 'lobby', status: 'waiting' }),
        `${col} let a guest host`).toBe('denied');
      expect(await put(as(PLAYER), col, ROOM, { code: ROOM, hostUid: PLAYER, phase: 'lobby', status: 'waiting' }),
        `${col} refused a member`).toBe('allowed');
    }
  });


  it('needs the code — the collection cannot be listed', async () => {
    /**
     * The one rule here doing real work. A room code is six characters from a
     * 32-letter alphabet: fine as something you read out to a cousin, useless
     * as a secret the moment the collection can be enumerated. With `list`
     * denied, a code has to be KNOWN to be used. With it allowed, every private
     * game in the app is one query away.
     */
    await seed('wordHuntRooms', ROOM, { code: ROOM, hostUid: PLAYER, phase: 'lobby' });
    expect(await attemptGetDoc(as(OTHER), 'wordHuntRooms', ROOM),
      'a player with the code cannot open the room').toBe('allowed');
    expect(await attemptList(as(OTHER), 'wordHuntRooms'),
      'every private room in the app can be listed').toBe('denied');
  });

  it('THE HOST ADVANCES THE ROOM; everybody else writes only their own entries', async () => {
    // It used to be "any signed-in player has to be able to advance it" -
    // and so any player could deal the round, open the reveal or reseed the
    // board. Every phase write in the client is the host's (WordHuntFriendsGame
    // guards each on isHost), so the rule says so now. Own loaded/ready and
    // the roster stay open, because joining, readying and leaving are yours.
    await seed('wordHuntRooms', ROOM, { code: ROOM, hostUid: PLAYER, phase: 'lobby', loaded: {}, ready: {}, players: [] });
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { phase: 'playing' }),
      'a non-host advanced the room').toBe('denied');
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { boardSeed: 'mine' }),
      'a non-host reseeded the board').toBe('denied');
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { [`ready.${OTHER}`]: true, [`loaded.${OTHER}`]: true }),
      'a member could not ready up').toBe('allowed');
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { [`ready.${PLAYER}`]: true }),
      "a member readied somebody else").toBe('denied');
    // The reveal's barrier: "I have reached the reveal" is yours to write and
    // nobody else's, the same as loaded. Without it the host's step timer
    // ran from the moment the host's own screen got there, and a phone a few
    // seconds behind landed on the last step ("it just won't show the words").
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { [`revealSeen.${OTHER}`]: true }),
      'a member could not mark the reveal seen').toBe('allowed');
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { [`revealSeen.${PLAYER}`]: true }),
      'a member marked the reveal seen for somebody else').toBe('denied');
    // Joining is a lobby write, so it comes before the host deals: the first
    // draft advanced the room first and then wondered why the join was refused.
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { players: [{ uid: OTHER, name: 'O' }] }),
      'a member could not join the roster').toBe('allowed');
    expect(await attempt(as(PLAYER), 'wordHuntRooms', ROOM, { phase: 'playing' }),
      'the host could not advance').toBe('allowed');
    expect(await attempt(env.unauthenticatedContext().firestore(),
      'wordHuntRooms', ROOM, { [`ready.${OTHER}`]: true })).toBe('denied');
  });

  it('a room that was closed under the tap refuses with PERMISSION, not not-found', async () => {
    /**
     * From the log: "ready up refused in wordHuntRooms: Missing or
     * insufficient permissions.", one person, /word-hunt/friends/lobby/....
     * Nothing in this ruleset needed changing - the room had been DELETED.
     *
     * A Word Hunt room does not migrate; the host leaving closes it, and
     * closeRoom deletes the document. A member whose snapshot is a round trip
     * behind taps "I'm ready" into a room that is no longer there.
     *
     * AND THAT COMES BACK AS A DENIAL. The update rule's first clause reads
     * `resource.data.get('hostUid', '')`, and on a missing document
     * `resource` is null - a null dereference inside a rule is a refusal, not
     * a miss. So the client sees the same message every denied write in this
     * app produces, which is why the fault was filed as a rule bug.
     *
     * Pinned here because setLobbyReady now asks "is the room still there?"
     * before filing a report, and the whole reason it has to ask is that the
     * error code cannot answer. It also contradicts wordHuntRoomStore's
     * `goneOrThrow`, which looks for 'not-found' and therefore never fires.
     */
    const ref = doc(as(OTHER), 'wordHuntRooms', 'NOSUCH');
    let code = 'allowed';
    try {
      await updateDoc(ref, { [`ready.${OTHER}`]: true });
    } catch (e) {
      code = e.code;
    }
    expect(code, 'a closed room no longer looks like a refusal to the client')
      .toBe('permission-denied');
  });

  it('THE ROSTER IS THE LOBBY\'S - mid-round a dropped rival forced the reveal before they submitted', async () => {
    // Found by the review of the first version: the roster was writable at
    // any phase, and revealRoom fires once every listed player is done.
    const roster = [{ uid: PLAYER, name: 'P' }, { uid: OTHER, name: 'O' }, { uid: 'third', name: 'T' }];
    await seed('wordHuntRooms', ROOM, { code: ROOM, hostUid: PLAYER, phase: 'playing', loaded: {}, ready: {}, players: roster });
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { players: [roster[0], roster[1]] }),
      'a member dropped a rival mid-round').toBe('denied');
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { players: [roster[0], { uid: OTHER, name: 'Winner' }, roster[2]] }),
      'a member renamed themselves mid-round').toBe('denied');
    // Leaving mid-round takes only your own flags (leaveRoom skips the roster).
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { [`loaded.${OTHER}`]: deleteField(), [`ready.${OTHER}`]: deleteField() }),
      'a member could not leave mid-round').toBe('allowed');
    await seed('wordHuntRooms', ROOM, { code: ROOM, hostUid: PLAYER, phase: 'lobby', loaded: {}, ready: {}, players: roster });
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { players: [roster[0], roster[2]] }),
      'a member could not leave the lobby').toBe('allowed');
    await seed('wordHuntRooms', ROOM, { code: ROOM, hostUid: PLAYER, phase: 'lobby', loaded: {}, ready: {}, players: roster });
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { players: [roster[0], { uid: 'third', name: 'Loser' }, roster[1]] }),
      'a member renamed a rival in the lobby').toBe('denied');
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { players: [...roster, { uid: OTHER, name: 'O' }] }),
      'a member seated themselves twice (one person could start a friends round alone)').toBe('denied');
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { players: [roster[0], roster[1]] }),
      'a member kicked a rival from the lobby').toBe('denied');
    expect(await attempt(as(PLAYER), 'wordHuntRooms', ROOM, { players: [roster[0]] }),
      'the host could not clear the lobby').toBe('allowed');
  });

  it('REFUSES AN ENTRY WRITTEN UNDER SOMEBODY ELSE\'S NAME', async () => {
    /**
     * Not because a cousin is going to forge a word list — because the reveal
     * is built from these documents independently on six phones. An entry
     * written under another player's uid appears in THEIR column, with THEIR
     * name on it, on everybody's screen at once. That is the same shape as the
     * worst hole this app has had: a room message posted under someone else's
     * name and face.
     */
    await seed('wordHuntRooms', ROOM, { code: ROOM, hostUid: PLAYER, phase: 'playing' });
    expect(await attemptSetSub(as(PLAYER), 'wordHuntRooms', ROOM, 'entries', OTHER,
      { uid: OTHER, words: ['FORGED'], done: true }),
      'a player can write an entry under somebody else\'s name').toBe('denied');
    expect(await attemptSetSub(as(PLAYER), 'wordHuntRooms', ROOM, 'entries', PLAYER,
      { uid: PLAYER, words: ['MINE'], done: true }),
      'a player cannot write their own entry').toBe('allowed');
  });

  it('lets everyone in the room READ every entry, which the reveal needs', async () => {
    await seed('wordHuntRooms', ROOM, { code: ROOM, hostUid: PLAYER, phase: 'reveal' });
    await seedSub('wordHuntRooms', ROOM, 'entries', PLAYER, { uid: PLAYER, words: ['RATES'] });
    expect(await attemptGetDoc(as(OTHER), 'wordHuntRooms', ROOM, 'entries', PLAYER),
      'a player cannot read the entry the reveal is built from').toBe('allowed');
  });

  it('lets the HOST clear the room, which is how a round begins', async () => {
    /**
     * ── THE FAULT IN THE LOG ────────────────────────────────────────────────
     *
     * Two unresolved "Missing or insufficient permissions." reports, both from
     * /word-hunt/friends, both unhandled promise rejections.
     *
     * A round begins with no entries, and the host is the one who begins it —
     * beginRound reads the entries collection and deletes what it finds. The
     * rule was `request.auth.uid == playerId` for every write, so the host
     * could delete its OWN entry and was refused on everybody else's. Nothing
     * caught the rejection, so it went to the crash log instead of the screen.
     *
     * A player still cannot WRITE an entry under another uid — that is the
     * rule that stops words appearing in somebody else's column, and it is
     * unchanged. This is delete only, and only for the host of that room.
     */
    await seed('wordHuntRooms', ROOM, { code: ROOM, hostUid: PLAYER, phase: 'lobby' });
    await seedSub('wordHuntRooms', ROOM, 'entries', OTHER, { uid: OTHER, words: ['THEIRS'] });
    expect(await attemptDeleteSub(as(PLAYER), 'wordHuntRooms', ROOM, 'entries', OTHER),
      'the host cannot clear the room, so no second round can start').toBe('allowed');
  });

  it('lets a player clear their own entry whoever is hosting', async () => {
    // leaveRoom deletes the leaver's own entry, and the leaver is usually not
    // the host.
    await seed('wordHuntRooms', ROOM, { code: ROOM, hostUid: PLAYER, phase: 'lobby' });
    await seedSub('wordHuntRooms', ROOM, 'entries', OTHER, { uid: OTHER, words: ['MINE'] });
    expect(await attemptDeleteSub(as(OTHER), 'wordHuntRooms', ROOM, 'entries', OTHER))
      .toBe('allowed');
  });

  it('does NOT let a non-host delete somebody else\'s entry', async () => {
    /**
     * The bound on the fix. Opening delete to the host is fine — they can close
     * the room anyway. Opening it to everybody would let any player in the room
     * wipe a rival's words before the reveal, which is a way to win.
     */
    await seed('wordHuntRooms', ROOM, { code: ROOM, hostUid: 'someone-else', phase: 'reveal' });
    await seedSub('wordHuntRooms', ROOM, 'entries', OTHER, { uid: OTHER, words: ['RIVAL'] });
    expect(await attemptDeleteSub(as(PLAYER), 'wordHuntRooms', ROOM, 'entries', OTHER),
      'a player can delete a rival\'s words before they are revealed').toBe('denied');
  });

  it('still refuses an entry WRITTEN under somebody else\'s name', async () => {
    // Unchanged by the delete fix, and re-asserted here because widening one
    // verb is exactly when the neighbouring one gets widened by accident.
    await seed('wordHuntRooms', ROOM, { code: ROOM, hostUid: PLAYER, phase: 'playing' });
    expect(await attemptSetSub(as(PLAYER), 'wordHuntRooms', ROOM, 'entries', OTHER,
      { uid: OTHER, words: ['FORGED'], done: true }),
      'the host can now forge an entry under another player\'s name').toBe('denied');
  });

  it('lets a non-host LIST the entries, which is what the reveal actually does', async () => {
    /**
     * The case above fetches ONE entry by id, and that is not the operation the
     * app performs. listenEntries subscribes to the whole `entries` collection,
     * which is a LIST, and list is a separate permission that a get rule does
     * not imply — the room document one level up is `allow list: if false` for
     * exactly that reason, so the distinction is live in this very file.
     *
     * Checked from the NON-HOST, because the reveal is built independently on
     * every phone and the reported symptom was one-sided: "only the host got to
     * see all of the words".
     */
    await seed('wordHuntRooms', ROOM, { code: ROOM, hostUid: PLAYER, phase: 'reveal' });
    await seedSub('wordHuntRooms', ROOM, 'entries', PLAYER, { uid: PLAYER, words: ['RATES'] });
    await seedSub('wordHuntRooms', ROOM, 'entries', OTHER, { uid: OTHER, words: ['SLATE'] });
    expect(await attemptList(as(OTHER), `wordHuntRooms/${ROOM}/entries`),
      'a non-host cannot list the entries, so their reveal is empty').toBe('allowed');
    expect(await attemptList(as(PLAYER), `wordHuntRooms/${ROOM}/entries`),
      'the host cannot list the entries either').toBe('allowed');
  });
});

/**
 * ── A ROOM'S HOST IS NOT A FIELD ANYONE MAY SET ─────────────────────────────
 *
 * The four room collections were `allow write: if request.auth != null` -
 * the whole of it. Found by the security sweep: any signed-in player could
 * rewrite hostUid to themselves, and the host owns the game state (and, in
 * Word Hunt, may delete everyone's entries). Handoff is real in the three
 * games with presence - a stale host is replaced by the next player - so the
 * rule allows a change to YOURSELF when the host's stamp is stale, and makes
 * presence stamps self-only so the stamp cannot be zeroed first.
 */
describe('room hosts', () => {
  const ROOM = 'HOST01';
  const fresh = () => seed('golfRooms', ROOM, { hostUid: PLAYER, presence: { [PLAYER]: Date.now() }, gameState: {} });

  it('[sweep] REFUSES A STRANGER MAKING THEMSELVES HOST while the host is present', async () => {
    await fresh();
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { hostUid: OTHER })).toBe('denied');
  });

  it('[sweep] refuses handing the room to a THIRD player, ever', async () => {
    await seed('golfRooms', ROOM, { hostUid: PLAYER, presence: { [PLAYER]: Date.now() - 60000 } });
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { hostUid: 'someone-else' })).toBe('denied');
  });

  it('still lets the next player take over a STALE host - the real handoff', async () => {
    await seed('golfRooms', ROOM, { hostUid: PLAYER, presence: { [PLAYER]: Date.now() - 60000 } });
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { hostUid: OTHER })).toBe('allowed');
  });

  it('[sweep] does not let anyone touch ANOTHER player\'s presence stamp', async () => {
    // Zero the host's stamp, then take the room: the two-step version.
    await fresh();
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`presence.${PLAYER}`]: 0 })).toBe('denied');
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { [`presence.${OTHER}`]: Date.now() })).toBe('allowed');
  });

  it('treats a host who has never pinged as present, so a lobby cannot be taken', async () => {
    await seed('golfRooms', ROOM, { hostUid: PLAYER });
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { hostUid: OTHER })).toBe('denied');
  });

  it('NO LONGER LETS ANY PLAYER ADVANCE THE GAME STATE - the trust model tightened for the public', async () => {
    // This case used to assert 'allowed' as "the accepted trust model": a
    // player not on turn could rewrite the deck. Since the room rules say who
    // may write what (see 'who may write a room'), only the host and the
    // player on turn may; a bystander is refused.
    await fresh();
    expect(await attempt(as(OTHER), 'golfRooms', ROOM, { gameState: { turn: 2 } })).toBe('denied');
    expect(await attempt(as(PLAYER), 'golfRooms', ROOM, { gameState: { turn: 2 } }),
      'the host could not advance the game').toBe('allowed');
  });

  it('[sweep] creates a room only under your own uid', async () => {
    const put = async (db, coll, id, data) => {
      try { await setDoc(doc(db, coll, id), data); return 'allowed'; } catch { return 'denied'; }
    };
    expect(await put(as(OTHER), 'fivecrownRooms', 'NEW01', { hostUid: PLAYER })).toBe('denied');
    expect(await put(as(OTHER), 'fivecrownRooms', 'NEW02', { hostUid: OTHER })).toBe('allowed');
    expect(await put(as(OTHER), 'grandPrixRooms', 'NEW03', { hostUid: OTHER, presence: { [OTHER]: Date.now() } })).toBe('allowed');
  });

  it('[sweep] only the host may delete a room', async () => {
    await fresh();
    expect(await attemptDelete(as(OTHER), 'golfRooms', ROOM)).toBe('denied');
    expect(await attemptDelete(as(PLAYER), 'golfRooms', ROOM)).toBe('allowed');
  });

  it('[sweep] a Word Hunt room keeps its host for good', async () => {
    await seed('wordHuntRooms', ROOM, { code: ROOM, hostUid: PLAYER, phase: 'lobby' });
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { hostUid: OTHER })).toBe('denied');
    expect(await attempt(as(OTHER), 'wordHuntRooms', ROOM, { [`ready.${OTHER}`]: true })).toBe('allowed');
    expect(await attemptDelete(as(OTHER), 'wordHuntRooms', ROOM)).toBe('denied');
    expect(await attemptDelete(as(PLAYER), 'wordHuntRooms', ROOM)).toBe('allowed');
  });
});

/**
 * ── BLOCKING, AND THE THREE THINGS IT HAS TO STOP ───────────────────────────
 *
 * Built for strangers. A block is a document the blocker writes; what makes it
 * a control rather than a preference is that a friend request, a game invite
 * and a DM between the pair are refused HERE, in either direction, whatever
 * either client says. The cases below are the attacker's checklist: write a
 * block as somebody else, read who blocked you, invite a stranger, message
 * somebody who walked away.
 */
describe('blocks', () => {
  const BLOCKER = 'blocker1';
  const TARGET = 'target1';
  const idFor = (a, b) => `${a}_${b}`;
  const block = (over = {}) => ({ blockerUid: BLOCKER, targetUid: TARGET, at: new Date(), ...over });
  const asGuest = (uid) => env.authenticatedContext(uid, {
    email: `${uid}@example.com`, firebase: { sign_in_provider: 'anonymous' },
  }).firestore();
  const put = async (db, path, id, data) => {
    try { await setDoc(doc(db, path, id), data); return 'allowed'; } catch { return 'denied'; }
  };

  it('lets a member block somebody, under the id the rules can find', async () => {
    expect(await put(as(BLOCKER), 'blocks', idFor(BLOCKER, TARGET), block())).toBe('allowed');
  });

  it('REFUSES A BLOCK WRITTEN AS SOMEBODY ELSE, UNDER ANOTHER ID, OR ON YOURSELF', async () => {
    expect(await put(as('mallory'), 'blocks', idFor(BLOCKER, TARGET), block()),
      'a block can be planted on somebody else\'s behalf').toBe('denied');
    expect(await put(as(BLOCKER), 'blocks', 'any-id', block()),
      'the id is what blockedEither looks up; a free id is a block nothing finds').toBe('denied');
    expect(await put(as(BLOCKER), 'blocks', idFor(BLOCKER, BLOCKER), block({ targetUid: BLOCKER })))
      .toBe('denied');
    expect(await put(as(BLOCKER), 'blocks', idFor(BLOCKER, TARGET), block({ note: 'x' })),
      'an unlisted field').toBe('denied');
    expect(await put(asGuest('g1'), 'blocks', idFor('g1', TARGET), block({ blockerUid: 'g1' })),
      'a guest').toBe('denied');
  });

  it('ONLY THE BLOCKER CAN SEE OR REMOVE IT — the blocked person cannot learn of it', async () => {
    await seed('blocks', idFor(BLOCKER, TARGET), block());
    expect(await attemptGetDoc(as(TARGET), 'blocks', idFor(BLOCKER, TARGET))).toBe('denied');
    expect(await attemptGetDoc(as(BLOCKER), 'blocks', idFor(BLOCKER, TARGET))).toBe('allowed');
    expect(await attemptDelete(as(TARGET), 'blocks', idFor(BLOCKER, TARGET))).toBe('denied');
    expect(await attemptDelete(as(BLOCKER), 'blocks', idFor(BLOCKER, TARGET))).toBe('allowed');
  });

  describe('a friend request', () => {
    const request = (from, to) => ({ fromUid: from, toUid: to, status: 'pending', createdAt: new Date() });
    beforeEach(async () => {
      await seed('users', BLOCKER, { coins: 100 });
      await seed('users', TARGET, { coins: 100 });
    });
    it('goes through with no block (the control)', async () => {
      expect(await put(as(TARGET), 'friendRequests', idFor(TARGET, BLOCKER), request(TARGET, BLOCKER)))
        .toBe('allowed');
    });
    it('IS REFUSED FROM THE BLOCKED PERSON, AND FROM THE BLOCKER TOO', async () => {
      await seed('blocks', idFor(BLOCKER, TARGET), block());
      expect(await put(as(TARGET), 'friendRequests', idFor(TARGET, BLOCKER), request(TARGET, BLOCKER)),
        'the blocked person can still knock').toBe('denied');
      expect(await put(as(BLOCKER), 'friendRequests', idFor(BLOCKER, TARGET), request(BLOCKER, TARGET)),
        'blocking somebody and then adding them is a contradiction').toBe('denied');
    });
  });

  describe('a game invite', () => {
    const invite = (from, to) => ({ fromUid: from, toUid: to, game: 'golf', roomCode: 'ABC123', createdAt: new Date() });
    it('REACHES ONLY A FRIEND', async () => {
      await seed('users', TARGET, { coins: 100, friendUids: [] });
      expect(await put(as(BLOCKER), 'gameInvites', 'i1', invite(BLOCKER, TARGET)),
        'any account could drop a room code on any uid').toBe('denied');
      await seed('users', TARGET, { coins: 100, friendUids: [BLOCKER] });
      expect(await put(as(BLOCKER), 'gameInvites', 'i2', invite(BLOCKER, TARGET))).toBe('allowed');
    });
    it('and not a friend who has blocked you', async () => {
      await seed('users', BLOCKER, { coins: 100, friendUids: [TARGET] });
      await seed('blocks', idFor(BLOCKER, TARGET), block());
      expect(await put(as(TARGET), 'gameInvites', 'i3', invite(TARGET, BLOCKER))).toBe('denied');
    });
  });

  describe('a direct message', () => {
    const THREAD = [BLOCKER, TARGET].sort().join('_');
    const msg = (uid) => ({ uid, text: 'hi', createdAt: new Date() });
    beforeEach(async () => { await seed('dmThreads', THREAD, { uids: [BLOCKER, TARGET].sort() }); });
    it('goes through with no block (the control)', async () => {
      expect(await attemptSetSub(as(TARGET), 'dmThreads', THREAD, 'messages', 'm1', msg(TARGET))).toBe('allowed');
    });
    it('IS REFUSED INTO A THREAD THAT OUTLIVED THE FRIENDSHIP, once either side blocks', async () => {
      // The thread exists, so the friendship check at creation is long past.
      // Before blocks, this message was accepted for ever.
      await seed('blocks', idFor(BLOCKER, TARGET), block());
      expect(await attemptSetSub(as(TARGET), 'dmThreads', THREAD, 'messages', 'm2', msg(TARGET)),
        'the blocked person can keep messaging').toBe('denied');
      expect(await attemptSetSub(as(BLOCKER), 'dmThreads', THREAD, 'messages', 'm3', msg(BLOCKER)),
        'the blocker can keep messaging').toBe('denied');
    });
  });
});

describe('a display name has a length', () => {
  // Forty is any real name; a paragraph in a leaderboard row is not a name.
  const long = 'x'.repeat(41);
  const fine = 'x'.repeat(40);
  it('bounds it on update', async () => {
    await seed('users', PLAYER, { coins: 100, displayName: 'Me' });
    expect(await attempt(as(PLAYER), 'users', PLAYER, { displayName: long })).toBe('denied');
    expect(await attempt(as(PLAYER), 'users', PLAYER, { displayName: fine })).toBe('allowed');
  });
  it('and on create', async () => {
    const put = async (name) => {
      try { await setDoc(doc(as(PLAYER), 'users', PLAYER), { coins: 100, displayName: name }); return 'allowed'; }
      catch { return 'denied'; }
    };
    expect(await put(long)).toBe('denied');
    expect(await put(fine)).toBe('allowed');
  });
});

describe('a report says what kind it is, briefly', () => {
  const put = async (data) => {
    try { await setDoc(doc(as('r1'), 'photoReports', 'r1_t1'), { reporterUid: 'r1', targetUid: 't1', ...data }); return 'allowed'; }
    catch { return 'denied'; }
  };
  it('accepts a kind and refuses a long one', async () => {
    expect(await put({ kind: 'name' })).toBe('allowed');
    expect(await put({ kind: 'x'.repeat(13) })).toBe('denied');
  });
});

describe('Word Hunt room chat', () => {
  // The fourth room collection to get chat. Same validator as the other
  // three, checked here because a match block that is not there is a chat
  // that is silently refused on every phone.
  const ROOM = 'WHROOM';
  const send = async (db, data, id = 'm1') => {
    try {
      await setDoc(doc(db, 'wordHuntRooms', ROOM, 'chat', id), { ...data, createdAt: serverTimestamp() });
      return 'allowed';
    } catch { return 'denied'; }
  };
  it('lets a player say something as themselves', async () => {
    expect(await send(as(PLAYER), { uid: PLAYER, text: 'hello' }), 'Word Hunt rooms have no chat rule').toBe('allowed');
  });
  it('refuses a message under somebody else\'s uid, or carrying a name', async () => {
    expect(await send(as(PLAYER), { uid: OTHER, text: 'hello' })).toBe('denied');
    expect(await send(as(PLAYER), { uid: PLAYER, text: 'hello', name: 'Grant' })).toBe('denied');
  });
  it('is readable by a signed-in player and not by a signed-out one', async () => {
    await seedSub('wordHuntRooms', ROOM, 'chat', 'm0', { uid: PLAYER, text: 'hi' });
    expect(await attemptGetDoc(as(OTHER), 'wordHuntRooms', ROOM, 'chat', 'm0')).toBe('allowed');
    expect(await attemptGetDoc(env.unauthenticatedContext().firestore(), 'wordHuntRooms', ROOM, 'chat', 'm0')).toBe('denied');
  });
});

describe('blackjack table chat', () => {
  const send = async (db, data, id = 'm1') => {
    try {
      await setDoc(doc(db, 'blackjackTables', 'main', 'chat', id), { ...data, createdAt: serverTimestamp() });
      return 'allowed';
    } catch { return 'denied'; }
  };
  it('lets a player say something as themselves, and nothing as anybody else', async () => {
    expect(await send(as(PLAYER), { uid: PLAYER, text: 'hit me' }), 'the table has no chat rule').toBe('allowed');
    expect(await send(as(PLAYER), { uid: OTHER, text: 'hit me' })).toBe('denied');
    expect(await send(as(PLAYER), { uid: PLAYER, text: 'x'.repeat(301) })).toBe('denied');
  });
});

describe('an Uncommon loot box open, at its real price', () => {
  // The rule lists box prices as literals and was left at 5,000 when the
  // catalogue moved the Uncommon box to 7,000; every Uncommon open that
  // granted an item was refused. lootBox.test.js now pins the set; this is
  // the engine agreeing.
  it('GRANTS AN ITEM FOR 7,000, and refuses the old 5,000', async () => {
    await seed('users', PLAYER, { coins: 20000, inventory: [], lootOpens: 3, lootLastOpenAt: agoSeconds(60) });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(-7000), inventory: arrayUnion('tg_hat_shell'), lootOpens: increment(1), lootLastOpenAt: serverTimestamp(),
    }), 'the Uncommon box cannot be opened').toBe('allowed');
    await seed('users', PLAYER, { coins: 20000, inventory: [], lootOpens: 3, lootLastOpenAt: agoSeconds(60) });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(-5000), inventory: arrayUnion('tg_hat_shell'), lootOpens: increment(1), lootLastOpenAt: serverTimestamp(),
    })).toBe('denied');
  });
});

describe('a friendship is an accepted request', () => {
  // Any account could write friendships/{me_victim} and appear in the
  // victim's friends list. The rule now reads friendRequests/{other}_{me}:
  // the other person must have asked, and asked YOU.
  const ME = 'acceptor'; const THEM = 'requester';
  const pair = [ME, THEM].sort().join('_');
  const put = async (db, data) => {
    try { await setDoc(doc(db, 'friendships', pair), data); return 'allowed'; } catch { return 'denied'; }
  };
  const friendship = (over = {}) => ({ uids: [ME, THEM].sort(), createdAt: new Date(), ...over });

  it('goes through when the other person asked and you accept', async () => {
    await seed('friendRequests', `${THEM}_${ME}`, { fromUid: THEM, toUid: ME, status: 'pending' });
    expect(await put(as(ME), friendship()), 'accepting a real request is refused').toBe('allowed');
  });

  it('REFUSES A FORGED PAIR: no request, or only a request you sent yourself', async () => {
    expect(await put(as(ME), friendship()), 'a friendship with no request behind it').toBe('denied');
    await seed('friendRequests', `${ME}_${THEM}`, { fromUid: ME, toUid: THEM, status: 'pending' });
    expect(await put(as(ME), friendship()), 'you can accept your own request on their behalf').toBe('denied');
  });

  it('refuses a pair of three, a pair of one, or an extra field', async () => {
    await seed('friendRequests', `${THEM}_${ME}`, { fromUid: THEM, toUid: ME, status: 'pending' });
    const tri = async () => { try { await setDoc(doc(as(ME), 'friendships', 'tri'), { uids: [ME, THEM, 'victim'], createdAt: new Date() }); return 'allowed'; } catch { return 'denied'; } };
    expect(await tri()).toBe('denied');
    expect(await put(as(ME), friendship({ uids: [ME, ME] }))).toBe('denied');
    expect(await put(as(ME), friendship({ note: 'x' }))).toBe('denied');
  });
});

/**
 * ── THE EASTER EGG ATTEMPT LOG ──────────────────────────────────────────────
 *
 * `eggAttempts/{uid}` is the admin-only record of who has been hunting the
 * egg and the farthest of the three steps they reached. "Only for admin to
 * see" is a RULE here, not a check in the panel: the Firebase config is in
 * every phone's bundle, so a player could read any collection they liked from
 * a twenty-line script if the rule let them.
 *
 * `best` is a number the browser chose, and no rule can referee eighteen taps.
 * That is safe for exactly one reason — NOTHING IS PAID ON IT — and these
 * cases bound what is left: whose row it is, what shape it may be, and that
 * the farthest cannot be walked backwards. The long form is in
 * docs/firestore-rules-notes.md under "the easter egg attempt log".
 */
describe('the easter egg attempt log', () => {
  const asGuest = (uid) => env.authenticatedContext(uid, {
    email: `${uid}@example.com`,
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore();

  const row = (over = {}) => ({ best: 1, tries: 1, at: serverTimestamp(), ...over });

  const put = async (db, id, data) => {
    try { await setDoc(doc(db, 'eggAttempts', id), data, { merge: true }); return 'allowed'; }
    catch { return 'denied'; }
  };

  const seedRow = (uid, best, tries) => seed('eggAttempts', uid, {
    best, tries, at: new Date(),
  });

  it('A PLAYER MAY WRITE THEIR OWN ROW', async () => {
    expect(await put(as(PLAYER), PLAYER, row())).toBe('allowed');
    expect((await readAsAdmin('eggAttempts', PLAYER)).best).toBe(1);
  });

  it('AND NOBODY ELSE\'S, so the log cannot be written about somebody', async () => {
    // Without this a player could put a row under a sibling's uid claiming
    // they found it, and the panel would say so in their name.
    expect(await put(as(OTHER), PLAYER, row())).toBe('denied');
  });

  it('WHAT THE CLIENT ACTUALLY DOES, WHICH IS READ AND THEN WRITE', async () => {
    /**
     * THE BUG THIS EXISTS FOR, and it shipped. The panel showed exactly one
     * hunter — the admin — while a player who had genuinely reached step one
     * left no row at all.
     *
     * The cause was `allow read: if isAdminEmail()` and nothing else.
     * recordEggStep() fetches the row before writing, because the rule refuses
     * a `best` that falls and the client has to know the stored watermark to
     * avoid writing under it. That fetch was refused for every non-admin, the
     * module's catch swallowed it exactly as designed, and nobody was ever
     * logged. The admin worked because the admin could read.
     *
     * EVERY OTHER CASE IN THIS DESCRIBE PASSED THROUGHOUT, including one that
     * asserted a player may not read their own row — which is the bug, written
     * down as a requirement and ticked off. They all tested one operation at a
     * time, and the feature is two.
     *
     * So this one is the SEQUENCE, in the order the module performs it.
     */
    const asPlayer = as(PLAYER);
    const ref = doc(asPlayer, 'eggAttempts', PLAYER);

    let read = 'denied';
    try { await getDoc(ref); read = 'allowed'; } catch { /* stays denied */ }
    expect(read, 'the client cannot read the watermark it is required to respect')
      .toBe('allowed');

    expect(await put(asPlayer, PLAYER, row()), 'and then cannot write the row')
      .toBe('allowed');
    expect((await readAsAdmin('eggAttempts', PLAYER)).best).toBe(1);
  });

  it('a player may fetch THEIR OWN row and nobody else\'s', async () => {
    await seedRow(PLAYER, 2, 3);
    const get = async (db, id) => {
      try { await getDoc(doc(db, 'eggAttempts', id)); return 'allowed'; }
      catch { return 'denied'; }
    };
    expect(await get(as(PLAYER), PLAYER), 'a player cannot read the row they wrote')
      .toBe('allowed');
    expect(await get(as(OTHER), PLAYER), 'another player can read somebody\'s row')
      .toBe('denied');
    expect(await get(as('owner9', ADMIN_EMAIL), PLAYER)).toBe('allowed');
  });

  it('BUT ONLY AN ADMIN MAY LIST IT, which is the whole "only for admin to see"', async () => {
    /**
     * The panel's read is a LIST over the collection, and that is the one that
     * has to stay shut: fetching the single document about yourself tells you
     * what your own phone just wrote, while enumerating the collection is the
     * log. Firestore judges `get` and `list` separately, which is what lets
     * the client have the first without anybody getting the second.
     *
     * Sabotage: widen `allow list` to `request.auth != null` and the second of
     * these comes back allowed. The panel being behind an admin check in
     * Settings does nothing about a script.
     */
    await seedRow(PLAYER, 2, 3);
    await seedRow(OTHER, 1, 1);
    const list = async (db) => {
      try { await getDocs(collection(db, 'eggAttempts')); return 'allowed'; }
      catch { return 'denied'; }
    };
    expect(await list(as('owner9', ADMIN_EMAIL))).toBe('allowed');
    expect(await list(as(PLAYER)), 'a player can enumerate everybody who has been hunting')
      .toBe('denied');
  });

  it('THE FARTHEST CANNOT BE WALKED BACKWARDS', async () => {
    /**
     * "What the farthest step they have gotten is." The taps keep working
     * after the prize is paid, and somebody idly tapping the sound button
     * five more times would otherwise rewrite a 3 as a 1 — which makes the
     * one column the panel exists for a lie.
     *
     * Sabotage: drop the `best >= resource.data.best` clause and the first of
     * these comes back allowed.
     */
    await seedRow(PLAYER, 3, 4);
    expect(await put(as(PLAYER), PLAYER, row({ best: 1, tries: 5 })))
      .toBe('denied');
    expect(await put(as(PLAYER), PLAYER, row({ best: 3, tries: 5 })))
      .toBe('allowed');
  });

  it('and tries may only go up by one, so it counts runs and not writes', async () => {
    await seedRow(PLAYER, 1, 1);
    expect(await put(as(PLAYER), PLAYER, row({ best: 2, tries: 99 })),
      'a player can spin the run counter').toBe('denied');
    expect(await put(as(PLAYER), PLAYER, row({ best: 2, tries: 1 })),
      'the counter can be held still while best climbs').toBe('denied');
    expect(await put(as(PLAYER), PLAYER, row({ best: 2, tries: increment(1) })))
      .toBe('allowed');
    expect((await readAsAdmin('eggAttempts', PLAYER)).tries).toBe(2);
  });

  it('a first row starts the count at one', async () => {
    expect(await put(as(PLAYER), PLAYER, row({ tries: 7 })),
      'a brand-new row claimed seven runs').toBe('denied');
    expect(await put(as(PLAYER), PLAYER, row({ tries: increment(1) })))
      .toBe('allowed');
  });

  it('REFUSES A STEP THAT CANNOT EXIST', async () => {
    // Three steps. A row claiming step 9 would sort to the top of the panel
    // for ever, above everybody who actually found it.
    for (const best of [0, -1, 4, 99, 1.5, '2', true]) {
      expect(await put(as(PLAYER), PLAYER, row({ best })),
        `best ${String(best)} was accepted`).toBe('denied');
    }
  });

  it('REFUSES ANY FIELD IT DOES NOT NAME, so the row cannot carry a payload', async () => {
    // Three fields and no free-form strings. Without hasOnly this is a
    // player-writable, admin-read document, which is a note-passing channel
    // with an audience of one.
    expect(await put(as(PLAYER), PLAYER, row({ note: 'read this' }))).toBe('denied');
    expect(await put(as(PLAYER), PLAYER, row({ name: 'Somebody Else' })),
      'a name can be denormalised into the row').toBe('denied');
    expect(await put(as(PLAYER), PLAYER, row({ coins: 1000000 }))).toBe('denied');
  });

  it('REFUSES A STAMP THE WRITER CHOSE', async () => {
    // Every other log in this file uses request.time, and for the same reason:
    // a time the writer supplied cannot say WHEN somebody was hunting, which
    // is most of what the column is for.
    expect(await put(as(PLAYER), PLAYER, row({ at: new Date('2020-01-01') })))
      .toBe('denied');
  });

  it('REFUSES A GUEST, whose account is gone when the tab closes', async () => {
    // A log that fills with rows nobody can put a name to is a log nobody
    // reads — the same reasoning the error panel's resolved/unresolved split
    // is there for.
    expect(await put(asGuest('ghost1'), 'ghost1', row())).toBe('denied');
  });

  it('and a signed-out stranger entirely', async () => {
    const anon = env.unauthenticatedContext().firestore();
    expect(await put(anon, PLAYER, row())).toBe('denied');
  });

  it('A PLAYER CANNOT DELETE THEIR ROW, but an admin can', async () => {
    // Write-once-ish, like every other log here: somebody who got two steps
    // in and would rather nobody knew must not be able to tidy it away.
    await seedRow(PLAYER, 2, 1);
    expect(await attemptDelete(as(PLAYER), 'eggAttempts', PLAYER)).toBe('denied');
    expect(await attemptDelete(as('owner9', ADMIN_EMAIL), 'eggAttempts', PLAYER))
      .toBe('allowed');
  });

  it('IS NOT A COIN PATH, which is the only reason any of the above is enough', async () => {
    /**
     * The honest statement. A player CAN write `best: 3` without doing the
     * taps — no rule can tell. What makes that worth nothing is that the
     * payout is bounded on the user document, by a Cloud Function, inside a
     * transaction, and never reads this collection.
     *
     * So the thing to protect is not `best`; it is the separation. A write
     * here must not be able to touch coins, and the egg's own stamp must stay
     * refused on the user document even for somebody with a perfect row.
     */
    await seedRow(PLAYER, 3, 1);
    await seed('users', PLAYER, { coins: 500 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, { coins: 10000000000 }),
      'a row in the attempt log came with coins').toBe('denied');
    expect(await attempt(as(PLAYER), 'users', PLAYER, { eggFoundAt: new Date() }),
      'a row in the attempt log let the stamp be written').toBe('denied');
  });
});

/**
 * ── THE EASTER EGG'S CROWN ──────────────────────────────────────────────────
 *
 * `eggFirstFinder/state` is the document that decides whether a claim is worth
 * 150,000,000 or 25,000. Whoever holds it has taken the only first-finder
 * prize the game will ever pay.
 *
 * So the rule on it is the strictest in this file: NOBODY WRITES IT. The
 * claimEasterEgg Cloud Function sets it through the Admin SDK, which bypasses
 * rules entirely, inside the same transaction that pays for it. A client that
 * could create it would hand itself the crown; one that could delete it would
 * put a twenty-five-billion-coin prize back on the table for the taking, over
 * and over.
 */
describe('the easter egg crown', () => {
  const asGuest = (uid) => env.authenticatedContext(uid, {
    email: `${uid}@example.com`,
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore();

  const seedCrown = () => seed('eggFirstFinder', 'state', {
    uid: OTHER, name: 'Charlotte', at: new Date(),
  });

  const write = async (db, data) => {
    try { await setDoc(doc(db, 'eggFirstFinder', 'state'), data, { merge: true }); return 'allowed'; }
    catch { return 'denied'; }
  };
  const read = async (db) => {
    try { await getDoc(doc(db, 'eggFirstFinder', 'state')); return 'allowed'; }
    catch { return 'denied'; }
  };

  it('NOBODY MAY CREATE IT — that would be claiming the crown', async () => {
    /**
     * Sabotage: change `allow write: if false` to anything a player satisfies
     * and this comes back allowed. There is no shape check to fall back on,
     * because the document's EXISTENCE is the whole bound; a player who can
     * write it at all can name themselves the first finder and leave every
     * real finder on 25,000.
     */
    const mine = { uid: PLAYER, name: 'Me', at: new Date() };
    expect(await write(as(PLAYER), mine)).toBe('denied');
    expect(await write(asGuest('ghost1'), mine)).toBe('denied');
    expect(await write(env.unauthenticatedContext().firestore(), mine)).toBe('denied');
  });

  it('AND AN ADMIN MAY NOT SET IT EITHER, which is deliberate', async () => {
    /**
     * SETTING the crown stays nobody's, admin included, and the reason is
     * that it is not a setting — it is the record of something that happened,
     * written by the transaction that paid for it. An admin who could write
     * it could hand a named account twenty-five billion by fiat, with no coin
     * line anywhere to show it.
     *
     * They are not locked out of anything: the grant button already writes
     * any number to any balance, and it logs.
     */
    expect(await write(as('owner9', ADMIN_EMAIL), { uid: 'owner9', name: 'Me' }))
      .toBe('denied');
    // And not by editing one that exists, which is the same write with the
    // crown moved off somebody who earned it.
    await seedCrown();
    expect(await write(as('owner9', ADMIN_EMAIL), { name: 'Me' })).toBe('denied');
  });

  it('BUT AN ADMIN MAY CLEAR IT, which puts the big prize back', async () => {
    /**
     * "As an admin, I should be able to reset the main Easter egg prize to 25
     * billion whenever."
     *
     * Deleting is allowed where writing is not, and the difference is the
     * whole argument: a delete NAMES NOBODY and moves nothing. It only makes
     * the next claim the first one again, and that claim still goes through
     * claimEasterEgg, is still bounded once per account by `eggFoundAt`, and
     * still writes its own coinLog line — so the Coin Tracker shows a second
     * first-finder prize against whoever actually earned it.
     *
     * Sabotage: take `allow delete` back out and the admin case fails; widen
     * it past isAdminEmail and the player case does.
     */
    await seedCrown();
    expect(await attemptDelete(as(PLAYER), 'eggFirstFinder', 'state'),
      'a player can put the big prize back for themselves').toBe('denied');
    expect(await attemptDelete(asGuest('ghost2'), 'eggFirstFinder', 'state')).toBe('denied');
    expect(await attemptDelete(as('owner9', ADMIN_EMAIL), 'eggFirstFinder', 'state'))
      .toBe('allowed');
    expect(await readAsAdmin('eggFirstFinder', 'state'),
      'the crown survived the admin clearing it').toEqual({});
  });

  it('and clearing it is not a way to GRANT it, only to free it', async () => {
    // The shape that would undo the whole argument: delete, then create one
    // naming yourself. The create half stays shut, so an admin can free the
    // prize and cannot decide who gets it.
    await seedCrown();
    expect(await attemptDelete(as('owner9', ADMIN_EMAIL), 'eggFirstFinder', 'state'))
      .toBe('allowed');
    expect(await write(as('owner9', ADMIN_EMAIL), { uid: 'owner9', name: 'Me' }),
      'an admin wrote themselves the crown in two steps').toBe('denied');
  });

  it('and overwriting an existing crown is refused too', async () => {
    // Taking it off somebody who earned it is the same write as granting it.
    await seedCrown();
    expect(await write(as(PLAYER), { uid: PLAYER, name: 'Me' })).toBe('denied');
    expect((await readAsAdmin('eggFirstFinder', 'state')).uid).toBe(OTHER);
  });

  it('an admin may READ it, and a player may not', async () => {
    // The player's half arrives in the claim response, from the function, so
    // nothing on a phone ever needs to read this. The admin panel does.
    await seedCrown();
    expect(await read(as('owner9', ADMIN_EMAIL))).toBe('allowed');
    expect(await read(as(PLAYER)), 'a player can read the crown directly').toBe('denied');
  });

  it('AND THE CROWN IS NOT A WAY TO REACH THE COINS', async () => {
    // The honest end of it: the document decides an amount, and the amount is
    // paid by the Admin SDK. Holding or forging it buys nothing on the user
    // document, which is where the money actually is.
    await seedCrown();
    // SEEDED WITH THE STAMP ALREADY SET, which the first version of this case
    // was not — and deleting a field that is not there is an empty write, so
    // it matched the plain profile edit and came back allowed. The case was
    // passing judgement on nothing.
    await seed('users', PLAYER, { coins: 500, eggFoundAt: new Date() });
    expect(await attempt(as(PLAYER), 'users', PLAYER, { coins: 150000000 }))
      .toBe('denied');
    expect(await attempt(as(PLAYER), 'users', PLAYER, { eggFoundAt: deleteField() }))
      .toBe('denied');
  });
});
