/**
 * escrow.test.js — the copy that went missing.
 *
 * Reported: "I put up an item in the shop and then later got that item in a
 * loot box. I then took down that item from the shop, thinking I would now
 * have two of one item but that isn't the truth."
 *
 * That is exactly what happened, and it is a consequence of the marketplace's
 * central design decision: listing an item REMOVES it from `inventory`. For
 * the life of a listing the player owns something that isn't in the one list
 * everything else reads. A loot box rolling against `inventory` saw a gap
 * where the item used to be, called the item new, and `arrayUnion`'d an id
 * that was already on its way back — and an inventory is a SET, so taking the
 * listing down merged the two into one. The player paid for a box, watched an
 * item come out, and finished the round trip with what they started with.
 *
 * The fix is to ask the right question. Every path that hands out an item now
 * asks "do they own this, counting escrow?" rather than "is this in their
 * inventory?" — see escrow.js.
 *
 * WHAT THESE TESTS CAN AND CANNOT SHOW
 *
 * The collapse itself is Firestore's arrayUnion semantics and happens on a
 * server these tests do not run. So they check the thing that is actually
 * ours: that no grant path ever writes an id the player already holds in
 * escrow. Each one is paired with the same case escrow-free, because "nothing
 * was granted" is a claim a broken function passes trivially.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  user: {}, listed: [], listReadFails: false, updates: [], batches: [],
}));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ path: `${col}/${id}`, col, id }),
  getDoc: async (ref) => {
    const data = ref.col === 'users' ? h.user : null;
    return { exists: () => !!data, data: () => data };
  },
  getDocs: async () => {
    if (h.listReadFails) throw new Error('offline');
    return { docs: h.listed.map(id => ({ data: () => ({ itemId: id }) })) };
  },
  updateDoc: async (ref, data) => { h.updates.push({ path: ref.path, data }); },
  writeBatch: () => {
    const ops = [];
    h.batches.push(ops);
    return {
      set: (ref, data) => ops.push({ op: 'set', path: ref.path, data }),
      update: (ref, data) => ops.push({ op: 'update', path: ref.path, data }),
      delete: (ref) => ops.push({ op: 'delete', path: ref.path }),
      commit: async () => {},
    };
  },
  collection: vi.fn(), query: vi.fn(), where: vi.fn(), onSnapshot: vi.fn(),
  deleteDoc: vi.fn(),
  arrayUnion: (...v) => ({ __arrayUnion: v }),
  arrayRemove: (...v) => ({ __arrayRemove: v }),
  increment: (n) => ({ __increment: n }),
  serverTimestamp: () => ({ __ts: true }),
}));

const { ownedIncludingListed, fetchMyListedItemIds } = await import('../../utils/economy/escrow');
const { openLootBox, tierById } = await import('../../utils/economy/lootBox');
const { purchaseItem, itemById, SHOP_ITEMS } = await import('../../utils/economy/shop');
const mkt = await import('../../utils/economy/marketplace');

const ME = 'me-uid';
const RING = itemById('frame_copper');
/** Every id a box could ever hand out. Escrowing the lot is the sharpest
 *  version of the bug: if escrow is ignored, EVERY roll reads as new. */
const EVERY_ID = SHOP_ITEMS.map(i => i.id);

beforeEach(() => {
  h.listed = [];
  h.listReadFails = false;
  h.updates.length = 0;
  h.batches.length = 0;
  h.user = { coins: 50000000, inventory: [], equipped: {} };
});

describe('what "owned" means while something is listed', () => {
  it('is the inventory plus the escrow, without duplicating the overlap', async () => {
    h.listed = ['ball_aurora', 'frame_copper'];
    const owned = await ownedIncludingListed(ME, ['frame_copper', 'trail_red']);
    expect([...owned].sort()).toEqual(['ball_aurora', 'frame_copper', 'trail_red']);
  });

  it('falls back to the inventory when the listings cannot be read', async () => {
    // Deliberate, and the opposite of the admin grant's choice: this decides
    // "new item or duplicate refund", and a listings collection that is
    // briefly unreadable must not turn opening a box into a dead button.
    h.listReadFails = true;
    expect(await fetchMyListedItemIds(ME)).toBeNull();
    expect(await ownedIncludingListed(ME, ['trail_red'])).toEqual(['trail_red']);
  });

  it('asks nothing of a signed-out caller', async () => {
    expect(await fetchMyListedItemIds(null)).toEqual([]);
  });
});

describe('a loot box never hands back something you have listed', () => {
  // Rare: no Dark Matter (Legendary only) and no God set (Eternal only), so
  // the outcome is the ordinary roll and the test cannot flake on a jackpot.
  const RARE = tierById('loot_rare');

  it('pays the duplicate refund instead of granting a phantom copy', async () => {
    h.listed = EVERY_ID;
    const result = await openLootBox(ME, RARE);
    expect(result.kind).toBe('duplicate');
    expect(h.updates[0].data.inventory, 'the box granted an escrowed item').toBeUndefined();
    expect(h.updates[0].data.coins).toBeTruthy();
  });

  it('grants normally when nothing is listed — the same roll, escrow-free', async () => {
    // The pair that makes the test above mean something: with an empty
    // escrow this is a plain new item, so the refusal is escrow doing it and
    // not the box being broken.
    h.listed = [];
    const result = await openLootBox(ME, RARE);
    // 'lucky' as well as 'item': openLootBox rolls off the real Math.random,
    // so one open in two hundred is a lucky drop. Both are "a new item was
    // granted", which is the whole claim — pinning the exact kind made this a
    // 0.5%-a-run flake.
    expect(['item', 'lucky']).toContain(result.kind);
    expect(h.updates[0].data.inventory).toEqual({ __arrayUnion: [result.item.id] });
  });

  it('still opens when the listings cannot be read', async () => {
    h.listReadFails = true;
    await expect(openLootBox(ME, RARE)).resolves.toBeTruthy();
  });
});

describe('the shop will not sell you something you have up for sale', () => {
  it('refuses it, and says what to do about it', async () => {
    h.listed = [RING.id];
    await expect(purchaseItem(ME, RING)).rejects.toThrow(/up for sale/i);
    expect(h.batches.length, 'coins moved anyway').toBe(0);
  });

  it('sells it happily when it is not listed', async () => {
    h.listed = [];
    await expect(purchaseItem(ME, RING)).resolves.not.toThrow();
    expect(h.batches[0][0].data.inventory).toEqual({ __arrayUnion: [RING.id] });
  });
});

describe('the marketplace applies the same test', () => {
  const listing = {
    id: `them__${RING.id}`, sellerUid: 'them-uid', itemId: RING.id,
    kind: 'coins', price: 1000, status: 'open',
  };

  it('will not sell you a second copy of your own escrowed item', async () => {
    h.listed = [RING.id];
    await expect(mkt.buyListing(ME, 'Me', listing)).rejects.toThrow(/already own/i);
  });

  it('will not take it in a trade either', async () => {
    h.user.inventory = ['ball_aurora'];
    h.listed = [RING.id];
    await expect(mkt.takeTrade(ME, 'Me', {
      ...listing, kind: 'trade', wantItemId: 'ball_aurora', price: 0,
    })).rejects.toThrow(/already own/i);
  });

  it('lets both through when nothing is escrowed', async () => {
    h.user.inventory = ['ball_aurora'];
    h.listed = [];
    await expect(mkt.buyListing(ME, 'Me', listing)).resolves.not.toThrow();
    await expect(mkt.takeTrade(ME, 'Me', {
      ...listing, kind: 'trade', wantItemId: 'ball_aurora', price: 0,
    })).resolves.not.toThrow();
  });
});
