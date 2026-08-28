/**
 * store.test.js — baseStore, which is the only thing in Turtle Warfare that
 * spends coins.
 *
 * WHY THIS FILE EXISTS, and it is worth being blunt about it. The Headquarters
 * gate was added to the model, to the screen and to the store on the same day,
 * and it was tested in the first two. Deleting all three enforcement checks
 * from the store left 5,129 tests passing.
 *
 * That gap is the one that matters. The screen is advice — it disables a
 * button and shows a reason — and a screen is a copy of the rules that anybody
 * can be holding a stale version of. A phone that has had the tab open since
 * before the last Headquarters change, a tab restored from the background, a
 * second window: all of them render the old gate and all of them call the same
 * store. The store is where the coins actually leave, so the store is where a
 * refusal has to be real.
 *
 * Firestore is mocked to the thinnest thing that records writes, because what
 * is being asked is not "does this write the right document" but "did it write
 * at all" — a gate that charges you and then refuses is worse than no gate.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';

const w = vi.hoisted(() => ({
  users: [], bases: [], logs: [], deleted: [], raids: [],
  // What a `getDocs` should hand back, keyed by collection. The mock carries
  // the collection name through `collection`/`query` so a test can stock the
  // raids collection without also stocking the bases one — an admin reset that
  // deleted whatever the last query happened to return would pass a mock that
  // could not tell them apart.
  docs: {},
}));

vi.mock('firebase/firestore', () => {
  const rows = (name) => (w.docs[name] || []).map(d => ({
    id: d.id, data: () => d, ref: { col: name, id: d.id },
  }));
  return {
    // Both call shapes. `doc(db, 'raids', id)` names a document; the receipt
    // uses `doc(collection(db, 'raids'))` to get an auto-id, and without this
    // branch that ref carries no collection and the receipt is invisible here.
    doc: (a, col, id) => (col === undefined ? { col: a?.name, id: 'auto' } : { col, id }),
    collection: (_db, name) => ({ name }),
    query: (col, ...parts) => ({ name: col?.name, parts }),
    where: (f, op, v) => ({ where: [f, op, v] }),
    orderBy: () => ({}),
    limit: () => ({}),
    getDoc: async () => ({ exists: () => false, data: () => ({}) }),
    getDocs: async (q) => {
      // Honour the query's filters, so a test cannot pass by deleting rows the
      // real query would never have returned.
      let out = rows(q?.name);
      for (const p of q?.parts || []) {
        if (!p?.where) continue;
        const [field, , value] = p.where;
        out = out.filter(r => r.data()[field] === value);
      }
      return { docs: out, empty: out.length === 0, size: out.length };
    },
    onSnapshot: () => () => {},
    // Captured, not swallowed. The raid receipt is written through setDoc, and
    // it is the only place a defender's replay can come from.
    setDoc: async (ref, payload) => { if (ref?.col === 'raids') w.raids.push(payload); },
    deleteDoc: async (ref) => { w.deleted.push(`${ref.col}/${ref.id}`); },
    writeBatch: () => ({
      delete: (ref) => { w.deleted.push(`${ref.col}/${ref.id}`); },
      commit: async () => {},
    }),
    updateDoc: async (ref, payload) => {
      (ref.col === 'users' ? w.users : w.bases).push(payload);
    },
    increment: (n) => ({ inc: n }),
    serverTimestamp: () => ({ ts: true }),
  };
});
vi.mock('../../../firebase', () => ({ db: {} }));
vi.mock('../../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../../utils/economy/coinLog', () => ({ logCoins: (x) => w.logs.push(x) }));

const S = await import('../../../utils/warfare/baseStore');
const B = await import('../../../utils/warfare/base');
const R = await import('../../../utils/warfare/raid');
const A = await import('../../../utils/warfare/aiBases');

/** A base with its Headquarters at `level` and nothing else in the way. */
const at = (level, extra = {}) => ({
  layout: [{ type: 'outpost', x: 5, y: 5, level },
    { type: 'cannon', x: 0, y: 0, level: 1 }],
  camp: 1, troops: {}, vault: 0, vaultAt: null, ...extra,
});

const RICH = 10_000_000;

beforeEach(() => {
  w.users = []; w.bases = []; w.logs = []; w.deleted = []; w.docs = {}; w.raids = [];
});

/** Nothing was written anywhere — the refusal cost the player nothing. */
const wroteNothing = () => {
  expect(w.users, 'it debited coins for a refused upgrade').toHaveLength(0);
  expect(w.bases, 'it applied a refused upgrade').toHaveLength(0);
  expect(w.logs, 'it logged a refused upgrade').toHaveLength(0);
};

describe('the store refuses what the Headquarters refuses', () => {
  it('WILL NOT UPGRADE A BUILDING PAST THE HEADQUARTERS LEVEL', async () => {
    // index 1 is the cannon, already at the level a level 1 HQ allows.
    await expect(S.buildOrUpgrade('me', at(1), RICH, 'cannon', 1))
      .rejects.toThrow(/Headquarters/);
    wroteNothing();
  });

  it('WILL NOT BUILD SOMETHING THE HEADQUARTERS HAS NOT UNLOCKED', async () => {
    const locked = B.BUILD_MENU.find(t => B.unlocksAt(t) !== null);
    await expect(S.buildOrUpgrade('me', at(1), RICH, locked, { x: 9, y: 9 }))
      .rejects.toThrow(/Headquarters/);
    wroteNothing();
  });

  it('WILL NOT TRAIN A TROOP THAT IS NOT UNLOCKED', async () => {
    await expect(S.upgradeTroop('me', at(1), RICH, 'brute'))
      .rejects.toThrow(new RegExp(`Headquarters ${R.TROOP_UNLOCK.brute}`));
    wroteNothing();
  });

  it('WILL NOT TRAIN AN UNLOCKED TROOP PAST THE HEADQUARTERS LEVEL', async () => {
    await expect(S.upgradeTroop('me', at(2, { troops: { grunt: 2 } }), RICH, 'grunt'))
      .rejects.toThrow(/Headquarters 2/);
    wroteNothing();
  });

  it('WILL NOT GROW THE CAMP PAST THE HEADQUARTERS LEVEL', async () => {
    await expect(S.upgradeCamp('me', at(1), RICH)).rejects.toThrow(/Headquarters 1/);
    wroteNothing();
  });
});

describe('and still allows everything it should', () => {
  // The inverted half. A gate that refuses everything also passes every case
  // above, and would be a game in which nothing can ever be bought.
  it('UPGRADES A BUILDING THE HEADQUARTERS HAS ROOM FOR', async () => {
    await S.buildOrUpgrade('me', at(3), RICH, 'cannon', 1);
    expect(w.users, 'it never charged for the upgrade').toHaveLength(1);
    expect(w.bases[0].layout[1].level).toBe(2);
  });

  it('UPGRADES THE HEADQUARTERS ITSELF, which nothing else can gate', async () => {
    for (let lvl = 1; lvl < B.MAX_LEVEL; lvl++) {
      w.users = []; w.bases = []; w.logs = [];
      await S.buildOrUpgrade('me', at(lvl), RICH, 'outpost', 0);
      expect(w.bases[0].layout[0].level, `a level ${lvl} HQ could not upgrade itself`)
        .toBe(lvl + 1);
    }
  });

  it('TRAINS AN UNLOCKED TROOP UNDER THE CAP', async () => {
    const next = await S.upgradeTroop('me', at(B.MAX_LEVEL), RICH, 'brute');
    expect(next).toBe(2);
    expect(w.bases[0].troops.brute).toBe(2);
  });

  it('GROWS THE CAMP UNDER THE CAP', async () => {
    expect(await S.upgradeCamp('me', at(B.MAX_LEVEL), RICH)).toBe(2);
    expect(w.bases[0].camp).toBe(2);
  });
});

describe('and still refuses what it always refused', () => {
  it('WILL NOT SPEND COINS THAT ARE NOT THERE', async () => {
    await expect(S.upgradeTroop('me', at(B.MAX_LEVEL), 0, 'grunt'))
      .rejects.toThrow(/Needs/);
    wroteNothing();
  });

  it('CHARGES BEFORE IT DELIVERS, so a failure between the two costs the player nothing they keep', async () => {
    // The ordering argument written into buildOrUpgrade: coins first, so a
    // half-finished purchase leaves somebody out of pocket with no building —
    // a complaint an admin can fix — rather than holding a building they never
    // paid for, which is a duplication bug that spreads.
    await S.upgradeCamp('me', at(B.MAX_LEVEL), RICH);
    expect(w.users[0].coins, 'the debit is not a debit').toEqual({ inc: -B.CAMP_COST[1] });
    expect(w.logs[0].amount).toBeLessThan(0);
  });
});

/**
 * AN ADMIN STARTING SOMEBODY'S BASE OVER.
 *
 * Turtle Warfare's version of Reset Turtle, and it inherits that feature's two
 * rules: delete rather than blank, and leave the security clocks alone. What is
 * new here is the receipts, because a raid document names two players and only
 * one of them is being reset.
 */
describe('an admin starting somebody over', () => {
  const raids = () => {
    w.docs.raids = [
      { id: 'r1', defenderUid: 'someone', attackerUid: 'ai:hard:7' },
      { id: 'r2', defenderUid: 'someone', attackerUid: 'them' },
      // Theirs. The audit trail for coins that were paid INTO their balance.
      { id: 'r3', defenderUid: 'them', attackerUid: 'someone' },
      // Somebody else's fight entirely.
      { id: 'r4', defenderUid: 'them', attackerUid: 'other' },
    ];
  };

  it('DELETES the base rather than blanking it', async () => {
    // The difference is the whole feature: a deleted base means the player
    // lands on the invitation to build one. A blanked base would take away
    // their progress AND their fresh start in the same stroke.
    await S.adminResetBase('someone');
    expect(w.deleted).toContain('bases/someone');
    expect(w.bases, 'it wrote a blank base back').toHaveLength(0);
  });

  it('CLEARS THE RAIDS AGAINST THEM — the defence report', async () => {
    raids();
    await S.adminResetBase('someone');
    expect(w.deleted).toContain('raids/r1');
    expect(w.deleted).toContain('raids/r2');
  });

  it('KEEPS THE RAIDS THEY MADE, because that is the coin audit trail', async () => {
    // Those receipts are what lets the coin tracker line a raider's gains up
    // against raids anybody can see. A reset is not a reason to destroy the
    // record of coins that were actually paid — Reset Coins does not wipe the
    // coin log either.
    raids();
    await S.adminResetBase('someone');
    expect(w.deleted, 'it deleted the record of a raid they were paid for')
      .not.toContain('raids/r3');
    expect(w.deleted, "it deleted somebody else's raid").not.toContain('raids/r4');
  });

  it('touches nothing on the user doc', async () => {
    // The stamps there are not progress — they are the clocks the security
    // rules measure a payout against. Clearing twAt would hand the fresh base
    // an instant treasury collection, and clearing twAiToday would hand back a
    // whole day's generated-raid allowance. Both are rewards for being reset.
    raids();
    await S.adminResetBase('someone');
    expect(w.users, 'it wrote to the user document').toHaveLength(0);
    expect(w.deleted.some(d => d.startsWith('users/'))).toBe(false);
  });

  it('survives a player who has never been raided', async () => {
    w.docs.raids = [];
    await expect(S.adminResetBase('someone')).resolves.toBe(0);
    expect(w.deleted).toEqual(['bases/someone']);
  });
});

/**
 * WATCHING A RAID A PERSON MADE.
 *
 * Reported plainly: "when a human attacked me in warfare, I didn't get the
 * Watch in my logs." Generated raids carried a replay and people's raids did
 * not, so the button appeared on exactly the raids a defender cares least
 * about. The gap was real and the code said so — the log row had a comment
 * explaining that a person's raid does not carry one "yet".
 *
 * The reason it is cheap to fix is worth restating, because it is what these
 * tests lean on: NOTHING IS RECORDED FRAME BY FRAME. The sim is a pure function
 * of a state and a tick, so given the same layout, army, levels and seed, the
 * only thing that can make two runs differ is when troops landed. Record that
 * and the battle reruns exactly.
 *
 * Which makes the real test of this feature a round trip, not a field check:
 * replay the receipt and see whether the same battle comes out.
 */
describe('the receipt a defender can watch', () => {
  /** A base worth attacking, with room to walk into. */
  const theirBase = () => ({
    uid: 'them', name: 'Their base', vault: 0, vaultAt: null,
    // DELIBERATELY MORE THAN THIS ARMY CAN FLATTEN. A fixture the raid clears
    // outright finishes at 100% however it is replayed, which makes "the same
    // battle came out" true for a replay of a completely different battle —
    // that is exactly how a broken replayFrom passed the first version of these
    // tests. A partial result is a number that has to agree.
    layout: [
      { type: 'outpost', x: 7, y: 7, level: 8 },
      { type: 'cannon', x: 5, y: 7, level: 8 },
      { type: 'cannon', x: 10, y: 10, level: 8 },
      { type: 'mine', x: 9, y: 7, level: 8 },
      { type: 'vault', x: 9, y: 4, level: 8 },
      // Clear of the Bolt Tower's two-by-two, or layoutOf drops them as
      // overlapping and the fixture quietly becomes a base with no walls.
      { type: 'wall', x: 4, y: 7, level: 8 },
      { type: 'wall', x: 4, y: 8, level: 8 },
    ],
  });

  const ARMY = { grunt: 4, ram: 2 };
  const LEVELS = { grunt: 10, ram: 10 };

  /**
   * Play a raid the way RaidScreen does, recording as it goes.
   *
   * Deliberately built out of the SAME two exports the screen uses —
   * scriptEntry to record and deploy to act — rather than a hand-written list
   * of times. A test that invented its own script would be testing a format
   * nobody writes.
   */
  function liveRaid(base, { seed = 4242, at = [[3, 'grunt', 0, 7], [12, 'ram', 0, 8], [25, 'grunt', 13.5, 7]] } = {}) {
    const s = R.startRaid(base, ARMY, seed, LEVELS);
    const script = [];
    let ticks = 0;
    let i = 0;
    while (!s.over && ticks < 5000) {
      // Deploy on chosen TICK NUMBERS rather than round seconds, so the times
      // that land in the script are the awkward ones a real thumb produces.
      while (i < at.length && at[i][0] === ticks) {
        const [, id, x, y] = at[i];
        expect(R.deploy(s, id, x, y).ok, 'the fixture dropped a troop off the edge').toBe(true);
        script.push(R.scriptEntry(s, id, x, y));
        // The recorded time IS the sim clock at the moment the troop landed.
        // Checked here rather than left to the round trip: a recorder off by a
        // constant is replayed off by the same constant, so the two agree with
        // each other while disagreeing with the battle that was fought.
        expect(script.at(-1)[0], 'the script recorded the wrong instant')
          .toBe(ticks * R.TICK_MS / 1000);
        i += 1;
      }
      R.step(s);
      ticks += 1;
    }
    return { seed, script, result: { destruction: R.destruction(s), stars: R.stars(s) } };
  }

  /** Rerun whatever a receipt describes, the way ReplayScreen does. */
  function watch(receipt) {
    const { base, attack } = A.replayFrom(receipt);
    const s = R.startRaid(base, attack.army, attack.seed, attack.levels);
    let cursor = 0;
    let ticks = 0;
    while (!s.over && ticks < 5000) {
      cursor = R.deployDue(s, attack.script, cursor);
      R.step(s);
      ticks += 1;
    }
    return { destruction: R.destruction(s), stars: R.stars(s), troops: s.troops.length };
  }

  /** Settle a raid and hand back the receipt that reached the collection. */
  async function settled(base, live, loot = 0) {
    await S.settleRaid('me', base, loot, {
      attackerName: 'Raider', stars: live.result.stars,
      destruction: live.result.destruction,
      replay: { seed: live.seed, script: live.script, army: ARMY, levels: LEVELS },
    });
    expect(w.raids, 'no receipt was written at all').toHaveLength(1);
    return w.raids[0];
  }

  it('WRITES A REPLAY ON A RAID BY A PERSON', async () => {
    const base = theirBase();
    const r = await settled(base, liveRaid(base));
    expect(r.replay, 'a person’s raid still reaches the log with nothing to watch')
      .toBeTruthy();
    // Everything the sim needs, and the log row keys the button off `layout`.
    expect(r.replay.layout.length, 'the fixture lost buildings to layoutOf')
      .toBe(base.layout.length);
    expect(r.replay.script.length).toBe(3);
    expect(r.replay.army).toEqual(ARMY);
    expect(r.replay.levels).toEqual(LEVELS);
  });

  it('REPLAYS TO THE SAME BATTLE THAT WAS FOUGHT', async () => {
    // The whole feature in one assertion. If the seed, the army, the levels,
    // the layout or the deploy times are dropped, reordered or rounded on the
    // way through, the reruns diverge and this is what notices.
    const base = theirBase();
    const live = liveRaid(base);
    const receipt = await settled(base, live);

    // What the replay is built FROM, asserted directly. The round trip below
    // can coincide — two different armies can both flatten a small base — and
    // a replay that quietly fell back to deriving a generated attack from the
    // seed would then pass while showing the defender a battle that never
    // happened.
    const { attack } = A.replayFrom(receipt);
    expect(attack.script).toEqual(live.script);
    expect(attack.army).toEqual(ARMY);
    expect(attack.levels).toEqual(LEVELS);

    const again = watch(receipt);
    expect(again.destruction).toBe(live.result.destruction);
    expect(again.stars).toBe(live.result.stars);
    // And a raid that neither bounced off nor flattened the place, so the
    // equality above is a real number agreeing rather than two saturated ones.
    expect(live.result.destruction).toBeGreaterThan(0);
    expect(live.result.destruction).toBeLessThan(1);
  });

  it('lands every troop that was deployed, not one fewer', async () => {
    // The vacuous version of the test above: a replay where NOTHING is
    // deployed also reruns consistently, at 0%. It has to actually fight.
    const base = theirBase();
    const live = liveRaid(base);
    const again = watch(await settled(base, live));
    expect(again.troops).toBe(live.script.length);
    expect(live.result.destruction, 'the fixture is a raid that does nothing')
      .toBeGreaterThan(0);
  });

  it('SNAPSHOTS THE LAYOUT AS IT WAS RAIDED', async () => {
    // Not read off the defender's document at watch time. A base rebuilt since
    // would otherwise replay as a battle that never happened, on a board that
    // no longer exists.
    const base = theirBase();
    const r = await settled(base, liveRaid(base));
    const rebuilt = { ...base, layout: [{ type: 'outpost', x: 1, y: 1, level: 1 }] };
    expect(r.replay.layout).not.toEqual(rebuilt.layout);
    expect(A.replayFrom(r).base.layout).toEqual(B.layoutOf(base));
    expect(A.replayFrom(r).base.layout.length).toBe(base.layout.length);
  });

  it('STORES THE SCRIPT AS MAPS, because Firestore cannot nest arrays', async () => {
    // The first version wrote `[t, id, x, y]` and every receipt was refused by
    // the real emulator — an array inside an array is a hard limit of the data
    // model. The rules suite caught it; this is the fast test that keeps it
    // caught, because a refactor back to tuples looks perfectly reasonable and
    // fails nowhere else until a raid is settled against a live Firestore.
    const base = theirBase();
    const r = await settled(base, liveRaid(base));
    for (const e of r.replay.script) {
      expect(Array.isArray(e), 'a script entry is an array — Firestore refuses this')
        .toBe(false);
      expect(Object.keys(e).sort()).toEqual(['id', 't', 'x', 'y']);
    }
    // Nothing else in the block nests either.
    expect(r.replay.layout.every(b => !Array.isArray(b))).toBe(true);
  });

  it('writes no replay when there is nothing to watch', async () => {
    // An older client sends no script. A `replay` key holding an empty script
    // would put a Watch button on a raid that cannot be watched, which is
    // worse than no button.
    const base = theirBase();
    await S.settleRaid('me', base, 0, { attackerName: 'Raider', stars: 0, destruction: 0 });
    expect(w.raids[0].replay).toBeUndefined();
    expect('replay' in w.raids[0]).toBe(false);
  });

  it('CLAMPS THE SCRIPT, because this is a stranger writing into your log', async () => {
    const base = theirBase();
    const live = liveRaid(base);
    const long = Array.from({ length: 400 }, () => live.script[0]);
    await S.settleRaid('me', base, 0, {
      attackerName: 'Raider', stars: 0, destruction: 0,
      replay: { seed: 1, script: long, army: ARMY, levels: LEVELS },
    });
    expect(w.raids[0].replay.script.length).toBe(S.MAX_SCRIPT);
  });

  it('LEAVES ROOM FOR THE BIGGEST HONEST ARMY', async () => {
    // The bound is a sanity check, not a game rule — clamping below what a
    // maxed camp can bring would silently truncate real raids. Camp space tops
    // out at the end of ARMY_SPACE and the cheapest troop houses at 1, so that
    // number IS the most deploys a raid can hold.
    const cheapest = Math.min(...Object.values(R.TROOPS).map(t => t.housing));
    const most = Math.max(...B.ARMY_SPACE) / cheapest;
    expect(S.MAX_SCRIPT).toBeGreaterThanOrEqual(most);
  });

  it('AGREES WITH THE BOUND IN THE RULES, which cannot import it', async () => {
    // The number is written twice — once here and once in firestore.rules,
    // which has no imports — so the two are held equal by reading the rules
    // file rather than by trusting anybody to update both.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const fn = rules.slice(rules.indexOf('function isBoundedReplay()'));
    const script = fn.match(/get\('script', \[\]\)\.size\(\) <= (\d+)/);
    expect(script, 'the rules no longer bound the script at all').toBeTruthy();
    expect(Number(script[1])).toBe(S.MAX_SCRIPT);
  });
});

describe('the shelf, at the only layer where it can actually go wrong', () => {
  /**
   * ── ONE WRITE, OR THE FEATURE EATS BUILDINGS ───────────────────────────────
   *
   * Storing is two facts that have to become true together: off the board, and
   * on the shelf. Written separately there is a gap between them, and a failure
   * in that gap either DUPLICATES the building — in both places, so putting it
   * back gives you two — or DESTROYS it, which is the exact thing this feature
   * was built to stop. Firestore applies the fields of one update together, so
   * the fix is to have no gap: one updateDoc carrying both fields.
   *
   * The mock records every write, so "how many writes" is a thing this file can
   * actually assert, and a two-write version fails on the count rather than on
   * some downstream symptom nobody would trace back here.
   */
  const shelfBase = (extra = {}) => ({
    layout: [{ type: 'outpost', x: 5, y: 5, level: 10 },
      { type: 'cannon', x: 0, y: 0, level: 4 }],
    camp: 1, troops: {}, vault: 0, vaultAt: null, ...extra,
  });

  it('MOVES A BUILDING IN ONE WRITE, off the board and onto the shelf together', async () => {
    await S.storeBuilding('me', shelfBase(), 1);

    expect(w.bases, 'storing was more than one write — there is a gap to fail in')
      .toHaveLength(1);
    const [payload] = w.bases;
    expect(payload.layout.some(b => b.type === 'cannon'), 'it is still on the board')
      .toBe(false);
    expect(payload.stored, 'it did not reach the shelf')
      .toEqual([{ type: 'cannon', level: 4 }]);
  });

  it('AND SPENDS NOTHING IN EITHER DIRECTION', async () => {
    // The economy rule. Storing refunds nothing, because nothing is sold; and
    // placing charges nothing, because it was paid for when it was new. No coin
    // write means nothing for logCoins to record and no faucet to bound.
    await S.storeBuilding('me', shelfBase(), 1);
    await S.placeStored('me', shelfBase({ stored: [{ type: 'cannon', level: 4 }] }), 0, 9, 9);

    expect(w.users, 'the shelf moved coins on the user document').toHaveLength(0);
    expect(w.logs, 'the shelf wrote to the coin log').toHaveLength(0);
  });

  it('PUTS ONE BACK IN ONE WRITE TOO, at the level it went in at', async () => {
    const base = shelfBase({ stored: [{ type: 'cannon', level: 4 }] });
    await S.placeStored('me', base, 0, 9, 9);

    expect(w.bases, 'placing was more than one write').toHaveLength(1);
    const [payload] = w.bases;
    expect(payload.stored, 'it is still on the shelf as well as on the board').toEqual([]);
    // The level is the whole point. Coming back at level 1 would destroy every
    // coin sunk into it just as surely as Remove did, only quietly.
    expect(payload.layout.find(b => b.x === 9 && b.y === 9))
      .toMatchObject({ type: 'cannon', level: 4, x: 9, y: 9 });
  });

  it('GIVES BACK THE SAME BUILDING — the round trip, which is the whole feature', async () => {
    /**
     * "I accidentally deleted two upgraded towers." Everything else in this
     * block checks one leg of the journey; this one checks that the journey
     * ends where it started, which is the sentence the feature actually
     * promises. A level 11 tower goes on the shelf and a level 11 tower comes
     * back — not a level 1 one, and not nothing.
     *
     * Deliberately run against the SECOND write's own output rather than a
     * hand-written shelf, so a storeBuilding that writes a shelf placeStored
     * cannot read is caught here instead of passing both halves separately.
     */
    const start = { layout: [{ type: 'outpost', x: 5, y: 5, level: 15 },
      { type: 'cannon', x: 0, y: 0, level: 11 }],
    camp: 1, troops: {}, vault: 0, vaultAt: null };

    await S.storeBuilding('me', start, 1);
    const shelved = { ...start, ...w.bases[0] };
    expect(shelved.layout.some(b => b.type === 'cannon'), 'still on the board').toBe(false);

    await S.placeStored('me', shelved, 0, 9, 9);
    const back = w.bases[1];
    expect(back.stored, 'it stayed on the shelf as well').toEqual([]);
    expect(back.layout.find(b => b.type === 'cannon'),
      'the tower did not come back, or came back at the wrong level')
      .toMatchObject({ type: 'cannon', level: 11, x: 9, y: 9 });
  });

  it('LANDS THE LAST ONE HOME, at the cap, where the off-by-one lives', async () => {
    /**
     * A shelved building counts against the Headquarters limit the whole time
     * it sits there — that is what stops the shelf being a way to buy past the
     * caps. Run the FULL placement check on the way back and that same
     * accounting refuses the building being placed, because it counts itself:
     * four mines allowed, three on the board, the fourth on the shelf, and the
     * last one home comes back "Headquarters 10 allows 4".
     *
     * Checked HERE and not only on the screen, because this is where a refusal
     * is real — the argument at the top of this file. The screen's copy of the
     * rule can be stale; this one cannot.
     */
    const layout = [{ type: 'outpost', x: 5, y: 5, level: 10 }];
    const allowed = B.allowedCount(layout, 'mine');
    for (let k = 0; k < allowed - 1; k++) layout.push({ type: 'mine', x: k * 2, y: 12, level: 1 });
    const base = { layout, camp: 1, troops: {}, vault: 0, vaultAt: null,
      stored: [{ type: 'mine', level: 5 }] };

    await S.placeStored('me', base, 0, 1, 1);
    expect(w.bases, 'the last mine home was refused as over the limit').toHaveLength(1);
    expect(w.bases[0].layout.filter(b => b.type === 'mine'), 'it did not land')
      .toHaveLength(allowed);
  });

  it('REFUSES A SQUARE THAT IS TAKEN, and writes nothing when it does', async () => {
    const base = shelfBase({ stored: [{ type: 'cannon', level: 4 }] });
    await expect(S.placeStored('me', base, 0, 5, 5)).rejects.toThrow(/already/i);
    expect(w.bases, 'a refused placement still wrote').toHaveLength(0);
  });

  it('REFUSES TO SHELVE THE HEADQUARTERS', async () => {
    // It is the base's own level: shelving it takes every limit in the game
    // down with it, including the ceiling on what may be put back.
    await expect(S.storeBuilding('me', shelfBase(), 0)).rejects.toThrow(/Headquarters/);
    expect(w.bases).toHaveLength(0);
  });

  it('WILL NOT BUY PAST A CAP THE SHELF IS ALREADY HOLDING', async () => {
    /**
     * THE EXPLOIT THIS CLOSES, and the reason it is checked in the store and
     * not only on the screen — the same argument as the Headquarters gate at
     * the top of this file. Build four Coin Mines, shelve them, build four
     * more, put the first four back and stand on eight: full price each time,
     * which the gate does not care about, and double the production of the only
     * building in the game that makes coins.
     */
    const layout = [{ type: 'outpost', x: 5, y: 5, level: 10 }];
    const allowed = B.allowedCount(layout, 'mine');
    for (let k = 0; k < allowed - 1; k++) layout.push({ type: 'mine', x: k * 2, y: 12, level: 1 });
    const base = { layout, camp: 1, troops: {}, vault: 0, vaultAt: null,
      stored: [{ type: 'mine', level: 1 }] };

    await expect(S.buildOrUpgrade('me', base, RICH, 'mine', { x: 1, y: 1 }))
      .rejects.toThrow(/allows|only have/i);
    wroteNothing();

    // AND THE SAME PURCHASE IS ALLOWED WITH THE SHELF EMPTY, or this passes by
    // refusing every mine and proves nothing about the shelf.
    await S.buildOrUpgrade('me', { ...base, stored: [] }, RICH, 'mine', { x: 1, y: 1 });
    expect(w.bases, 'it refused a purchase there was room for').toHaveLength(1);
  });
});
