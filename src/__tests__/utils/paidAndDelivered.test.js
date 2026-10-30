/**
 * paidAndDelivered.test.js — a purchase that fails must cost nothing.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "At times people say that they pay for things and they don't get it. Like
 * some of their coins go missing."
 *
 * Five purchase paths in this app took the coins in one write and handed over
 * the goods in a second, unrelated one. A phone that lost the second write had
 * paid for something it did not receive, and the coin log showed the debit and
 * nothing else — so from the admin's side it looked exactly like coins
 * vanishing.
 *
 * It was deliberate, under a comment arguing the order was the safe one: "a
 * failure between the two should leave a player out of pocket with no building
 * rather than holding a building they never paid for. The first is a complaint
 * an admin can fix; the second is a duplication bug that spreads." Both halves
 * of that were wrong.
 *
 * THE PREMISE WAS WRONG. It said "rules cannot bind them", but rules do not
 * have to: a Firestore batch lands entirely or not at all, with every document
 * in it still validated on its own terms. The turtle's own upgrade path had
 * already worked this out and says so in its own comment; Warfare (four paths)
 * and the Tiger (one) were simply never carried across.
 *
 * AND THE TRADE-OFF WAS BACKWARDS. "Out of pocket with no building" is not the
 * safe side of a purchase — it is the complaint. The four Warfare paths are
 * covered in games/warfare/store.test.js; the Tiger is here, with the shop's
 * separate but related fault.
 *
 * ── AND THE SHOP'S VERSION, WHICH IS THE SAME HARM BY ANOTHER ROUTE ─────────
 *
 * The shop purchase was already one atomic batch. What it did wrong was write
 * the LOG LINE before sending it, so a purchase the database refused still
 * recorded "shop, −price" — and the comment beside it names a refusal that
 * really happens, since a unique tag claimed by somebody else fails the whole
 * batch, coins included.
 *
 * That leaves the player holding their coins and the ledger saying they spent
 * them, which is a lie in the most damaging direction there is: the balance
 * audit adds its lines up, so that player reports as holding MORE than they
 * should by exactly the price, and the Fix button beside that row sets a
 * balance to what the ledger says. One tap and the coins they still had, for a
 * thing they never bought, were gone for real.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  user: {}, tiger: {}, logs: [], writes: [], tags: {},
  /** Make the next batch commit reject, with none of its writes applied. */
  failCommit: false,
}));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: (x) => { h.logs.push(x); } }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ col, id }),
  collection: (_db, name) => ({ name }),
  query: (...p) => p, where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(),
  onSnapshot: vi.fn(),
  getDoc: async (ref) => {
    // The tiger lives on the TURTLE document — one creature, two games. See
    // tigerRef in tiger.js.
    const data = ref.col === 'users' ? h.user
      : ref.col === 'turtles' ? h.tiger
      : h.tags[ref.id];
    return { exists: () => !!data, data: () => data };
  },
  getDocs: async () => ({ docs: [], empty: true }),
  setDoc: async (ref, payload) => { h.writes.push([ref.col, payload]); },
  updateDoc: async (ref, payload) => { h.writes.push([ref.col, payload]); },
  deleteDoc: vi.fn(),
  /**
   * A batch that is really atomic. Writes are held until commit and applied
   * together, and a failed commit applies none of them — which is what a
   * refused or dropped purchase does for real. A mock that applied each write
   * as it was queued would pass a build with the old two-write shape put
   * straight back, which is the whole thing under test.
   */
  writeBatch: () => {
    const queued = [];
    return {
      update: (ref, payload) => { queued.push([ref.col, payload]); },
      set: (ref, payload) => { queued.push([ref.col, payload]); },
      delete: () => {},
      commit: async () => {
        if (h.failCommit) throw new Error('Missing or insufficient permissions.');
        for (const q of queued) h.writes.push(q);
      },
    };
  },
  arrayUnion: (...v) => ({ __arrayUnion: v }),
  arrayRemove: (...v) => ({ __arrayRemove: v }),
  increment: (n) => ({ __increment: n }),
  serverTimestamp: () => ({ __ts: true }),
}));

const shop = await import('../../utils/economy/shop');
const tiger = await import('../../utils/turtle/tiger');

/** Which documents were actually written, after everything settled. */
const wrote = (col) => h.writes.filter(([c]) => c === col).map(([, p]) => p);

beforeEach(() => {
  h.logs = []; h.writes = []; h.tags = {}; h.failCommit = false;
  h.user = { coins: 50_000_000, inventory: [], equipped: {} };
  h.tiger = {};
});

describe('the shop', () => {
  const ITEM = shop.SHOP_ITEMS.find(i => !i.unique && i.type !== 'tag');

  it('logs the spend when the purchase lands', async () => {
    // The control. Every case below is about a line NOT being written, and all
    // of them would pass against a build that had stopped logging entirely —
    // which would break the balance audit in the other direction.
    await shop.purchaseItem('me', ITEM);
    expect(wrote('users')).toHaveLength(1);
    expect(h.logs).toHaveLength(1);
    expect(h.logs[0]).toMatchObject({ source: 'shop', amount: -ITEM.price });
  });

  it('WRITES NO SPEND FOR A PURCHASE THE DATABASE REFUSED', async () => {
    /**
     * The fault. The log line used to go out before the batch was sent, so a
     * refused purchase recorded a spend that never happened — and the balance
     * audit then reported that player as holding more than they should by
     * exactly the price, with a Fix button beside it.
     *
     * Sabotage: move the logCoins call back above `await batch.commit()` and
     * this fails.
     */
    h.failCommit = true;
    await expect(shop.purchaseItem('me', ITEM)).rejects.toThrow();
    expect(wrote('users'), 'coins left for a refused purchase').toHaveLength(0);
    expect(h.logs, 'a refused purchase was recorded as a spend').toHaveLength(0);
  });

  it('and the refusal it was always going to hit is a real one', async () => {
    // Not a hypothetical. purchaseItem's own comment says a unique tag claimed
    // first "fails this whole purchase (coins included)" — a create-only rule
    // refusing the claim document is precisely the failed commit above.
    const unique = shop.SHOP_ITEMS.find(i => i.unique);
    expect(unique, 'the shop no longer sells anything with a claim document').toBeTruthy();
    h.failCommit = true;
    await expect(shop.purchaseItem('me', unique)).rejects.toThrow();
    expect(h.logs).toHaveLength(0);
  });

  it('still logs a sell-back after the write, as it always did', async () => {
    // The two functions below purchaseItem had this right the whole time, and
    // they are what the fix was copied from.
    h.user = { coins: 1000, inventory: [ITEM.id], equipped: {} };
    await shop.sellItemBack('me', ITEM);
    expect(h.logs[0]).toMatchObject({ source: 'sellBack' });
    expect(h.logs[0].amount).toBeGreaterThan(0);
  });
});

describe('the tiger', () => {
  const TRACK = tiger.TRACKS[0].id;

  it('pays and delivers in one write', async () => {
    const rank = await tiger.upgradeTrack('me', h.tiger, TRACK);
    expect(rank).toBe(2);
    expect(wrote('users'), 'the coins did not leave').toHaveLength(1);
    expect(wrote('turtles'), 'the rank did not arrive').toHaveLength(1);
    expect(h.logs[0]).toMatchObject({ source: 'tigerUpgrade' });
  });

  it('COSTS NOTHING WHEN THE WRITE FAILS', async () => {
    /**
     * The fault, on the Tiger. Sabotage: split the batch back into two
     * `updateDoc` calls with the coins first — which is what shipped — and the
     * debit lands on its own while the rank does not.
     */
    h.failCommit = true;
    await expect(tiger.upgradeTrack('me', h.tiger, TRACK)).rejects.toThrow();
    expect(wrote('users'), 'coins left for a rank nobody received').toHaveLength(0);
    expect(wrote('turtles')).toHaveLength(0);
    expect(h.logs, 'a failed upgrade was logged as a spend').toHaveLength(0);
  });

  it('will not spend coins that are not there', async () => {
    // Unchanged, and worth holding: the fix must not have turned the balance
    // check into something the batch now discovers for itself.
    h.user = { coins: 0, inventory: [] };
    await expect(tiger.upgradeTrack('me', h.tiger, TRACK)).rejects.toThrow(/Not enough/);
    expect(h.writes).toHaveLength(0);
    expect(h.logs).toHaveLength(0);
  });
});
