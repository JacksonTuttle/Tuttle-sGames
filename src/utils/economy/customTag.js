/**
 * customTag.js — player-written 1-of-1 tags, bought for coins and released
 * only after an admin has read them.
 *
 * The catalogue tags in shop.js are safe because someone wrote them in
 * advance. A tag the player types is not, so the money and the tag are
 * deliberately separated in time:
 *
 *   request  — coins leave immediately and the text is claimed as pending.
 *              Nothing is added to the inventory, so an unread tag cannot be
 *              worn while it waits.
 *   approve  — an admin adds the item to the owner's inventory. Now it can
 *              be equipped, and the coins are spent for good.
 *   deny     — an admin refunds the full price. The claim doc STAYS, so the
 *              text nobody was allowed to have stays unavailable to everyone
 *              rather than being requested again by the next player.
 *
 * Uniqueness is the document id: customTags/{slug}, slug being the text
 * lowercased. Firestore refuses a second create at the same path, so "already
 * taken" is enforced by the database rather than by a check that could race.
 * Two players submitting the same text in the same second cannot both win —
 * the loser's whole batch, coins included, fails.
 *
 * The badge shows the slug uppercased, which is how every other tag renders
 * too, so no screen has to fetch a customTags doc to draw one.
 */
import {
  doc, getDoc, collection, query, where, onSnapshot, writeBatch, increment, arrayUnion,
  arrayRemove,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { isGuest } from '../social/guest';
import { SHOP_ITEMS, UNIQUE_TAG_IDS, tagsHeld } from './shop';
import { logCoins } from './coinLog';

export const CUSTOM_TAG_PRICE = 50000;
export const CUSTOM_TAG_MAX_LEN = 8;
// Half back on a sale — the same shape as the catalogue tags' 15,000/10,000,
// and the gap is what stops a tag being churned for free.
export const CUSTOM_TAG_RESELL_PRICE = 25000;

/** Inventory id for an approved custom tag. */
export const customTagItemId = (slug) => `customtag_${slug}`;
export const isCustomTagId = (id) => typeof id === 'string' && id.startsWith('customtag_');
export const slugFromItemId = (id) => (isCustomTagId(id) ? id.slice('customtag_'.length) : null);

/**
 * Texts nobody may claim.
 *
 * Every catalogue tag's own name is in here: the badge renders the same
 * whether it came from the catalogue or from a custom claim, so allowing
 * "goat" alongside tag_goat would put two players in an identical GOAT badge
 * and quietly end the 1-of-1 promise. FOUNDER is the badge beside the
 * founder's name, and ADMIN would read as an official title.
 */
export const RESERVED_TAG_TEXTS = [
  ...SHOP_ITEMS.filter(i => i.type === 'tag').map(i => i.name.toLowerCase()),
  'founder', 'admin', 'mod', 'staff', 'tuttle',
];

/** The doc id (and badge text, lowercased) for a piece of typed input. */
export const slugify = (text) => String(text ?? '').trim().toLowerCase();

/**
 * Why a tag can't be requested, or null if it can.
 *
 * Alphanumeric only: the slug IS the document id, so anything that needs
 * escaping in a path is out, and it keeps two visually identical tags from
 * being two different claims.
 */
export function validateTagText(text) {
  const slug = slugify(text);
  if (!slug) return 'Type the tag you want.';
  if (slug.length > CUSTOM_TAG_MAX_LEN) return `${CUSTOM_TAG_MAX_LEN} characters max.`;
  if (!/^[a-z0-9]+$/.test(slug)) return 'Letters and numbers only.';
  if (RESERVED_TAG_TEXTS.includes(slug)) return 'That one is reserved.';
  return null;
}

/** The badge text for whatever is in someone's tag slot, or null for none. */
export function tagBadgeLabel(equippedTagId) {
  if (!equippedTagId) return null;
  if (isCustomTagId(equippedTagId)) return slugFromItemId(equippedTagId).toUpperCase();
  const item = SHOP_ITEMS.find(i => i.id === equippedTagId);
  return item?.type === 'tag' ? item.name.toUpperCase() : null;
}

/** A catalogue-shaped item for an owned custom tag, so the shop's inventory
 *  list can render one without special-casing every card. */
export function customTagItem(id) {
  const slug = slugFromItemId(id);
  if (!slug) return null;
  return {
    id, type: 'tag', name: slug.toUpperCase(), icon: '🏷️', unique: true, custom: true,
    price: CUSTOM_TAG_PRICE,
    desc: 'Your own one-of-a-kind tag. Nobody else can ever have this text.',
  };
}

/** Whether a text is free to claim. Advisory only — the create is what
 *  actually decides, and it decides atomically. */
export async function isTagTextAvailable(text) {
  const slug = slugify(text);
  if (!slug) return false;
  try {
    const snap = await getDoc(doc(db, 'customTags', slug));
    return !snap.exists();
  } catch {
    return false; // can't prove it's free — let the create be the judge
  }
}

/**
 * Buy a custom tag: coins out, claim doc created pending, nothing equippable
 * yet. `pendingCustomTag` on the user doc is what the security rule reads to
 * tie the payment to the claim it paid for — without it a bare coin decrement
 * would have to be allowed on its own.
 */
export async function requestCustomTag(uid, text, displayName) {
  if (isGuest()) throw new Error('Create an account to shop');
  const slug = slugify(text);
  const bad = validateTagText(slug);
  if (bad) throw new Error(bad);

  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  const data = snap.exists() ? snap.data() : {};
  const coins = typeof data.coins === 'number' ? data.coins : 100;
  if (data.pendingCustomTag) throw new Error('You already have a tag waiting for approval');
  if (coins < CUSTOM_TAG_PRICE) throw new Error('Not enough coins');
  // One tag at a time, same as the catalogue ones — a custom tag is still a
  // tag, and paying for one you couldn't wear would be a bad surprise at the
  // end of an approval wait.
  if (tagsHeld(data.inventory || []).length > 0) {
    throw new Error('You can only own one tag — sell your current one first');
  }

  const batch = writeBatch(db);
  // Create-only in the rules: if someone claimed this text first, the whole
  // batch fails and the coins never move.
  batch.set(doc(db, 'customTags', slug), {
    slug,
    ownerUid: uid,
    ownerName: displayName || 'Player',
    status: 'pending',
    price: CUSTOM_TAG_PRICE,
    requestedAt: Date.now(),
  });
  batch.update(userRef, {
    coins: increment(-CUSTOM_TAG_PRICE),
    pendingCustomTag: slug,
  });
  await batch.commit();
  logCoins({ uid, name: displayName, source: 'customTag', amount: -CUSTOM_TAG_PRICE,
    stake: CUSTOM_TAG_PRICE, detail: `Requested "${slug}"` });
  return slug;
}

/** Live feed of every request awaiting a decision (admin screen). */
export function listenPendingCustomTags(callback) {
  return onSnapshot(
    query(collection(db, 'customTags'), where('status', '==', 'pending')),
    snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    () => callback([]),   // denied read — show an empty queue, not a crash
  );
}

/** Live feed of one player's own requests, for the shop's status card. */
export function listenMyCustomTags(uid, callback) {
  if (!uid) return () => {};
  return onSnapshot(
    query(collection(db, 'customTags'), where('ownerUid', '==', uid)),
    snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    () => callback([]),   // ditto — the shop still works without the card
  );
}

/**
 * Approve: the tag lands in the owner's inventory and the hold on their
 * profile clears. Admin-only — this writes another player's user doc, which
 * only the isAdminEmail() clause in the rules permits.
 */
export async function approveCustomTag(request) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'customTags', request.slug), {
    status: 'approved', decidedAt: Date.now(),
  });
  batch.set(doc(db, 'users', request.ownerUid), {
    inventory: arrayUnion(customTagItemId(request.slug)),
    pendingCustomTag: '',
  }, { merge: true });
  await batch.commit();
  // NO logCoins HERE, deliberately, and it is worth saying why because there
  // used to be one.
  //
  // Approving moves NO COINS. The player paid at request time, that purchase
  // was logged as a sink then, and approving hands over the item they already
  // bought. What sat here instead was the refund log belonging to
  // denyCustomTag below — copied onto the wrong one of two adjacent functions,
  // wording and all: it read `Refund — "slug" denied` on the APPROVE path.
  //
  // It was wrong in both directions at once. Every approval invented a
  // +CUSTOM_TAG_PRICE refund that never happened, and every denial made a real
  // one that went unrecorded, so the Coin Tracker over-counted by 50,000 a time
  // on one path and under-counted by 50,000 on the other.
}

/**
 * Deny: full refund, hold cleared, and the claim doc kept.
 *
 * Keeping it is the point — a text was refused for a reason, and deleting the
 * doc would put it straight back on the shelf for the next player to buy and
 * be refused for the same reason. releaseCustomTag exists for when the
 * refusal wasn't about the text itself.
 */
export async function denyCustomTag(request, reason = '') {
  const batch = writeBatch(db);
  batch.update(doc(db, 'customTags', request.slug), {
    status: 'denied', decidedAt: Date.now(), reason,
  });
  batch.set(doc(db, 'users', request.ownerUid), {
    coins: increment(request.price || CUSTOM_TAG_PRICE),
    pendingCustomTag: '',
  }, { merge: true });
  await batch.commit();
  // THIS is the refund, so this is where it goes on the ledger. A denied
  // request that showed only as money leaving would read as a sink that never
  // returns — which is exactly how it read, because this call had been written
  // into approveCustomTag above instead. See the note there.
  logCoins({ uid: request.ownerUid, name: request.ownerName, source: 'customTag',
    amount: request.price || CUSTOM_TAG_PRICE, detail: `Refund — "${request.slug}" denied` });
}

/**
 * Sell an approved custom tag back for CUSTOM_TAG_RESELL_PRICE, releasing the
 * text for anyone to claim again. Unequips it first if it's being worn.
 *
 * The claim doc is deleted in the same batch as the inventory removal, and
 * the rules bind the two together from BOTH sides: the delete is only allowed
 * when the item is gone from the seller's inventory afterwards. Otherwise
 * someone could free the text while still wearing the badge, and two players
 * would end up in the same one — the exact thing 1-of-1 means.
 *
 * Whoever claims the text next pays full price and goes through approval
 * again; nothing about it being approved once carries over.
 */
export async function resellCustomTag(uid, itemId) {
  const slug = slugFromItemId(itemId);
  if (!slug) throw new Error('Not a custom tag');
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  const data = snap.exists() ? snap.data() : {};
  const inventory = data.inventory || [];
  if (!inventory.includes(itemId)) throw new Error('Not owned');
  const equipped = data.equipped || {};
  const nextEquipped = equipped.tag === itemId ? { ...equipped, tag: null } : equipped;

  const batch = writeBatch(db);
  batch.update(userRef, {
    coins: increment(CUSTOM_TAG_RESELL_PRICE),
    inventory: arrayRemove(itemId),
    equipped: nextEquipped,
  });
  batch.delete(doc(db, 'customTags', slug));
  await batch.commit();
  logCoins({ uid, source: 'sellBack', amount: CUSTOM_TAG_RESELL_PRICE, detail: `Sold custom tag "${slug}"` });
}

/** Frees a denied text for anyone to request again. Deliberately separate
 *  from denying, and never automatic. */
export async function releaseCustomTag(request) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'customTags', request.slug));
  await batch.commit();
}

/** Guards the catalogue against a reserved-list that has gone stale — used by
 *  tests, and cheap enough to keep exported. */
export const CATALOGUE_TAG_IDS = UNIQUE_TAG_IDS;
