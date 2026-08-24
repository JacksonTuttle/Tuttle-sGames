/**
 * marketplace.test.js — the first feature where one player's write moves
 * another player's property.
 *
 * Firestore rules judge each document write ALONE, against the state before
 * the batch. So the guarantees here are not "the trade was fair" — no rule can
 * say that — they are a set of much narrower claims that together leave very
 * little room:
 *
 *   · a listed item LEAVES the seller's inventory, so nobody holds it while it
 *     is for sale, so there is no window in which it can be sold twice;
 *   · the listing id IS the (seller, item) pair, so a second listing of one
 *     item collides with the first instead of forging a copy;
 *   · collecting DELETES the listing, so a forged sale is worth one price
 *     once, rather than being replayable forever.
 *
 * Every one of those lives half in the client and half in firestore.rules, and
 * a change to either half alone silently breaks the pair. That is what most of
 * this file is watching for: the shapes the client writes must be shapes the
 * rules still admit.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';

const h = vi.hoisted(() => ({ batches: [], user: {}, listings: {}, myListed: [], listReadFails: false }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ path: `${col}/${id}`, col, id }),
  getDoc: async (ref) => {
    const data = ref.col === 'users' ? h.user : h.listings[ref.id];
    return { exists: () => !!data, data: () => data };
  },
  deleteDoc: vi.fn(),
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  // What this player has escrowed in listings — see escrow.js.
  getDocs: async () => {
    if (h.listReadFails) throw new Error('offline');
    return { docs: h.myListed.map(id => ({ data: () => ({ itemId: id }) })) };
  },
  onSnapshot: vi.fn(),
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
  arrayUnion: (...v) => ({ __arrayUnion: v }),
  arrayRemove: (...v) => ({ __arrayRemove: v }),
  increment: (n) => ({ __increment: n }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
}));

const mkt = await import('../../utils/economy/marketplace');
const { SHOP_ITEMS, itemById } = await import('../../utils/economy/shop');

const rules = fs.readFileSync('firestore.rules', 'utf8');
const util = fs.readFileSync('src/utils/economy/marketplace.js', 'utf8');

const ME = 'me-uid';
const THEM = 'them-uid';
const RING = itemById('frame_copper');
const BALL = itemById('ball_aurora');

/** The user-doc half of the last batch, and the listing half. */
const lastBatch = () => h.batches[h.batches.length - 1];
const userOp = () => lastBatch().find(o => o.path.startsWith('users/'));
const listingOp = () => lastBatch().find(o => o.path.startsWith('listings/'));
/** The top-level field names a write touches — this is precisely what the
 *  rules' `affectedKeys().hasOnly([...])` branches are matched against. */
const fields = (op) => Object.keys(op.data).sort();

beforeEach(() => {
  h.batches.length = 0;
  h.listings = {};
  h.myListed = [];
  h.listReadFails = false;
  h.user = { coins: 500000, inventory: [RING.id, BALL.id], equipped: {} };
});

describe('putting something up', () => {
  it('takes the item OUT of the inventory — that is the whole design', async () => {
    // While a listing is open the item exists nowhere else. No flag, no
    // "reserved" state, nothing two people can hold a claim on at once.
    await mkt.listForCoins(ME, 'Me', RING, 10000);
    expect(userOp().data.inventory).toEqual({ __arrayRemove: [RING.id] });
  });

  it('moves no coins, so a forged one can only cost you an item', async () => {
    await mkt.listForCoins(ME, 'Me', RING, 10000);
    expect(userOp().data.coins).toBeUndefined();
  });

  it('names the listing after the seller and the item, so it cannot exist twice', async () => {
    await mkt.listForCoins(ME, 'Me', RING, 10000);
    expect(listingOp().path).toBe(`listings/${ME}__${RING.id}`);
    expect(listingOp().op).toBe('set');
    expect(mkt.listingId(ME, RING.id)).toBe(`${ME}__${RING.id}`);
  });

  it('refuses an item you do not hold', async () => {
    h.user.inventory = [BALL.id];
    await expect(mkt.listForCoins(ME, 'Me', RING, 10000)).rejects.toThrow(/do not own/i);
  });

  it('refuses a second listing of the same item', async () => {
    h.listings[`${ME}__${RING.id}`] = { status: 'open' };
    await expect(mkt.listForCoins(ME, 'Me', RING, 10000)).rejects.toThrow(/already up/i);
  });

  it('unequips the item on the way out, so no slot points at what you no longer hold', async () => {
    h.user.equipped = { profileFrame: RING.id, golfBall: BALL.id };
    await mkt.listForCoins(ME, 'Me', RING, 10000);
    expect(userOp().data.equipped).toEqual({ profileFrame: null, golfBall: BALL.id });
  });

  it('leaves the equipped map alone when the item was not worn', async () => {
    h.user.equipped = { golfBall: BALL.id };
    await mkt.listForCoins(ME, 'Me', RING, 10000);
    expect(userOp().data.equipped).toEqual({ golfBall: BALL.id });
  });
});

describe('the price is the seller\'s to pick', () => {
  it('takes any whole number in range, whatever the shop charged', async () => {
    // The point of the feature: a 10,000-coin ring listed at 250,000.
    await mkt.listForCoins(ME, 'Me', RING, 250000);
    expect(listingOp().data.price).toBe(250000);
    expect(RING.price).toBeLessThan(250000);
  });

  it('refuses nonsense — zero, negative, fractional, or past the ceiling', async () => {
    for (const bad of [0, -1, 1.5, mkt.MARKET_MAX_PRICE + 1, NaN]) {
      await expect(mkt.listForCoins(ME, 'Me', RING, bad), `${bad} was accepted`).rejects.toThrow(/price/i);
    }
  });

  it('caps at the same number the rules cap at', () => {
    // Two halves of one promise. If the client cap rose alone, every listing
    // above the old ceiling would be written and then refused.
    const block = rules.slice(rules.indexOf('match /listings/{listingId}'));
    expect(block).toContain(`<= ${mkt.MARKET_MAX_PRICE}`);
    expect(block).toContain(`>= ${mkt.MARKET_MIN_PRICE}`);
  });
});

describe('asking for an item instead of coins', () => {
  it('records what is wanted and moves no coins', async () => {
    await mkt.listForTrade(ME, 'Me', RING, BALL.id);
    expect(listingOp().data).toMatchObject({ kind: 'trade', wantItemId: BALL.id, price: 0 });
  });

  it('refuses a swap for the same item, which would be theatre', async () => {
    await expect(mkt.listForTrade(ME, 'Me', RING, RING.id)).rejects.toThrow(/other than/i);
  });

  it('refuses an item that does not exist', async () => {
    await expect(mkt.listForTrade(ME, 'Me', RING, 'not_a_real_item')).rejects.toThrow();
  });
});

describe('buying', () => {
  const listing = { id: `${THEM}__${RING.id}`, sellerUid: THEM, itemId: RING.id, kind: 'coins', price: 25000, status: 'open' };

  beforeEach(() => { h.user.inventory = [BALL.id]; });

  it('pays exactly the asking price and takes exactly the item', async () => {
    await mkt.buyListing(ME, 'Me', listing);
    expect(userOp().data.coins).toEqual({ __increment: -25000 });
    expect(userOp().data.inventory).toEqual({ __arrayUnion: [RING.id] });
  });

  it('marks the listing sold and signs the buyer\'s name to it', async () => {
    await mkt.buyListing(ME, 'Me', listing);
    expect(listingOp().data).toMatchObject({ status: 'sold', buyerUid: ME });
  });

  it('refuses your own listing', async () => {
    await expect(mkt.buyListing(ME, 'Me', { ...listing, sellerUid: ME })).rejects.toThrow(/your own/i);
  });

  it('refuses one somebody already took', async () => {
    await expect(mkt.buyListing(ME, 'Me', { ...listing, status: 'sold' })).rejects.toThrow(/just bought/i);
  });

  it('refuses when the coins are not there', async () => {
    h.user.coins = 24999;
    await expect(mkt.buyListing(ME, 'Me', listing)).rejects.toThrow(/not enough/i);
  });

  it('refuses something you already own — the inventory is a set', async () => {
    h.user.inventory = [RING.id];
    await expect(mkt.buyListing(ME, 'Me', listing)).rejects.toThrow(/already own/i);
  });
});

describe('trading', () => {
  const listing = { id: `${THEM}__${RING.id}`, sellerUid: THEM, itemId: RING.id, kind: 'trade', wantItemId: BALL.id, price: 0, status: 'open' };

  beforeEach(() => { h.user.inventory = [BALL.id]; h.user.equipped = {}; });

  it('swaps one for the other in a single write, so the taker is never mid-trade', async () => {
    await mkt.takeTrade(ME, 'Me', listing);
    expect(userOp().data.inventory).toEqual([RING.id]);
    expect(userOp().data.coins).toBeUndefined();
  });

  it('refuses when you do not have what they asked for', async () => {
    h.user.inventory = [];
    await expect(mkt.takeTrade(ME, 'Me', listing)).rejects.toThrow(/don't have/i);
  });

  it('unequips the item you hand over', async () => {
    h.user.equipped = { golfBall: BALL.id };
    await mkt.takeTrade(ME, 'Me', listing);
    expect(userOp().data.equipped).toEqual({ golfBall: null });
  });

  it('survives a listing naming an item the catalogue no longer knows', async () => {
    // Listings come back off the wire. A dropped item id must not take the
    // whole market screen down with it.
    h.user.inventory = ['ghost_item'];
    h.user.equipped = { golfBall: BALL.id };
    await mkt.takeTrade(ME, 'Me', { ...listing, wantItemId: 'ghost_item' });
    expect(userOp().data.inventory).toEqual([RING.id]);
  });

  it('will not take a coin listing, or a sale a trade', async () => {
    await expect(mkt.takeTrade(ME, 'Me', { ...listing, kind: 'coins' })).rejects.toThrow(/sale, not a trade/i);
    await expect(mkt.buyListing(ME, 'Me', { ...listing, kind: 'trade' })).rejects.toThrow(/trade, not a sale/i);
  });
});

describe('an escrowed item is not a missing one', () => {
  // The bug: listing an item takes it out of your inventory, and the admin
  // catalogue grant hands an admin every loot item they are "missing" — so it
  // handed back the very thing that had just been escrowed. The seller then
  // looked, to the rules, like somebody selling a copy of a thing they still
  // owned, which mktEscrowed() refuses. Every buy of that listing came back
  // as "Missing or insufficient permissions".
  it('the admin grant skips anything the admin has listed', () => {
    const page = fs.readFileSync('src/pages/ShopPage.jsx', 'utf8');
    expect(page, 'the grant no longer asks what is listed').toContain('fetchMyListedItemIds');
    expect(page).toContain("!owned.includes(id) && !listed.includes(id)");
  });

  it('grants nothing at all when the listings cannot be read', () => {
    // Granting on a failed read is how the item came back in the first place.
    const page = fs.readFileSync('src/pages/ShopPage.jsx', 'utf8');
    expect(page).toContain('if (listed === null) return;');
    const esc = fs.readFileSync('src/utils/economy/escrow.js', 'utf8');
    const fn = esc.slice(esc.indexOf('export async function fetchMyListedItemIds'));
    expect(fn.slice(0, 600)).toContain('return null;');
  });

  it('says something a player can act on when a sale is refused', () => {
    const util = fs.readFileSync('src/utils/economy/marketplace.js', 'utf8');
    expect(util).toContain('commitOrExplain');
    expect(util).toContain("e?.code === 'permission-denied'");
    expect(util).toMatch(/seller has the item back/);
  });
});

describe('the seller collecting', () => {
  const sale = { id: `${ME}__${RING.id}`, sellerUid: ME, itemId: RING.id, kind: 'coins', price: 25000, status: 'sold' };

  it('takes the price and DELETES the listing, which is what makes it a one-shot', async () => {
    // Not a `paid` flag. The listing is gone, so a replay has no listing to
    // read and the rule errors out rather than paying twice.
    await mkt.collectSale(ME, sale);
    expect(userOp().data.coins).toEqual({ __increment: 25000 });
    expect(listingOp().op).toBe('delete');
  });

  it('takes the item, not coins, when it was a trade', async () => {
    await mkt.collectSale(ME, { ...sale, kind: 'trade', wantItemId: BALL.id, price: 0 });
    expect(userOp().data.inventory).toEqual({ __arrayUnion: [BALL.id] });
    expect(userOp().data.coins).toBeUndefined();
  });

  it('refuses a listing that has not sold, and one that is not yours', async () => {
    await expect(mkt.collectSale(ME, { ...sale, status: 'open' })).rejects.toThrow(/not sold/i);
    await expect(mkt.collectSale(ME, { ...sale, sellerUid: THEM })).rejects.toThrow(/not your/i);
  });

  it('gives the item back when a listing is taken down', async () => {
    await mkt.cancelListing(ME, { ...sale, status: 'open' });
    expect(userOp().data.inventory).toEqual({ __arrayUnion: [RING.id] });
    expect(listingOp().op).toBe('delete');
  });
});

describe('tags cannot travel through here', () => {
  // A unique tag is owned via a doc in shopTags, and a custom tag's id is text
  // somebody chose. Either would leave the claim registry pointing at the
  // wrong person, and this path cannot move it.
  it('is refused by the client', async () => {
    const tag = SHOP_ITEMS.find(i => i.type === 'tag');
    expect(mkt.isSellable(tag)).toBe(false);
    h.user.inventory = [tag.id];
    await expect(mkt.listForCoins(ME, 'Me', tag, 5000)).rejects.toThrow(/tags cannot/i);
  });

  it('is refused by the rules too, catalogue tags and custom ones alike', () => {
    const fn = rules.slice(rules.indexOf('function isValidMarketList'));
    expect(fn.slice(0, 700)).toContain('!(removed[0] in tagIds())');
    expect(fn.slice(0, 700)).toContain("!removed[0].matches('^customtag_[a-z0-9]+$')");
  });

  it('keeps them out of the list of things you can offer', () => {
    expect(mkt.sellableInventory(SHOP_ITEMS.map(i => i.id)).some(i => i.type === 'tag')).toBe(false);
  });
});

describe('what the rules actually hold to', () => {
  const listingBlock = rules.slice(rules.indexOf('match /listings/{listingId}'));

  it('will not create a listing for an item the seller does not hold', () => {
    expect(listingBlock).toContain("data.get('inventory', []).hasAny([request.resource.data.get('itemId', '')])");
  });

  it('pins the listing id to the seller and the item, so one item is one listing', () => {
    expect(listingBlock).toContain("listingId == request.auth.uid + '__' + request.resource.data.get('itemId', '')");
  });

  it('checks the seller no longer holds the item before anyone can buy it', () => {
    // This is what makes the escrow real rather than merely intended: it
    // catches a listing created without the matching removal, AND a cancel
    // that took the item back without deleting the listing — which would
    // otherwise sell a second copy of something its seller still owns.
    expect(rules).toContain('function mktEscrowed');
    for (const fn of ['isValidMarketBuy', 'isValidMarketTake']) {
      const body = rules.slice(rules.indexOf(`function ${fn}`), rules.indexOf(`function ${fn}`) + 1100);
      expect(body, `${fn} does not check the escrow`).toContain('mktEscrowed(l)');
    }
  });

  it('lets a listing go open → sold and no other way', () => {
    expect(listingBlock).toContain("resource.data.get('status', '') == 'open'");
    expect(listingBlock).toContain("request.resource.data.get('status', '') == 'sold'");
    expect(listingBlock).toContain("request.resource.data.get('buyerUid', '') == request.auth.uid");
  });

  it('will not let a seller buy their own listing', () => {
    expect(listingBlock).toContain("request.resource.data.get('buyerUid', '') != resource.data.get('sellerUid', '')");
    for (const fn of ['isValidMarketBuy', 'isValidMarketTake']) {
      const body = rules.slice(rules.indexOf(`function ${fn}`), rules.indexOf(`function ${fn}`) + 1100);
      expect(body).toContain("l.get('sellerUid', '') != request.auth.uid");
    }
  });

  it('lets only the seller or an admin consume a listing', () => {
    expect(listingBlock).toMatch(/allow delete[\s\S]{0,200}sellerUid[\s\S]{0,80}isAdminEmail\(\)/);
  });

  it('rate-limits every market write off server time, which cannot be forged', () => {
    const fn = rules.slice(rules.indexOf('function mktCooled'), rules.indexOf('function mktCooled') + 400);
    expect(fn).toContain('request.time ==');
    expect(fn).toMatch(/duration\.value\(\d+, 's'\)/);
  });

  it('is honest in writing about the half it cannot enforce', () => {
    // The residual is real and it is documented rather than implied away. If
    // somebody deletes the explanation, they should have to delete this too.
    expect(util).toContain('RULES CANNOT BIND TWO DOCUMENTS\' WRITES TOGETHER');
    expect(util).toContain('WHAT IS NOT');
    expect(util).toContain('Forging one mints');
  });
});

describe('the client writes shapes the rules still admit', () => {
  // Every market write must land on one of the dispatcher's branches. A field
  // added on one side alone doesn't fail loudly — it fails as
  // permission-denied on every single market action.
  const branchSets = [...rules.matchAll(/affected\.hasOnly\((\[[^\]]*'mkt[^\]]*\])\)/g)]
    .map(m => m[1].match(/'([^']+)'/g).map(s => s.replace(/'/g, '')).sort());

  const admits = (written) => branchSets.some(b => written.every(f => b.includes(f)));

  it('found the marketplace branches at all', () => {
    expect(branchSets.length).toBe(3);
    for (const b of branchSets) expect(b).toContain('mktRef');
  });

  it('writes a shape the rules admit, for every action', async () => {
    const cases = {
      list: () => mkt.listForCoins(ME, 'Me', RING, 10000),
      trade: () => mkt.listForTrade(ME, 'Me', RING, BALL.id),
      cancel: () => mkt.cancelListing(ME, { id: 'x', sellerUid: ME, itemId: RING.id, status: 'open' }),
      buy: () => mkt.buyListing(ME, 'Me', { id: 'x', sellerUid: THEM, itemId: 'frame_storm', kind: 'coins', price: 100, status: 'open' }),
      take: () => mkt.takeTrade(ME, 'Me', { id: 'x', sellerUid: THEM, itemId: 'frame_storm', kind: 'trade', wantItemId: BALL.id, status: 'open' }),
      collectCoins: () => mkt.collectSale(ME, { id: 'x', sellerUid: ME, kind: 'coins', price: 100, status: 'sold' }),
      collectItem: () => mkt.collectSale(ME, { id: 'x', sellerUid: ME, kind: 'trade', wantItemId: BALL.id, status: 'sold' }),
    };
    for (const [name, fn] of Object.entries(cases)) {
      h.batches.length = 0;
      h.listings = {};
      h.user = { coins: 500000, inventory: [RING.id, BALL.id], equipped: {} };
      await fn();
      expect(admits(fields(userOp())), `${name} writes ${fields(userOp()).join(',')}`).toBe(true);
    }
  });

  it('stamps the listing it is acting on, since the rule has to go and read it', async () => {
    await mkt.buyListing(ME, 'Me', { id: 'the-listing', sellerUid: THEM, itemId: 'frame_storm', kind: 'coins', price: 100, status: 'open' });
    expect(userOp().data.mktRef).toBe('the-listing');
    expect(rules).toContain("get(/databases/$(database)/documents/listings/$(after.get('mktRef', 'none')))");
  });

  it('keeps the market fields out of a guest\'s reach', () => {
    // Matched to the function's closing brace rather than a fixed character
    // count: the list only ever grows, and a slice that stops short reports a
    // field as unprotected when it is simply further down.
    const block = rules.match(/function protectedUserFields\(\)\s*\{(.*?)\n {4}\}/s)[1];
    expect(block).toContain("'mktRef'");
    expect(block).toContain("'mktAt'");
  });
});
