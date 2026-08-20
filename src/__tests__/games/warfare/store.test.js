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

const w = vi.hoisted(() => ({
  users: [], bases: [], logs: [], deleted: [],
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
    doc: (_db, col, id) => ({ col, id }),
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
    setDoc: async () => {},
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
vi.mock('../../../utils/guest', () => ({ isGuest: () => false }));
vi.mock('../../../utils/coinLog', () => ({ logCoins: (x) => w.logs.push(x) }));

const S = await import('../../../utils/baseStore');
const B = await import('../../../utils/base');
const R = await import('../../../utils/raid');

/** A base with its Headquarters at `level` and nothing else in the way. */
const at = (level, extra = {}) => ({
  layout: [{ type: 'outpost', x: 5, y: 5, level },
    { type: 'cannon', x: 0, y: 0, level: 1 }],
  camp: 1, troops: {}, vault: 0, vaultAt: null, ...extra,
});

const RICH = 10_000_000;

beforeEach(() => {
  w.users = []; w.bases = []; w.logs = []; w.deleted = []; w.docs = {};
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
