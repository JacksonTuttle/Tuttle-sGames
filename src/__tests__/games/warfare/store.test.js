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

const w = vi.hoisted(() => ({ users: [], bases: [], logs: [] }));

vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ col, id }),
  collection: () => ({}),
  query: () => ({}),
  where: () => ({}),
  orderBy: () => ({}),
  limit: () => ({}),
  getDoc: async () => ({ exists: () => false, data: () => ({}) }),
  getDocs: async () => ({ docs: [] }),
  onSnapshot: () => () => {},
  setDoc: async () => {},
  updateDoc: async (ref, payload) => {
    (ref.col === 'users' ? w.users : w.bases).push(payload);
  },
  increment: (n) => ({ inc: n }),
  serverTimestamp: () => ({ ts: true }),
}));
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

beforeEach(() => { w.users = []; w.bases = []; w.logs = []; });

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
