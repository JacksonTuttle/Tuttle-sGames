/**
 * friends.js — Firestore helpers for the Friends system.
 *
 * Data model (see plan for full rationale): every document is designed so it
 * only ever needs to be written by one of the two users it names — no
 * cross-user-document writes — so the Firestore security rules can stay simple
 * ("allow if your uid is one of the named parties").
 *
 *   users/{uid}.friendCode   — persistent 6-char code, lazily generated
 *   users/{uid}.displayName  — kept in sync (self-write) so friends can be listed by name
 *   users/{uid}.lastSeen     — global presence heartbeat (see usePresence)
 *   users/{uid}.activeGame   — { game, roomCode, status } | null, self-written on lobby/game enter+exit
 *   friendCodes/{code}       — { uid } lookup table for "search by code"
 *   friendRequests/{id}      — { fromUid, toUid, status: 'pending', ... }
 *   friendships/{uidA_uidB}  — { uids: [uidA, uidB] }, doc id is the sorted pair
 *   gameInvites/{id}         — { fromUid, toUid, game, roomCode, status: 'pending' }
 */
import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc,
  query, where, documentId, onSnapshot, serverTimestamp, arrayUnion, arrayRemove,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { isGuest, isGuestProfile } from './guest';
import { STARTING_COINS } from '../economy/coins';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const FRIEND_CODE_ATTEMPTS = 5;

function generateFriendCode() {
  return Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
}

function pairId(uidA, uidB) {
  return [uidA, uidB].sort().join('_');
}

/** Splits an array into chunks for Firestore's 10-item `in` query limit. */
function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * Returns the user's persistent friend code, generating and claiming a unique
 * one on first use. Also keeps `displayName` in sync on the user's own doc
 * (self-write) so other users can see their name in lists/requests.
 */
export async function fetchOrCreateFriendCode(uid, { displayName } = {}) {
  if (!uid) return null;
  // Never mint a code for a guest — an unclaimed code is the one way a guest
  // could still be looked up and added by someone who never shared a lobby
  // with them.
  if (isGuest()) return null;
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  const data = snap.exists() ? snap.data() : {};

  // Skip the auth-name auto-sync if an admin has overridden this user's name —
  // otherwise opening the friends page would revert the admin's correction.
  if (displayName && !data.adminRenamed && displayName.slice(0, 40) !== data.displayName) {
    await setDoc(userRef, { displayName: displayName.slice(0, 40) }, { merge: true });
  }

  if (data.friendCode) return data.friendCode;

  for (let attempt = 0; attempt < FRIEND_CODE_ATTEMPTS; attempt++) {
    const code = generateFriendCode();
    const codeRef = doc(db, 'friendCodes', code);
    const codeSnap = await getDoc(codeRef);
    if (!codeSnap.exists()) {
      await setDoc(codeRef, { uid });
      await setDoc(userRef, { friendCode: code }, { merge: true });
      return code;
    }
  }
  return null;
}

/**
 * Mirrors the auth displayName onto users/{uid} (self-write, best-effort).
 * Called at app start for every signed-in user — previously this only
 * happened when someone opened the Friends page, so users who never visited
 * that tab had no name on their profile doc and showed up as "Player" in
 * everyone's friend lists.
 */
/**
 * ── WHEN THIS ACCOUNT WAS MADE ──────────────────────────────────────────────
 *
 * "Can we also add a thing for an admin only of it shows who has all signed
 * up? And sort it from recent to least recent?" — and nothing in `users/{uid}`
 * knew. The documents carried a last-seen heartbeat and nothing about the day
 * they began, so the nearest answer the admin panel could give was "most
 * recently seen", which puts a cousin who joined in June above somebody who
 * signed up this morning and has not come back.
 *
 * THE NUMBER IS NOT INVENTED HERE. It is `metadata.creationTime`, which
 * Firebase Auth keeps for every account and hands to that account's own
 * client — NOT a server stamp taken at the moment of first noticing, which
 * would have claimed the whole family signed up on the day this shipped, a
 * lie that gets more convincing with age. Every account carries its real
 * date, including ones made long before this field existed: the stamp lands
 * the next time that person opens the app.
 *
 * Written once. The `in` check means a document that already has it is never
 * written again, so this costs one write per account ever rather than one per
 * app start. (It was briefly a lazy `await import()`, on the reasoning that a
 * one-time backfill does not belong in the entry chunk. That made the first
 * load BIGGER, not smaller: the chunk-loader preamble Vite adds for a dynamic
 * import outweighs four lines several times over. Measured, reverted.)
 *
 * IT IS CLIENT-WRITABLE, AND THAT IS ACCEPTED. `joinedAt` is deliberately NOT
 * on protectedUserFields(), so it rides the ordinary profile-edit clause and
 * costs the rule budget nothing — `users/{uid}` sits at Firestore's 1000
 * expression limit and a clause added there can break an unrelated one. The
 * trade is that somebody with developer tools could backdate their own
 * signup. Nothing pays on it, nothing is gated on it, and it is shown on one
 * admin screen; a forged date buys its author a wrong row in a list only the
 * owner reads. Do not key anything that matters on it.
 */
function joinedAtFor(user, data) {
  if ('joinedAt' in (data || {})) return null;
  // `ms` rather than Number.isFinite: an unparseable creationTime gives NaN,
  // which is falsy, and the only other falsy value is the epoch itself. Null
  // rather than an Invalid Date, which Firestore would take and the admin
  // panel would render as nonsense.
  const ms = Date.parse(user?.metadata?.creationTime || '');
  return ms ? new Date(ms) : null;
}

export async function syncDisplayName(user) {
  if (!user?.uid) return;
  // Cut to the bound the rules put on displayName (40). A Google account can
  // carry a longer name, and an over-long mirror would be refused — and with
  // it, since this is the profile's first write, the whole account's start.
  const name = (user.displayName || user.email?.split('@')[0] || '').slice(0, 40);
  if (!name) return;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    const data = snap.exists() ? snap.data() : {};
    const joinedAt = joinedAtFor(user, data);
    const update = {};
    // Never fight an admin rename (same guard as the Friends-page sync)
    if (!data.adminRenamed && data.displayName !== name) {
      /**
       * A PROFILE IS BORN WITH A BALANCE, and it has to be.
       *
       * This is usually the FIRST thing ever written to a new player's
       * document — it runs on every app start, and nothing else creates one —
       * so for a moment the profile existed with a display name and no `coins`
       * field at all. That is not the same as a hundred coins to the security
       * rules: every payout clause is written as
       * `after.coins == before.get('coins', 100) + payout`, while an
       * `increment` on a field that is not there commits the payout alone. The
       * two disagree by exactly a hundred and the write is refused.
       *
       * A new account could therefore fail to claim its daily bonus, on the
       * first screen it ever saw, and be told to check its connection. Which
       * of the two writes landed first decided whether it happened.
       *
       * The balance is only ever seeded on CREATION — `snap.exists()` guards
       * it — because writing it on an update would hand every returning player
       * a hundred coins and delete whatever they had.
       */
      update.displayName = name;
      if (!snap.exists()) update.coins = STARTING_COINS;
    }
    /**
     * ONE WRITE, NOT TWO. The name was already right on every app start after
     * the first — and for an account that existed before `joinedAt` did, that
     * is the only case there is, so the stamp cannot hang off the rename or
     * the signup list would cover only the people who happen to change their
     * name afterwards. Collecting both into one payload backfills every
     * account AND keeps a launch that changes nothing to zero writes.
     */
    if (joinedAt) update.joinedAt = joinedAt;
    if (Object.keys(update).length) await setDoc(ref, update, { merge: true });
  } catch { /* best-effort — retried next app start */ }
}

/** Looks up a uid from a friend code, or null if no one has claimed it. */
export async function findUidByFriendCode(code) {
  const trimmed = (code || '').trim().toUpperCase();
  if (trimmed.length !== 6) return null;
  const snap = await getDoc(doc(db, 'friendCodes', trimmed));
  return snap.exists() ? snap.data().uid : null;
}

export async function sendFriendRequest({ fromUid, fromName, toUid, toName }) {
  if (!fromUid || !toUid || fromUid === toUid) return;

  // Guests are not addable, in either direction. They sit in lobbies like
  // anyone else, so a member's "Add Friend" button would otherwise happily
  // fire a request at a session that has no friends list to receive it —
  // and a guest tapping the same button would send one it can't act on.
  //
  // Checked here rather than at each of the five call sites, so a new
  // "Add Friend" button anywhere inherits the rule instead of having to
  // remember it. The security rules enforce the same thing server-side;
  // this exists so the UI can fail cleanly instead of on a rejected write.
  if (isGuest()) throw new Error('Guests cannot send friend requests');
  try {
    const target = await getDoc(doc(db, 'users', toUid));
    if (isGuestProfile(target.data())) throw new Error('That player is a guest');
  } catch (e) {
    if (e?.message === 'That player is a guest') throw e;
    // A failed read is not proof of anything — fall through and let the
    // rules decide, rather than blocking a legitimate request on a blip.
  }

  // Already friends? Nothing to send. NOTE: the rules only let us read
  // friendship docs we're a party to — for a non-friend the read is DENIED,
  // which is itself the answer ("not friends"), so treat errors as absence.
  try {
    const friendship = await getDoc(doc(db, 'friendships', pairId(fromUid, toUid)));
    if (friendship.exists()) return;
  } catch { /* permission denied ⇒ not friends — proceed */ }

  // If the other person already sent us a request, auto-accept instead of creating a duplicate.
  const reverseSnap = await getDocs(query(
    collection(db, 'friendRequests'),
    where('fromUid', '==', toUid),
    where('toUid', '==', fromUid),
    where('status', '==', 'pending'),
  ));
  if (!reverseSnap.empty) {
    const existing = { id: reverseSnap.docs[0].id, ...reverseSnap.docs[0].data() };
    await respondToFriendRequest(existing, true);
    return;
  }

  /**
   * ── NO PICTURES ON A REQUEST ──────────────────────────────────────────────
   *
   * This used to carry fromPhotoURL and toPhotoURL, and went to some trouble
   * to fill the first in: callers kept passing auth.currentUser.photoURL,
   * which this app never writes, so the code did an extra read of
   * users/{fromUid} to fetch the real one.
   *
   * All of it is gone, for two reasons. A friendRequest is written by an
   * ordinary client under ordinary rules, so a picture copied onto it is an
   * UNMODERATED image shown next to a name — the same hole that was closed
   * everywhere else. And the screens no longer read it anyway: FriendsPage
   * renders <PlayerAvatar uid={req.fromUid} />, which looks the moderated
   * photo up itself.
   *
   * Dropping it also removes a Firestore read from every single request.
   *
   * `fromName`/`toName` stay: they are read as a fallback label before a
   * profile has loaded, they are a few bytes, and they are not an image.
   *
   * Deterministic doc id (fromUid_toUid): re-sending just overwrites the same
   * request doc, so duplicate requests to the same person are impossible.
   */
  await setDoc(doc(db, 'friendRequests', `${fromUid}_${toUid}`), {
    fromUid, fromName,
    toUid, toName: toName || 'Player',
    status: 'pending',
    createdAt: serverTimestamp(),
  });
}

export async function cancelFriendRequest(requestId) {
  await deleteDoc(doc(db, 'friendRequests', requestId));
}

/** Accepting creates the mutual friendship doc; declining just removes the request. */
export async function respondToFriendRequest(request, accept) {
  if (accept) {
    // The rules read the request this accepts - friendRequests/{from}_{to},
    // addressed to the acceptor - so the only way into somebody's friends
    // list is to be let in by them. Written BEFORE the request is deleted
    // below, or the rules would find nothing to accept.
    await setDoc(doc(db, 'friendships', pairId(request.fromUid, request.toUid)), {
      uids: [request.fromUid, request.toUid].sort(),
      createdAt: serverTimestamp(),
    });
    // Denormalized friendUids on each user's own doc, so a friend's friend
    // list can be read without querying friendships docs you're not part of.
    await setDoc(doc(db, 'users', request.toUid), { friendUids: arrayUnion(request.fromUid) }, { merge: true });
    try {
      await updateDoc(doc(db, 'users', request.fromUid), { friendUids: arrayUnion(request.toUid) });
    } catch {
      // Best-effort cross-user write — fromUid will self-heal next time they
      // load their friend list (see syncFriendUids).
    }
  }
  // Delete the request — plus any legacy duplicates between the same two
  // users (from before request ids were deterministic).
  try {
    const dupSnap = await getDocs(query(
      collection(db, 'friendRequests'),
      where('fromUid', '==', request.fromUid),
      where('toUid', '==', request.toUid),
    ));
    await Promise.all(dupSnap.docs.map(d => deleteDoc(d.ref)));
  } catch {
    // deleting the mirrored request is tidy-up; the line below removes the one
    // that actually matters and reports its own failure
  }
  await deleteDoc(doc(db, 'friendRequests', request.id)).catch(() => {});
}

export async function removeFriend(myUid, friendUid) {
  await deleteDoc(doc(db, 'friendships', pairId(myUid, friendUid)));
  await setDoc(doc(db, 'users', myUid), { friendUids: arrayRemove(friendUid) }, { merge: true });
  try {
    await updateDoc(doc(db, 'users', friendUid), { friendUids: arrayRemove(myUid) });
  } catch {
    // Best-effort cross-user write — friendUid will self-heal next time they
    // load their friend list (see syncFriendUids).
  }
}

/**
 * Self-write helper: keeps `users/{uid}.friendUids` in sync with the live
 * friendships list. Called whenever the live friend list updates, so it
 * also backfills the field for friendships created before this existed.
 */
export async function syncFriendUids(uid, friendUids) {
  if (!uid) return;
  try { await setDoc(doc(db, 'users', uid), { friendUids }, { merge: true }); } catch {
    // friendUids is a denormalised copy for querying — the friendship documents
    // are the truth and are already written
  }
}

/**
 * Rebuild your own `friendUids` from the friendship documents, once, at app
 * start.
 *
 * ── WHY THIS RUNS AT THE ROOT AND NOT ONLY ON THE FRIENDS PAGE ─────────────
 *
 * Starting a DM requires the RECIPIENT's `friendUids` to name the sender —
 * the rules read the recipient's list because it is the one the sender cannot
 * write (see dmThreads in firestore.rules). That list was kept in step in two
 * places: at accept time, where the cross-user half is best-effort, and by
 * syncFriendUids, which only ran when a player opened the Friends page. So a
 * friend who accepted from a request toast and never opened Friends, or whose
 * accept-time write was refused, had a list that did not name you, and every
 * message you tried to send them was refused — with nothing on your screen
 * but the text jumping back into the box, and nothing in the error log.
 *
 * Now every signed-in launch heals the launcher's own list. It costs one
 * array-contains query (no index) and, when the list already matches, no
 * write at all.
 */
export async function healFriendUids(uid) {
  if (!uid) return;
  try {
    const snap = await getDocs(query(collection(db, 'friendships'), where('uids', 'array-contains', uid)));
    const uids = snap.docs.map(d => d.data()?.uids?.find(u => u !== uid)).filter(Boolean);
    const mine = await getDoc(doc(db, 'users', uid));
    const have = mine.exists() ? (mine.data().friendUids || []) : [];
    const same = have.length === uids.length && uids.every(u => have.includes(u));
    if (!same) await syncFriendUids(uid, uids);
  } catch {
    // Best-effort. The Friends page runs the same sync on its own listener.
  }
}

/** Keeps only the first request per other-party uid — hides any legacy
 *  duplicate docs that predate deterministic request ids. */
function uniqueByUid(reqs, keyField) {
  const seen = new Set();
  return reqs.filter(r => {
    if (seen.has(r[keyField])) return false;
    seen.add(r[keyField]);
    return true;
  });
}

export function listenIncomingRequests(uid, callback) {
  if (!uid) return () => {};
  const q = query(collection(db, 'friendRequests'), where('toUid', '==', uid), where('status', '==', 'pending'));
  return onSnapshot(q, snap => callback(uniqueByUid(snap.docs.map(d => ({ id: d.id, ...d.data() })), 'fromUid')), () => callback([]));
}

export function listenOutgoingRequests(uid, callback) {
  if (!uid) return () => {};
  const q = query(collection(db, 'friendRequests'), where('fromUid', '==', uid), where('status', '==', 'pending'));
  return onSnapshot(q, snap => callback(uniqueByUid(snap.docs.map(d => ({ id: d.id, ...d.data() })), 'toUid')), () => callback([]));
}

/** Streams the list of friend uids (the "other" uid in each friendship doc). */
export function listenFriendUids(uid, callback) {
  if (!uid) return () => {};
  const q = query(collection(db, 'friendships'), where('uids', 'array-contains', uid));
  return onSnapshot(q, snap => callback(
    snap.docs.map(d => d.data().uids.find(u => u !== uid)).filter(Boolean)
  ), () => callback([]));
}

/**
 * One-shot fetch of a user's friend uids, via the denormalized `friendUids`
 * field on their `users/{uid}` doc (readable by any signed-in user) — lets
 * us show a friend's friend list without querying friendships docs we're
 * not a participant in.
 */
export async function fetchFriendUids(uid) {
  if (!uid) return [];
  const snap = await getDoc(doc(db, 'users', uid));
  return snap.exists() ? (snap.data().friendUids || []) : [];
}

/** Batch-fetches `users/{uid}` profiles (chunks of 10 to respect the `in` query limit). */
export async function fetchUserProfiles(uids) {
  const unique = [...new Set(uids)].filter(Boolean);
  if (unique.length === 0) return [];
  const results = await Promise.all(chunk(unique, 10).map(async ids => {
    const snap = await getDocs(query(collection(db, 'users'), where(documentId(), 'in', ids)));
    return snap.docs.map(d => ({ uid: d.id, ...d.data() }));
  }));
  return results.flat();
}

/**
 * Streams `users/{uid}` profiles (chunks of 10) so changes — like a friend's
 * `lastSeen` heartbeat or `activeGame` clearing when they leave a lobby —
 * are reflected immediately instead of waiting on a polling interval.
 */
export function listenUserProfiles(uids, callback) {
  const unique = [...new Set(uids)].filter(Boolean);
  if (unique.length === 0) { callback([]); return () => {}; }

  const profiles = new Map();
  const unsubs = chunk(unique, 10).map(ids => {
    const q = query(collection(db, 'users'), where(documentId(), 'in', ids));
    return onSnapshot(q, snap => {
      for (const d of snap.docs) profiles.set(d.id, { uid: d.id, ...d.data() });
      callback([...profiles.values()]);
    }, () => {});
  });

  return () => unsubs.forEach(u => u());
}

/**
 * Say what this player is doing, for a friend's "Playing …" card.
 *
 * ── THE ARGUMENT ORDER IS EASY TO GET WRONG AND FAILS SILENTLY ──────────────
 *
 * Turtle Warfare called `setActiveGame('turtleWarfare')` for its whole life:
 * the game key passed as the UID, no info object at all. The `if (!uid)` guard
 * and the catch below are both deliberate — a rejoin card is a convenience and
 * is not worth failing a game screen over — so the mistake produced no error,
 * no warning, and no card, and nobody noticed for months. Fixed in the same
 * change that added the admin play counter, which is what surfaced it: a game
 * that never calls this correctly is a game the counter reports as never
 * played.
 */
export async function setActiveGame(uid, info) {
  if (!uid) return;
  /**
   * THE ADMIN "MOST PLAYED" COUNT RIDES ALONG HERE, DELIBERATELY.
   *
   * This is the one function every game screen already calls on mount, with
   * exactly the two facts the count needs — which game, and whether the player
   * is playing it or standing in a lobby beside it. A separate call from each
   * screen would be twenty-five more call sites to add and, far worse, a
   * twenty-sixth screen one day that calls one and not the other. A missing
   * play count is invisible even in principle: the panel would simply report
   * that nobody plays Craps. See gamePlayLog.js.
   *
   * Fired without awaiting, so a stats write can never delay a game screen's
   * mount; noteGamePlay swallows its own failures.
   *
   * IMPORTED DYNAMICALLY, and that is not a style choice. friends.js is on the
   * entry path — the home screen needs it — so a static import would pull the
   * counter and its tables into the first-load chunk, which stands at 243.6kB
   * against a 244kB budget. It measured at 0.9kB, which is more than twice the
   * headroom left. None of this code can run before a game screen mounts, so it
   * has no business being downloaded before the home screen paints. The repo
   * has grown its first load this way twice before: a course catalogue named as
   * a default argument nobody used, and the loot-box opener reached through the
   * home screen's daily challenges.
   */
  import('../stats/gamePlayLog').then(m => m.noteGamePlay(uid, info)).catch(() => {});
  try { await setDoc(doc(db, 'users', uid), { activeGame: info }, { merge: true }); } catch {
    // the rejoin card is a convenience; the room itself is unaffected
  }
}

export async function clearActiveGame(uid) {
  if (!uid) return;
  // Leaving the screen ends the visit, so the next time this game is opened it
  // counts again. Deferred for the same reason as the import above; by the time
  // any game screen unmounts, setActiveGame has already fetched the module.
  import('../stats/gamePlayLog').then(m => m.endGamePlay()).catch(() => {});
  try { await setDoc(doc(db, 'users', uid), { activeGame: null }, { merge: true }); } catch {
    // a stale rejoin card is cleared the next time Home reads the room
  }
}

export async function sendGameInvite({ fromUid, fromName, toUid, game, roomCode }) {
  await addDoc(collection(db, 'gameInvites'), {
    fromUid, fromName, toUid, game, roomCode,
    status: 'pending',
    createdAt: serverTimestamp(),
  });
}

export async function dismissGameInvite(inviteId) {
  await deleteDoc(doc(db, 'gameInvites', inviteId));
}

export function listenGameInvites(uid, callback) {
  if (!uid) return () => {};
  const q = query(collection(db, 'gameInvites'), where('toUid', '==', uid), where('status', '==', 'pending'));
  return onSnapshot(q, snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))), () => callback([]));
}
