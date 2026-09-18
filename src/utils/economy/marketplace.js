/**
 * marketplace.js — players selling and trading items to each other.
 *
 * Everything else in this app is a player changing their own doc. This is the
 * first thing where one person's write moves another person's property, and
 * Firestore rules have a hard limit that shapes the whole design:
 *
 *   RULES CANNOT BIND TWO DOCUMENTS' WRITES TOGETHER.
 *
 * Each write in a batch is judged on its own, against the state that existed
 * BEFORE the batch. A rule looking at the buyer's doc cannot see the seller's
 * half, and `get()` inside a rule reads committed state, never the batch it is
 * part of. So "the buyer paid AND the seller was paid" is not a thing a rule
 * can require. What follows is built to make that unenforceable step as small
 * and as bounded as possible.
 *
 * THE ITEM IS ESCROWED, NOT TRACKED
 * Listing an item REMOVES it from your inventory. The listing doc is where it
 * lives until someone buys it or you cancel. That single decision kills the
 * duplication bugs a "flagged as for sale" design invites: there is no window
 * where two people can hold a claim on one item, because for the whole life of
 * a listing nobody holds it at all. It also means the write that starts a sale
 * only ever takes something away from the person making it, which is why that
 * write needs no cross-document check at all — the worst a forged one can do
 * is destroy your own item.
 *
 * ONE LISTING PER ITEM, BY CONSTRUCTION
 * The listing id is `{sellerUid}__{itemId}` and creates are create-only, so a
 * second listing of the same item collides with the first instead of forging a
 * copy. Not a check that can be forgotten — a doc id that cannot exist twice.
 *
 * THE SELLER COLLECTS, THE BUYER DOES NOT PAY THEM DIRECTLY
 * A buyer never writes the seller's doc. The buyer pays out of their own
 * balance and flips the listing to `sold`; the seller later collects, and that
 * collect DELETES the listing. The delete is the point: it makes collecting a
 * one-shot. Had the buyer credited the seller directly, a forged
 * credit-the-seller write could be replayed forever and mint coins without
 * limit. Here the same forgery — flipping a listing to `sold` without paying —
 * is worth at most one listing's price, once, and costs the pair the item,
 * which is escrowed and never reaches the buyer.
 *
 * WHAT IS ACTUALLY ENFORCED, SERVER-SIDE
 *   · you cannot list an item you do not own (rules read your inventory)
 *   · you cannot list the same item twice (doc id)
 *   · a buyer's coins fall by exactly the listed price, and they receive
 *     exactly the listed item
 *   · a trade moves exactly the requested item out and the offered item in
 *   · a seller collects exactly the listed price, once, and only after a sale
 *   · every one of these is rate-limited off unforgeable server time
 *
 * WHAT IS NOT
 *   · that a `sold` flag was accompanied by a real payment. Forging one mints
 *     up to MARKET_MAX_PRICE coins, once per listing, and burns the item.
 *     That is the bound, and it is why the cap is not 10,000,000.
 *
 * TAGS ARE NOT SELLABLE. Unique tags are owned through a global claim doc in
 * `shopTags`, and a custom tag's id is text somebody chose for themselves.
 * Moving either through here would leave the claim registry pointing at the
 * wrong person, so they are excluded — in the client AND in the rules.
 */
import {
  collection, doc, deleteDoc, getDoc, onSnapshot, query, where,
  writeBatch, arrayUnion, arrayRemove, increment, serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { isGuest } from '../social/guest';
import { shortName } from '../format';
import { itemById, EQUIP_SLOTS } from './shop';
import { customTagItem } from './customTag';
import { ownedIncludingListed } from './escrow';
import { logCoins } from './coinLog';

/** A seller names their own price. The ceiling is not about what an item is
 *  "worth" — it is the bound on the one forgeable step above, so it has to be
 *  a number the economy could absorb if somebody fabricated it. */
export const MARKET_MIN_PRICE = 1;
export const MARKET_MAX_PRICE = 1000000;

/** Server-side cooldown between market actions, mirrored here so the UI can
 *  say why a rapid second tap did nothing. */
export const MARKET_COOLDOWN_MS = 3000;

export const listingId = (sellerUid, itemId) => `${sellerUid}__${itemId}`;

/** Tags carry an ownership record outside the inventory array (see the header),
 *  so they cannot travel through here. Everything else can. */
export const isSellable = (item) => !!item && item.type !== 'tag';

/** Resolve a listing's item to a card we can render. Custom tags can't be
 *  listed, but itemById returning null for anything unknown would blank the
 *  whole row, so fall back to a placeholder rather than crashing the list. */
export function listingItem(itemId) {
  return itemById(itemId) || customTagItem(itemId)
    || { id: itemId, type: 'unknown', name: itemId, desc: '', price: 0, icon: '❓' };
}

/** Items you hold that could be put up. Excludes anything already listed —
 *  those have left your inventory, so they simply aren't here. */
export function sellableInventory(inventory) {
  return (inventory || []).map(itemById).filter(isSellable);
}

/** Which equip slot (if any) has to be cleared before this item can leave.
 *  Tolerates a null item: listing data comes back off the wire, so an id the
 *  catalogue no longer knows must not take the whole trade screen down. */
const slotHolding = (equipped, item) =>
  item && EQUIP_SLOTS.includes(item.type) && equipped?.[item.type] === item.id ? item.type : null;

/** The equipped map with the listed item's slot emptied. Written as a whole
 *  map rather than a dotted path so the rules see one `equipped` change and
 *  can check every slot still points at something owned. */
const equippedWithout = (equipped, item) => {
  const slot = slotHolding(equipped, item);
  return slot ? { ...(equipped || {}), [slot]: null } : (equipped || {});
};

/**
 * Commit a purchase, and turn the one refusal a player can actually hit into
 * a sentence rather than "Missing or insufficient permissions".
 *
 * The rules refuse a sale whose seller still holds the item — that check is
 * what stops a cancelled-but-undeleted listing selling a second copy. From the
 * buyer's side there is nothing to see and nothing they can do about it, so
 * the raw Firebase string was the worst possible thing to show them.
 */
async function commitOrExplain(batch) {
  try {
    await batch.commit();
  } catch (e) {
    if (e?.code === 'permission-denied') {
      throw new Error('That listing is no longer valid — the seller has the item back. Ask them to put it up again.');
    }
    throw e;
  }
}

function assertMember() {
  if (isGuest()) throw new Error('Create an account to trade');
}

function assertPrice(price) {
  if (!Number.isInteger(price) || price < MARKET_MIN_PRICE || price > MARKET_MAX_PRICE) {
    throw new Error(`Price must be a whole number between ${MARKET_MIN_PRICE.toLocaleString()} and ${MARKET_MAX_PRICE.toLocaleString()}`);
  }
}

/**
 * Put an item up. `want` is either { price } or { wantItemId }.
 *
 * The user-doc half only ever removes something, so it needs no cross-document
 * check; the listing half is where ownership is proven, and it is a create, so
 * a second listing of the same item cannot exist.
 */
async function createListing(uid, displayName, item, want) {
  assertMember();
  if (!isSellable(item)) throw new Error('Tags cannot be listed — see the note in marketplace.js');
  const id = listingId(uid, item.id);
  const ref = doc(db, 'listings', id);
  if ((await getDoc(ref)).exists()) throw new Error('That item is already up for sale');

  const snap = await getDoc(doc(db, 'users', uid));
  const data = snap.exists() ? snap.data() : {};
  if (!(data.inventory || []).includes(item.id)) throw new Error('You do not own that');

  const batch = writeBatch(db);
  batch.set(ref, {
    sellerUid: uid,
    sellerName: displayName || 'Someone',
    itemId: item.id,
    kind: want.wantItemId ? 'trade' : 'coins',
    price: want.wantItemId ? 0 : want.price,
    wantItemId: want.wantItemId || '',
    status: 'open',
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'users', uid), {
    inventory: arrayRemove(item.id),
    equipped: equippedWithout(data.equipped, item),
    mktRef: id,
    mktAt: serverTimestamp(),
  });
  await batch.commit();
}

// Both are async so a rejected price arrives the same way a rejected write
// does — callers have one failure path to handle, not two.
export async function listForCoins(uid, displayName, item, price) {
  assertPrice(price);
  return createListing(uid, displayName, item, { price });
}

export async function listForTrade(uid, displayName, item, wantItemId) {
  if (!itemById(wantItemId)) throw new Error('Pick something to trade for');
  if (wantItemId === item.id) throw new Error('Pick something other than the item you are offering');
  return createListing(uid, displayName, item, { wantItemId });
}

/** Take your own listing down and get the item back. */
export async function cancelListing(uid, listing) {
  if (listing.sellerUid !== uid) throw new Error('Not your listing');
  if (listing.status !== 'open') throw new Error('That already sold');
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid), {
    inventory: arrayUnion(listing.itemId),
    mktRef: listing.id,
    mktAt: serverTimestamp(),
  });
  batch.delete(doc(db, 'listings', listing.id));
  await batch.commit();
}

/**
 * Buy a listing for coins. The buyer's own balance is what moves; the seller
 * is paid when they next collect (see the header for why it isn't done here).
 */
export async function buyListing(uid, displayName, listing) {
  assertMember();
  if (listing.sellerUid === uid) throw new Error("That's your own listing");
  if (listing.status !== 'open') throw new Error('Someone just bought that');
  if (listing.kind !== 'coins') throw new Error('That one is a trade, not a sale');

  const snap = await getDoc(doc(db, 'users', uid));
  const data = snap.exists() ? snap.data() : {};
  const coins = typeof data.coins === 'number' ? data.coins : 100;
  if (coins < listing.price) throw new Error('Not enough coins');
  // Escrow counts as owning it — see escrow.js. Buying a second copy of
  // something you have up for sale yourself would pay for an item that
  // vanishes the moment your own listing comes down.
  const owned = await ownedIncludingListed(uid, data.inventory || []);
  if (owned.includes(listing.itemId)) throw new Error('You already own that');

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid), {
    coins: increment(-listing.price),
    inventory: arrayUnion(listing.itemId),
    mktRef: listing.id,
    mktAt: serverTimestamp(),
  });
  batch.update(doc(db, 'listings', listing.id), {
    status: 'sold',
    buyerUid: uid,
    buyerName: displayName || 'Someone',
    soldAt: serverTimestamp(),
  });
  await commitOrExplain(batch);
  // A transfer, not a sink: the seller collects the same amount later, so the
  // economy nets to zero. Logging both halves under `transfer` is what stops
  // a busy trading day reading as inflation.
  logCoins({ uid, name: displayName, source: 'marketBuy', amount: -listing.price,
    stake: listing.price, detail: `Bought ${listing.itemId} from ${listing.sellerName || 'someone'}` });
}

/**
 * Complete a trade: hand over the item the seller asked for, receive theirs.
 * One write, both halves — the taker's inventory is the only place either item
 * moves through, so this side genuinely is atomic.
 */
export async function takeTrade(uid, displayName, listing) {
  assertMember();
  if (listing.sellerUid === uid) throw new Error("That's your own listing");
  if (listing.status !== 'open') throw new Error('Someone just took that');
  if (listing.kind !== 'trade') throw new Error('That one is a sale, not a trade');

  const snap = await getDoc(doc(db, 'users', uid));
  const data = snap.exists() ? snap.data() : {};
  const inventory = data.inventory || [];
  if (!inventory.includes(listing.wantItemId)) throw new Error("You don't have what they asked for");
  // Escrow counts as owning it — see escrow.js.
  if ((await ownedIncludingListed(uid, inventory)).includes(listing.itemId)) {
    throw new Error('You already own that');
  }

  const given = itemById(listing.wantItemId);
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid), {
    inventory: [...inventory.filter(id => id !== listing.wantItemId), listing.itemId],
    equipped: equippedWithout(data.equipped, given),
    mktRef: listing.id,
    mktAt: serverTimestamp(),
  });
  batch.update(doc(db, 'listings', listing.id), {
    status: 'sold',
    buyerUid: uid,
    buyerName: displayName || 'Someone',
    soldAt: serverTimestamp(),
  });
  await commitOrExplain(batch);
}

/**
 * Take delivery of a sale: coins for a sale, the requested item for a trade.
 * Deleting the listing in the same batch is what makes this a one-shot — a
 * replay finds no listing to read and is refused.
 */
export async function collectSale(uid, listing) {
  if (listing.sellerUid !== uid) throw new Error('Not your listing');
  if (listing.status !== 'sold') throw new Error('That has not sold');

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid), listing.kind === 'trade'
    ? { inventory: arrayUnion(listing.wantItemId), mktRef: listing.id, mktAt: serverTimestamp() }
    : { coins: increment(listing.price), mktRef: listing.id, mktAt: serverTimestamp() });
  batch.delete(doc(db, 'listings', listing.id));
  await batch.commit();
  if (listing.kind !== 'trade' && listing.price) {
    logCoins({ uid, source: 'marketSale', amount: listing.price,
      detail: `Sold ${listing.itemId} to ${listing.buyerName || 'someone'}` });
  }
}

/**
 * Collect everything waiting, one at a time. Sequential on purpose: each
 * collect is rate-limited server-side, so firing them together would have all
 * but the first refused.
 */
export async function collectAllSales(uid, listings) {
  const mine = listings.filter(l => l.sellerUid === uid && l.status === 'sold');
  const done = [];
  for (const listing of mine) {
    try {
      await collectSale(uid, listing);
      done.push(listing);
      await new Promise(r => setTimeout(r, MARKET_COOLDOWN_MS + 250));
    } catch (e) {
      console.error('Collecting a sale failed — it stays waiting:', e);
      break;
    }
  }
  return done;
}

/** Every listing, live. Small enough to hold in one snapshot for a long while;
 *  when it isn't, this is the place to add a query. */
export function listenListings(callback) {
  return onSnapshot(collection(db, 'listings'),
    snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    (e) => { console.error('listenListings failed — the market will look empty:', e); callback([]); });
}

/**
 * Only MY listings, live - what the sale toast on every screen watches.
 * One equality filter, which rides Firestore's automatic single-field index;
 * the sold/open split is done on the phone, because a second filter would
 * need a composite index made by hand (see CLAUDE.md), and a seller has a
 * handful of listings at most.
 */
export function listenMyListings(uid, callback) {
  const q = query(collection(db, 'listings'), where('sellerUid', '==', uid));
  return onSnapshot(q,
    snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    (e) => { console.error('listenMyListings failed - sales will not announce themselves:', e); callback([]); });
}

/**
 * What to tell a seller about a sale, in three lines: who, what changed
 * hands, and what they have once they collect. "Give the player like a pop
 * up saying someone bought your item, or someone traded with you, and
 * display what they got in the trade." Pure, so the wording is testable
 * without a listener.
 */
export function saleNotice(listing) {
  const who = shortName(listing.buyerName || 'Someone');
  const item = listingItem(listing.itemId).name;
  if (listing.kind === 'trade') {
    const got = listingItem(listing.wantItemId).name;
    return {
      title: `${who} traded with you!`,
      detail: `Their ${got} for your ${item}.`,
      got: `${got} is in your inventory.`,
    };
  }
  const price = Number(listing.price) || 0;
  return {
    title: `${who} bought your ${item}!`,
    detail: `${price.toLocaleString()} coins are waiting for you.`,
    got: `+${price.toLocaleString()} coins banked.`,
  };
}

/** Admin: pull a listing down without being its seller. The item is escrowed
 *  in the listing, so this destroys it — which is why it is admin-only and why
 *  the button says so. */
export async function adminRemoveListing(listingId_) {
  await deleteDoc(doc(db, 'listings', listingId_));
}
