/**
 * escrow.js — what you own that isn't in your inventory.
 *
 * Listing an item in the marketplace REMOVES it from `inventory`; the listing
 * doc is where it lives until somebody buys it or you take it down. That is
 * deliberate and it is what makes a listing safe — for the whole life of a
 * listing nobody holds the item, so there is no window in which two people can
 * claim it. See the header of marketplace.js.
 *
 * The cost of that design is this file. For the few seconds — or days — that a
 * listing is open, `inventory` is NOT the answer to "does this player own
 * this?", and every path that hands out an item asks exactly that question:
 *
 *   · a loot box asks it to decide new item vs. duplicate refund
 *   · the shop asks it to decide Buy vs. Owned
 *   · a market buy asks it to refuse something you already have
 *
 * Answering from `inventory` alone quietly loses a copy. The inventory is a
 * SET — `arrayUnion` on an id that is already there is a no-op — so granting
 * a listed item writes a second copy that does not exist, and the moment the
 * listing comes down and unions the escrowed one back, the two collapse into
 * one. The player paid for a box, watched an item come out of it, took their
 * listing down, and ended up with exactly what they started with and no
 * explanation. That was reported, and this is the fix.
 *
 * WHAT A FAILED READ MEANS
 *
 * `fetchMyListedItemIds` returns null rather than [] when it cannot read, and
 * callers must tell the two apart. "You have nothing listed" and "I don't know
 * what you have listed" lead to opposite safe actions depending on what is
 * being decided, so the distinction is preserved here and settled at each call
 * site rather than papered over with a default.
 */
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../firebase';

/**
 * The item ids this player currently has escrowed in listings, or null if the
 * listings could not be read.
 *
 * Null rather than empty on failure: the original bug was an admin grant that
 * treated an unreadable listings collection as "nothing is listed" and handed
 * the seller back an item they had already escrowed — which left them looking,
 * to the rules, like somebody selling a copy of a thing they still owned, so
 * every buy of that listing failed with "Missing or insufficient permissions".
 */
export async function fetchMyListedItemIds(uid) {
  if (!uid) return [];
  try {
    const snap = await getDocs(query(collection(db, 'listings'), where('sellerUid', '==', uid)));
    return snap.docs.map(d => d.data()?.itemId).filter(Boolean);
  } catch {
    return null;
  }
}

/**
 * Everything this player owns, inventory and escrow together — the list to ask
 * "do they already have this?" of.
 *
 * A failed read falls back to the inventory alone. That is the pre-existing
 * behaviour rather than a refusal on purpose: this is used to decide whether a
 * reward is new or a duplicate, and a listings collection that is briefly
 * unreadable must not stop somebody opening a box. The worst case is the old
 * bug, for that one open; the alternative is a dead button.
 */
export async function ownedIncludingListed(uid, inventory = []) {
  const listed = await fetchMyListedItemIds(uid);
  if (!listed?.length) return inventory;
  return [...new Set([...inventory, ...listed])];
}
