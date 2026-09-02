/**
 * sellBack.test.js — selling an item back to the shop for half.
 *
 * "Make it so that you can sell items back to the shop for 50%."
 *
 * The refund itself is one multiplication, so the interesting failures are all
 * around it:
 *
 *   · a price that is not even, which makes the client's half and the rule's
 *     half two different numbers and refuses an honest sale;
 *   · a tag going back through the ordinary path, which takes the coins and
 *     leaves its 1-of-1 claim standing, so nobody can ever buy that tag again;
 *   · a sold item left equipped, which renders a cosmetic the player no longer
 *     owns — and which the rule refuses outright.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ docs: {}, writes: [], logs: [] }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, _col, id) => ({ id }),
  getDoc: async (ref) => ({
    exists: () => h.docs[ref.id] !== undefined,
    data: () => h.docs[ref.id],
  }),
  updateDoc: async (ref, data) => { h.writes.push({ uid: ref.id, data }); },
  setDoc: async () => {},
  writeBatch: () => ({ set: () => {}, update: () => {}, delete: () => {}, commit: async () => {} }),
  increment: (n) => ({ __increment: n }),
  arrayUnion: (v) => ({ __union: v }),
  arrayRemove: (v) => ({ __remove: v }),
  onSnapshot: () => () => {},
  collection: () => ({}),
}));
vi.mock('../../utils/economy/coinLog', () => ({
  logCoins: (entry) => { h.logs.push(entry); },
}));

const {
  SHOP_ITEMS, SELL_BACK_FRACTION, sellBackPrice, sellItemBack, itemById, UNIQUE_TAG_IDS,
} = await import('../../utils/economy/shop');

beforeEach(() => { h.docs = {}; h.writes = []; h.logs = []; });

const ITEM = 'frame_copper';
const item = () => itemById(ITEM);

describe('what the shop pays', () => {
  it('is half, and half is what was asked for', () => {
    expect(SELL_BACK_FRACTION).toBe(0.5);
    expect(sellBackPrice({ price: 10000 })).toBe(5000);
  });

  it('IS ALWAYS LESS THAN WHAT THE ITEM COST', () => {
    // The one property that stops buy-and-sell being a coin faucet. At 100% it
    // launders a balance; above it, it prints.
    for (const i of SHOP_ITEMS) {
      expect(sellBackPrice(i), `${i.id} sells for its full price or more`)
        .toBeLessThan(i.price);
    }
  });

  it('EVERY CATALOGUE PRICE IS EVEN, so half is a whole number', () => {
    /**
     * The rule computes the refund as `prices[sold] / 2` from its own copy of
     * the catalogue. An odd price makes that a fraction, the client rounds and
     * the rule does not, and an honest sale is refused with nothing on screen
     * to explain it. This is the assertion that stops an odd price ever being
     * added quietly.
     */
    const odd = SHOP_ITEMS.filter(i => i.price % 2 !== 0);
    expect(odd.map(i => `${i.id}:${i.price}`),
      'an odd price cannot be halved the same way by the client and the rule')
      .toEqual([]);
  });

  it('never pays a fraction of a coin', () => {
    for (const i of SHOP_ITEMS) {
      expect(Number.isInteger(sellBackPrice(i)), `${i.id}`).toBe(true);
    }
  });
});

describe('selling one', () => {
  it('PAYS HALF, DROPS THE ITEM, AND SAYS SO IN THE COIN LOG', async () => {
    h.docs.me = { coins: 90000, inventory: [ITEM], equipped: {} };
    const paid = await sellItemBack('me', item());
    expect(paid).toBe(item().price / 2);
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0].data.coins).toEqual({ __increment: item().price / 2 });
    expect(h.writes[0].data.inventory).toEqual({ __remove: ITEM });
    // Every coin faucet in this app has to say where the coins came from —
    // coinLogCoverage.test.js fails the build for one that does not.
    expect(h.logs[0]).toMatchObject({ source: 'sellBack', amount: item().price / 2 });
  });

  it('TAKES THE ITEM OFF WHEN IT IS BEING WORN', async () => {
    // The rule refuses a sale that leaves the sold id in the equipped map, so
    // this is not politeness — without it the write is denied.
    h.docs.me = { coins: 90000, inventory: [ITEM], equipped: { profileFrame: ITEM } };
    await sellItemBack('me', item());
    expect(h.writes[0].data.equipped.profileFrame).toBeNull();
  });

  it('leaves every other slot exactly as it was', async () => {
    h.docs.me = {
      coins: 90000, inventory: [ITEM], equipped: { profileFrame: ITEM, golfBall: 'ball_usa' },
    };
    await sellItemBack('me', item());
    expect(h.writes[0].data.equipped.golfBall).toBe('ball_usa');
  });

  it('REFUSES TO SELL SOMETHING NOT OWNED', async () => {
    h.docs.me = { coins: 90000, inventory: [], equipped: {} };
    await expect(sellItemBack('me', item())).rejects.toThrow(/not owned/i);
    expect(h.writes, 'a write was sent for an item nobody owns').toHaveLength(0);
  });

  it('SENDS A UNIQUE TAG DOWN ITS OWN PATH INSTEAD', async () => {
    /**
     * A tag is 1-of-1 and its ownership lives in a claim document. Selling one
     * here would take the coins, drop the item and leave the claim standing —
     * the tag would be gone from the shop for ever, owned by nobody, and the
     * only symptom would be a tag that never comes back in stock.
     *
     * The rule excludes tags too, so this throw is the readable version of a
     * refusal rather than the control itself.
     */
    const tag = itemById(UNIQUE_TAG_IDS[0]);
    h.docs.me = { coins: 90000, inventory: [tag.id], equipped: {} };
    await expect(sellItemBack('me', tag)).rejects.toThrow(/tag/i);
    expect(h.writes, 'a tag was sold through the ordinary path').toHaveLength(0);
  });
});
