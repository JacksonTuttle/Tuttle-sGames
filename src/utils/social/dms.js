/**
 * dms.js — Firestore helpers for direct messages between friends.
 *
 * Follows the same "named-parties-only" write pattern as friends.js
 * (see that file's header): every dmThreads/{pairId} doc is keyed by the
 * sorted pair of uids, so either party can write to it without touching a
 * document they aren't named in.
 *
 *   dmThreads/{pairId}                — { uids: [uidA, uidB], lastMessage,
 *                                          lastMessageAt, lastSenderUid,
 *                                          unread: { [uid]: count },
 *                                          lastRead: { [uid]: timestamp } }
 *   dmThreads/{pairId}/messages/{id}  — { uid, text, createdAt }
 *
 * `unread` is the badge: a counter the sender bumps and the reader zeroes.
 * `lastRead` is WHERE you had read up to - a server stamp written when you
 * open the thread or send into it. The thread view draws its "new messages"
 * line above the first message from your friend that is newer than it. It
 * lives on the thread, not on the phone, because a DM follows you between
 * devices; the room chats keep theirs per device (chatRead.js).
 */
import {
  collection, doc, addDoc, setDoc, getDoc,
  query, where, orderBy, limit, onSnapshot, serverTimestamp, increment,
} from 'firebase/firestore';
import { db } from '../../firebase';

const MESSAGE_LIMIT = 50;
const MESSAGE_MAX_LENGTH = 500;

/** Deterministic doc id for a DM thread between two users (sorted pair). */
export function dmThreadId(uidA, uidB) {
  return [uidA, uidB].sort().join('_');
}

/** Sends a DM, creating the thread doc on first message. */
export async function sendDM({ fromUid, toUid, text }) {
  const trimmed = (text || '').trim().slice(0, MESSAGE_MAX_LENGTH);
  if (!trimmed || !fromUid || !toUid) return;
  const threadId = dmThreadId(fromUid, toUid);

  // Create/update the thread doc first so its `uids` field exists before the
  // message is written — security rules check the thread's `uids` to decide
  // whether a message create is allowed, which would fail on the very first
  // message if the thread doc didn't exist yet.
  await setDoc(doc(db, 'dmThreads', threadId), {
    uids: [fromUid, toUid].sort(),
    lastMessage: trimmed,
    lastMessageAt: serverTimestamp(),
    lastSenderUid: fromUid,
    unread: { [toUid]: increment(1), [fromUid]: 0 },
    // Sending is reading: you have the thread in front of you.
    lastRead: { [fromUid]: serverTimestamp() },
  }, { merge: true });

  await addDoc(collection(db, 'dmThreads', threadId, 'messages'), {
    uid: fromUid,
    text: trimmed,
    createdAt: serverTimestamp(),
  });
}

/** Streams all DM threads the given uid is a party to. */
export function listenDMThreads(uid, callback) {
  if (!uid) return () => {};
  const q = query(collection(db, 'dmThreads'), where('uids', 'array-contains', uid));
  return onSnapshot(q, snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))), () => callback([]));
}

/**
 * Streams the most recent messages in a thread, oldest first.
 *
 * DESCENDING AND REVERSED, because `asc` under a limit is not the most recent
 * fifty — it is the FIRST fifty. This said `asc`, so a thread that got past
 * the limit froze: the window stayed pinned to the oldest half and no new
 * message was ever delivered. A game room is short enough to hide that; a DM
 * thread with a family is not. The same line in RoomChat had the same bug,
 * found when the room chat stopped raising its unread badge.
 *
 * One ordered field and no `where`, so it rides the automatic index — nothing
 * composite has to be built by hand in the console for this.
 */
export function listenDMMessages(threadId, callback) {
  if (!threadId) return () => {};
  const q = query(collection(db, 'dmThreads', threadId, 'messages'), orderBy('createdAt', 'desc'), limit(MESSAGE_LIMIT));
  return onSnapshot(q, snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() })).reverse()), () => callback([]));
}

/**
 * Self-write: clears the caller's unread count for a thread and stamps where
 * they have read up to. Resolves to the PREVIOUS stamp (a Firestore
 * Timestamp, or null when there was none), read before the write, so the
 * thread view can draw its "new messages" line at the place the reader
 * actually left off. Reading it from the thread listener instead would race
 * this very write: the listener's first delivery can already carry the new
 * stamp, and the line would then sit under nothing.
 */
export async function markDMRead(threadId, uid) {
  if (!threadId || !uid) return null;
  const ref = doc(db, 'dmThreads', threadId);
  let previous = null;
  try {
    const snap = await getDoc(ref);
    previous = snap.exists() ? snap.data()?.lastRead?.[uid] ?? null : null;
  } catch {
    // offline or refused: no line, and the marker still moves below
  }
  try {
    await setDoc(ref, { unread: { [uid]: 0 }, lastRead: { [uid]: serverTimestamp() } }, { merge: true });
  } catch {
    // the unread badge clears on the next read either way
  }
  return previous;
}

/** Streams the total unread DM count across all of a user's threads. */
export function listenDMUnreadTotal(uid, callback) {
  if (!uid) return () => {};
  const q = query(collection(db, 'dmThreads'), where('uids', 'array-contains', uid));
  return onSnapshot(q, snap => {
    let total = 0;
    snap.forEach(d => { total += d.data().unread?.[uid] || 0; });
    callback(total);
  }, () => callback(0));
}
