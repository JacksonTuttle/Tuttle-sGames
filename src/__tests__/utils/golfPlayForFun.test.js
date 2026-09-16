/**
 * golfPlayForFun.test.js — golf you can play as much as you like, that pays.
 *
 * Golf already had Practice Round: today's five holes, unlimited, worth
 * nothing. This is the other half — a fresh course every time, and it pays the
 * ordinary per-hole rate. The two are easy to confuse and MUST NOT be merged,
 * for a reason worth stating once:
 *
 *   practice is today's course, so paying for it would be paying somebody to
 *   rehearse the exact holes they are about to be scored on;
 *   for fun PAYS, so it must never be a course anyone can memorise.
 *
 * That is why one deals randomly and the other does not, and most of what
 * follows is about keeping those two properties nailed to each other.
 *
 * THE CAP IS THE FEATURE. Play for Fun is the only faucet in the app bounded
 * by nothing you have to wait for — you can start another round the instant
 * one ends. The per-hole rate and the rule's cooldown bound the RATE, and a
 * rate is not a limit; the running daily total is what turns it into one.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';

const h = vi.hoisted(() => ({ user: {}, writes: [], readFails: false, writeFails: false, guest: false }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => h.guest }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ path: `${col}/${id}`, col, id }),
  getDoc: async () => {
    if (h.readFails) throw new Error('offline');
    return { exists: () => true, data: () => h.user };
  },
  updateDoc: async (ref, data) => {
    if (h.writeFails) throw new Error('permission-denied');
    h.writes.push({ path: ref.path, data });
  },
  collection: vi.fn(), setDoc: vi.fn(), deleteDoc: vi.fn(), getDocs: vi.fn(),
  writeBatch: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(),
  limit: vi.fn(), onSnapshot: vi.fn(), runTransaction: vi.fn(),
  increment: (n) => ({ __increment: n }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
}));

const golf = await import('../../utils/golf/dailyGolf');
const {
  GOLF_FUN_DAILY_COIN_CAP, funCoinsForHole, coinsForDiff,
} = await import('../../pages/games/dailyGolf/utils/scoring');
const { HOLES } = await import('../../pages/games/dailyGolf/utils/courses');

const today = () => golf.todayDateStr();
const lastWrite = () => h.writes[h.writes.length - 1];

beforeEach(() => {
  h.writes.length = 0;
  h.readFails = false;
  h.writeFails = false;
  h.guest = false;
  // A stamp from a minute ago: the total is keyed on the day of the last
  // award's SERVER stamp now, not on the date string (see sameRulesDay).
  h.user = { coins: 5000, dgLastHoleAwardAt: { toMillis: () => Date.now() - 60000 }, dgFunDate: today(), dgFunEarnedToday: 0 };
});

describe('what a for-fun hole is worth', () => {
  it('pays the same as a scored hole while there is allowance left', () => {
    // "They can still earn coins this way too like normal" — the same rates,
    // not a discounted shadow of them.
    for (const diff of [0, -1, -2, -3, -4]) {
      expect(funCoinsForHole(diff, 0)).toBe(coinsForDiff(diff));
    }
  });

  it('pays nothing for a hole over par, same as a scored round', () => {
    expect(funCoinsForHole(1, 0)).toBe(0);
    expect(funCoinsForHole(5, 0)).toBe(0);
  });

  it('trims the last hole to whatever is left rather than overshooting', () => {
    // The edge that matters: 30 left and a 150-coin albatross pays 30, not
    // 150 and not nothing.
    expect(funCoinsForHole(-3, GOLF_FUN_DAILY_COIN_CAP - 30)).toBe(30);
    expect(funCoinsForHole(-3, GOLF_FUN_DAILY_COIN_CAP)).toBe(0);
    expect(funCoinsForHole(-3, GOLF_FUN_DAILY_COIN_CAP + 999)).toBe(0);
  });
});

describe('paying one out', () => {
  it('credits the coins and carries the running daily total in the same write', () => {
    // The total has to ride along, because that is what the rule checks: it
    // must land on exactly the old total plus this payout.
    return golf.awardFunGolfHole('me', -1).then(({ paid, status }) => {
      expect(paid).toBe(45);
      expect(status).toBe('paid');
      expect(lastWrite().data).toMatchObject({
        coins: { __increment: 45 },
        dgFunDate: today(),
        dgFunEarnedToday: 45,
      });
    });
  });

  it('stamps SERVER time, which is the only unforgeable part of the write', async () => {
    await golf.awardFunGolfHole('me', 0);
    expect(lastWrite().data.dgLastHoleAwardAt).toEqual({ __serverTimestamp: true });
  });

  it('adds to an existing total rather than restarting it', async () => {
    h.user.dgFunEarnedToday = 400;
    await golf.awardFunGolfHole('me', -2);
    expect(lastWrite().data.dgFunEarnedToday).toBe(490);
  });

  it('starts a new day from zero — it is a DAILY allowance, not a lifetime one', async () => {
    // The day is the last award's stamp, and this one is two days old. A
    // stale date string alone no longer counts — see the test below.
    h.user = { coins: 5000, dgLastHoleAwardAt: { toMillis: () => Date.now() - 2 * 86400000 }, dgFunDate: '2020-01-01', dgFunEarnedToday: GOLF_FUN_DAILY_COIN_CAP };
    await golf.awardFunGolfHole('me', -1);
    expect(lastWrite().data.dgFunEarnedToday).toBe(45);
    expect(lastWrite().data.dgFunDate).toBe(today());
  });

  it('[sweep] does NOT start over on a new date string with today\'s stamp behind it', async () => {
    // The hole the security sweep named on the daily bonus, in this ledger's
    // clothes: the date was the writer's to choose. Same-day stamp, stale
    // string, spent allowance - nothing to pay.
    h.user = { coins: 5000, dgLastHoleAwardAt: { toMillis: () => Date.now() - 60000 }, dgFunDate: '2020-01-01', dgFunEarnedToday: GOLF_FUN_DAILY_COIN_CAP };
    const r = await golf.awardFunGolfHole('me', -3);
    expect(r).toMatchObject({ paid: 0, status: 'capped' });
    expect(h.writes).toHaveLength(0);
  });

  it('writes nothing at all once the day is spent', async () => {
    h.user.dgFunEarnedToday = GOLF_FUN_DAILY_COIN_CAP;
    const r = await golf.awardFunGolfHole('me', -3);
    expect(r).toMatchObject({ paid: 0, status: 'capped' });
    expect(h.writes).toHaveLength(0);
  });

  it('tells "capped" and "nothing to pay" apart', async () => {
    // Different sentences on screen. "That's today's limit", told to somebody
    // nowhere near the limit, is a second wrong answer on top of no coins.
    const overPar = await golf.awardFunGolfHole('me', 2);
    expect(overPar.status).toBe('none');
    h.user.dgFunEarnedToday = GOLF_FUN_DAILY_COIN_CAP;
    expect((await golf.awardFunGolfHole('me', -1)).status).toBe('capped');
  });

  it('pays NOTHING on a failed read, rather than handing back the whole allowance', async () => {
    // The bug this shape exists to prevent: treating an unreadable total as
    // zero would refresh the full allowance on every hole for anyone whose
    // reads keep failing.
    h.readFails = true;
    const r = await golf.awardFunGolfHole('me', -3);
    expect(r.paid).toBe(0);
    expect(h.writes).toHaveLength(0);
  });

  it('never throws when the write is refused — a hole is not lost over coins', async () => {
    h.writeFails = true;
    await expect(golf.awardFunGolfHole('me', -1)).resolves.toMatchObject({ paid: 0, status: 'refused' });
  });

  it('pays a guest nothing, who holds no balance by design', async () => {
    h.guest = true;
    expect((await golf.awardFunGolfHole('me', -3)).paid).toBe(0);
    expect(h.writes).toHaveLength(0);
  });

  it('cannot be walked past the cap one hole at a time', async () => {
    // The whole claim, played out: keep sinking albatrosses until the writes
    // stop, and check the total never clears the cap.
    let earned = 0;
    for (let i = 0; i < 200; i++) {
      h.user.dgFunEarnedToday = earned;
      const { paid } = await golf.awardFunGolfHole('me', -3);
      earned += paid;
    }
    expect(earned).toBe(GOLF_FUN_DAILY_COIN_CAP);
  });
});

describe('the course is a fresh one every time', () => {
  it('deals five holes', () => {
    expect(golf.getFunHoles(HOLES)).toHaveLength(5);
  });

  it('is DIFFERENT each call — the mode pays, so it must not be memorisable', () => {
    const names = new Set();
    for (let i = 0; i < 40; i++) {
      names.add(golf.getFunHoles(HOLES).map(x => x.name).join('|'));
    }
    expect(names.size, 'the for-fun course repeats').toBeGreaterThan(35);
  });

  it('is not today\'s course, which is what Practice Round is for', () => {
    const daily = golf.getDailyHoles(today(), HOLES).slice(0, 5).map(x => x.name).join('|');
    let same = 0;
    for (let i = 0; i < 40; i++) {
      if (golf.getFunHoles(HOLES).map(x => x.name).join('|') === daily) same += 1;
    }
    expect(same).toBe(0);
  });

  it('draws from the real catalogue, so the holes are ones that exist', () => {
    const known = new Set(HOLES.map(x => x.name));
    for (const hole of golf.getFunHoles(HOLES)) expect(known.has(hole.name)).toBe(true);
  });

  it('can be pinned for a test, and is then stable', () => {
    const a = golf.getFunHoles(HOLES, () => 'fixed').map(x => x.name);
    const b = golf.getFunHoles(HOLES, () => 'fixed').map(x => x.name);
    expect(a).toEqual(b);
  });
});

describe('a throwaway round cannot damage the real one', () => {
  const page = fs.readFileSync('src/pages/games/dailyGolf/DailyGolfGame.jsx', 'utf8');

  it('never writes the day\'s saved progress', () => {
    // A for-fun round is a DIFFERENT course, so saving its position would
    // resume the daily on the wrong holes with the wrong strokes — and
    // clearing on its behalf would throw away a round somebody was midway
    // through. Both writes are behind the same guard.
    expect(page).toContain('if (!isPracticeRef.current) clearProgress(dateStr.current);');
    expect(page).toMatch(/if \(!isPracticeRef\.current\) \{\s*\n\s*saveProgress\(/);
  });

  it('never submits a score or claims a placement', () => {
    // isPracticeRef is the "not officially scored" flag and a for-fun round
    // sets it, so every submit path is already closed to it.
    expect(page).toContain('isPracticeRef.current = true;   // never submitted');
    expect(page).toContain('isFunRef.current = true;');
  });

  it('puts the day\'s own course back on the way out', () => {
    expect(page).toContain('dailyHolesRef');
    expect(page).toContain('leaveFunRound');
  });

  it('reports no challenge progress, which would otherwise be grindable', () => {
    const fn = page.slice(page.indexOf('if (isFunRef.current) {'));
    expect(fn.slice(0, 700)).not.toContain('reportGolfHole');
  });
});

describe('it has its own way in from the Games page', () => {
  // It used to live two screens deep inside the daily — past a menu whose
  // whole subject is the one round you get a day. The mode with nothing
  // gating it was the hardest one to reach.
  const games = fs.readFileSync('src/pages/GamesPage.jsx', 'utf8');
  const app = fs.readFileSync('src/App.jsx', 'utf8');
  const page = fs.readFileSync('src/pages/games/dailyGolf/DailyGolfGame.jsx', 'utf8');

  it('is a button on the Golf card, and one a guest may press', () => {
    expect(games).toContain('Play for Fun');
    // Ungated since 2.116: the for-fun round is open to guests (see
    // golfForFunGuest.test.jsx), so the button must not ask for an account.
    expect(games).toContain('go("/golf-for-fun")');
    expect(games).not.toContain('go("/golf-for-fun", "daily")');
  });

  it('has room to be seen — max-height is the clip, not just the animation', () => {
    // A third button under a 300px cap is simply invisible, which is the
    // quietest possible way to ship nothing.
    //
    // THIS TEST PASSED WHILE THE BUTTON WAS CUT OFF. It pinned the cap at
    // exactly "400px" — the number that had fitted three buttons — and 400
    // was 18px short of what four needed on a phone (418, measured in a
    // browser) and 59px short on a desktop (459). A test that asserts a
    // number nobody measured is decoration. The real check is browser-check's
    // home-open screen, which opens every card and fails the ship if a panel
    // is shorter than its content; this only keeps the cap from drifting back
    // under the height that run established.
    const card = games.slice(games.indexOf('GOLF (MINI GOLF) CARD'));
    const m = /maxHeight: dgOpen \? "(\d+)px"/.exec(card.slice(0, 2400));
    expect(m, 'the Golf card no longer caps its panel by number').not.toBeNull();
    expect(Number(m[1])).toBeGreaterThanOrEqual(560);
  });

  it('is routed behind the same gates as the daily, not looser ones', () => {
    // A new way in must not become a new level of access.
    const block = app.slice(app.indexOf('<Route element={<GameGate game="dailyGolf" />}>'));
    expect(block.slice(0, 700)).toContain('path="/golf-for-fun"');
    expect(block.slice(0, 700)).toContain('startInFun');
  });

  it('waits for boot before starting, so leaving puts the daily menu back', () => {
    expect(page).toContain('if (bootState !== \'menu\' && bootState !== \'already_played\') return;');
    expect(page).toContain('funBootedRef');
  });
});

describe('the client and the rule agree, or every payout is refused', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  const fn = rules.slice(rules.indexOf('function isValidGolfFunHoleAward'),
    rules.indexOf('function isValidGolfFunHoleAward') + 700);

  // The total lives in one shared helper now, dailyTotalOk, which every daily
  // ledger in the rules goes through.
  const total = rules.slice(rules.indexOf('function dailyTotalOk'));

  it('caps the day at the same number on both sides', () => {
    expect(fn).toContain(`dailyTotalOk(before, after, 'dgLastHoleAwardAt', 'dgFunEarnedToday', ${GOLF_FUN_DAILY_COIN_CAP})`);
    expect(total.slice(0, 600)).toContain('earned <= cap');
  });

  it('requires the running total to be exactly the old one plus this payout', () => {
    expect(total.slice(0, 600)).toContain("earned == prevEarned + (after.get('coins', 100) - before.get('coins', 100))");
  });

  it('resets the total when the day of the last STAMP changes, not the date string', () => {
    // dgFunDate used to decide it, and dgFunDate was the writer's to choose.
    expect(total.slice(0, 600)).toContain('sameCentralDayAsLastClaim(before.get(atF');
    expect(fn.slice(0, 300)).not.toContain('dgFunDate');
  });

  it('shares the official award\'s per-hole cap and cooldown', () => {
    // Reusing the hole rate is what stops a for-fun hole paying more than a
    // scored one, and sharing dgLastHoleAwardAt is what stops the two being
    // alternated to halve the cooldown.
    expect(fn).toContain('isValidGolfHoleRate(before, after)');
    expect(golf.awardFunGolfHole).toBeTypeOf('function');
    const util = fs.readFileSync('src/utils/golf/dailyGolf.js', 'utf8');
    expect(util).toContain('dgLastHoleAwardAt: serverTimestamp()');
  });

  it('writes exactly the field set the dispatcher admits', () => {
    // A field added on one side alone doesn't fail loudly — it fails as
    // permission-denied on every single for-fun hole.
    const branch = rules.slice(rules.indexOf("'dgLastHoleAwardAt', 'dgFunDate', 'dgFunEarnedToday'"));
    expect(branch.slice(0, 200)).toContain('isValidGolfFunHoleAward');
    return golf.awardFunGolfHole('me', -1).then(() => {
      expect(Object.keys(lastWrite().data).sort())
        .toEqual(['coins', 'dgFunDate', 'dgFunEarnedToday', 'dgLastHoleAwardAt']);
    });
  });

  it('keeps the new fields out of a free-form self-write', () => {
    const block = rules.match(/function protectedUserFields\(\)\s*\{(.*?)\n {4}\}/s)[1];
    expect(block).toContain("'dgFunDate'");
    expect(block).toContain("'dgFunEarnedToday'");
  });
});
