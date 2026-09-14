/**
 * blocks.js — one player deciding never to hear from another.
 *
 * ── WHY THIS EXISTS NOW ─────────────────────────────────────────────────────
 *
 * Every social path in the app — friend requests, game invites, DMs, room
 * chat, the report sheet — was written for about a dozen people who are all
 * related. The site is about to be advertised, and the first stranger who
 * turns up unpleasant needs an answer a player can give themselves, on the
 * spot, without finding an admin: block them.
 *
 * ── WHAT A BLOCK DOES, AND WHERE ────────────────────────────────────────────
 *
 * A block is one document, `blocks/{me}_{them}`, and two things follow from
 * it, in two different places:
 *
 *   IN THE RULES (firestore.rules, `blockedEither`): a friend request, a game
 *   invite or a DM between the two of you is REFUSED, in either direction.
 *   That is the part that has to be a rule — the things that reach a person
 *   cannot be a filter the sender's client is trusted to apply.
 *
 *   IN THE CLIENT (this store): their room chat is hidden from you, and any
 *   friend request already sitting in your inbox from them disappears. That
 *   only affects what you see, so it can be a filter.
 *
 * Blocking also removes the friendship, because a blocked friend is a
 * contradiction and because the DM rule looks at friendship first.
 *
 * ── THE STORE ───────────────────────────────────────────────────────────────
 *
 * One listener on `blocks where blockerUid == me`, started at app root when
 * the user is known, read synchronously by whoever needs it (RoomChat, the
 * Friends page) through useSyncExternalStore. Same shape as photoDirectory
 * and for the same reason: a context would re-render every chat line in the
 * app whenever the set changed. A single equality filter, no orderBy, so no
 * composite index is needed — see the note in CLAUDE.md on indexes.
 */
import { useSyncExternalStore } from 'react';
import {
  collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, where,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { removeFriend } from './friends';
import { isGuest } from './guest';

export const blockIdFor = (blockerUid, targetUid) => `${blockerUid}_${targetUid}`;

let mine = new Set();          // uids I have blocked
let watching = null;           // the uid the listener is running for
let unsub = null;
const listeners = new Set();
const emit = () => { for (const cb of [...listeners]) cb(); };

/**
 * Start (or restart, for a different user) the block listener. Called from
 * the app root's auth effect, with null on sign-out. Idempotent per uid.
 */
export function startBlockWatch(uid) {
  if (uid === watching) return;
  if (unsub) { unsub(); unsub = null; }
  watching = uid || null;
  mine = new Set();
  emit();
  if (!uid) return;
  unsub = onSnapshot(
    query(collection(db, 'blocks'), where('blockerUid', '==', uid)),
    (snap) => {
      mine = new Set(snap.docs.map(d => d.data()?.targetUid).filter(Boolean));
      emit();
    },
    // A failed listen (offline, rules) leaves the set as it was. Blocks are
    // enforced by the rules for everything that matters; this is the view.
    () => {},
  );
}

/** The set of uids this player has blocked. A new Set on every change, so
 *  useSyncExternalStore sees the change; the same instance in between. */
export const blockedUids = () => mine;
export const isBlocked = (uid) => mine.has(uid);

export function watchBlocks(onChange) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/** React view of the block set. Re-renders the caller when it changes. */
export function useBlockedUids() {
  return useSyncExternalStore(watchBlocks, blockedUids, blockedUids);
}

/**
 * Block somebody. The block document goes first: it is the thing the rules
 * enforce, and if the friendship removal fails afterwards (offline, a rules
 * blip) the block still holds and the friend list heals on its own. Guests
 * cannot block — the rules refuse it, and a guest session is a throwaway
 * that a block would outlive by minutes.
 */
export async function blockPlayer(myUid, targetUid) {
  if (!myUid || !targetUid || myUid === targetUid) throw new Error('Could not block that player.');
  if (isGuest()) throw new Error('Create an account to block players.');
  await setDoc(doc(db, 'blocks', blockIdFor(myUid, targetUid)), {
    blockerUid: myUid, targetUid, at: serverTimestamp(),
  });
  // Optimistic: the listener will confirm, but the chat in front of the
  // player should empty of them NOW, not a round-trip later.
  mine = new Set([...mine, targetUid]);
  emit();
  try { await removeFriend(myUid, targetUid); } catch { /* heals via syncFriendUids */ }
}

export async function unblockPlayer(myUid, targetUid) {
  if (!myUid || !targetUid) return;
  await deleteDoc(doc(db, 'blocks', blockIdFor(myUid, targetUid)));
  mine = new Set([...mine].filter(u => u !== targetUid));
  emit();
}

/** Test seam — module state would otherwise leak between cases. */
export function _resetBlocks() {
  if (unsub) unsub();
  unsub = null; watching = null; mine = new Set(); listeners.clear();
}
