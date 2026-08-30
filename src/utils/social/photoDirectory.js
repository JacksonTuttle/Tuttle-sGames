/**
 * photoDirectory.js — the only place a profile photo is allowed to come from.
 *
 * ── THE HOLE THIS CLOSES ────────────────────────────────────────────────────
 *
 * `users/{uid}.photoURL` is moderated now: firestore.rules refuses the field to
 * the client, and the setProfilePhoto function — which runs Cloud Vision and
 * writes with the Admin SDK — is the only thing that can set it.
 *
 * That was only ever half the job, and the commit that shipped it said so. The
 * browser COPIES the photo into six other collections as it goes: room player
 * entries, chat messages, DM threads, friend requests, golf tournament entries,
 * weekly and daily golf scores and racer times. Every one of those copies is
 * written by an ordinary client with ordinary rules, so a hand-crafted write
 * could put any image at all next to a name in a lobby or on a leaderboard —
 * without the moderated field ever being touched.
 *
 * There were two ways to close it. One was a rules check per collection, making
 * each write prove its copy matches the moderated original: six more places to
 * get right, a `get()` charged against every chat message, and a rule budget
 * that is already at its cap on users/{uid}. The other is this — STOP READING
 * THE COPIES. A photo is looked up by uid, from the one document a server
 * decides, and the denormalised copies simply stop being rendered.
 *
 * It is the smaller change because of one fact about this app: every avatar in
 * it goes through PlayerAvatar. Nothing anywhere renders an <img> at a photo
 * itself, so there is exactly one place that has to be told where photos come
 * from. `avatarSource.test.jsx` fails the build if that stops being true.
 *
 * ── WHY A CACHE AND NOT A LISTENER PER PLAYER ───────────────────────────────
 *
 * A daily leaderboard is twenty rows and the racer board is more. Twenty live
 * onSnapshot subscriptions, torn down and rebuilt on every scroll, to watch a
 * field that changes a few times a year, is not a trade worth making. So this
 * batches the uids that appear in one render pass into `in` queries of ten —
 * the same shape fetchUserProfiles already uses — and caches the answers.
 *
 * The cache does expire, and that is deliberate rather than tidy-mindedness:
 * taking a photo down has to actually take it down. Without a TTL a player who
 * already had the picture on screen would keep it for as long as their tab
 * stayed open, which is exactly the case where somebody is staring at the thing
 * that got reported.
 */
import { collection, documentId, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../firebase';

/**
 * uid → { url, name, at }. `url` is null for "no photo", which is a real answer.
 *
 * ── WHY THE NAME IS IN HERE TOO ─────────────────────────────────────────────
 *
 * The same argument as the photo, one collection later. Room chat wrote the
 * sender's DISPLAY NAME into every message and the rules validated none of it,
 * so a crafted write posted a message under somebody else's name — in a chat
 * children use. Names are looked up by uid now, from the one document that
 * cannot be written by another player, and the message carries only a uid.
 *
 * It costs nothing extra: this already reads the whole user document to get the
 * photo out of it, and was throwing the rest away.
 */
const cache = new Map();
/** uid → Set of callbacks, so only the avatars showing a uid re-render. */
const watchers = new Map();
/** uids waiting for the next flush. */
const wanted = new Set();
let flushTimer = null;

/**
 * Ten minutes. Long enough that scrolling a leaderboard costs nothing, short
 * enough that a photo an admin has cleared is gone from other people's screens
 * while they are still looking at it.
 */
export const TTL_MS = 10 * 60 * 1000;

const fresh = (entry) => entry && (Date.now() - entry.at) < TTL_MS;

/** The trusted photo for a uid, or null if there isn't one / isn't one yet. */
export function photoFor(uid) {
  if (!uid) return null;
  const entry = cache.get(uid);
  // A STALE ENTRY IS STILL SHOWN while its refresh is in flight. The
  // alternative is every avatar on screen blinking back to initials on the
  // ten-minute boundary, which looks like a bug to everyone who sees it.
  return entry ? entry.url : null;
}

/** The trusted display name for a uid, or null until it has been looked up. */
export function nameFor(uid) {
  if (!uid) return null;
  const entry = cache.get(uid);
  return entry ? entry.name : null;
}

function announce(uid) {
  const set = watchers.get(uid);
  if (!set) return;
  for (const cb of [...set]) cb();
}

/** Chunk into the ten ids an `in` query accepts. Same limit as friends.js. */
function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

async function flush() {
  flushTimer = null;
  const ids = [...wanted];
  wanted.clear();
  if (!ids.length) return;

  await Promise.all(chunk(ids, 10).map(async (batch) => {
    let docs = [];
    try {
      const snap = await getDocs(
        query(collection(db, 'users'), where(documentId(), 'in', batch)),
      );
      docs = snap.docs;
    } catch {
      /**
       * A LOOKUP THAT FAILED MUST NOT BE CACHED AS "no photo".
       *
       * Offline, a rules change, a quota — any of those would otherwise write
       * `null` into the cache with a fresh timestamp, and every avatar in the
       * app would sit on initials for ten minutes after the network came back.
       * Leaving the uid uncached means the next render asks again.
       */
      return;
    }
    /**
     * Wake the avatars only when the value they would RENDER has changed.
     *
     * photoFor() returns null both for "never looked up" and for "looked up,
     * has no photo", so resolving a player who has no picture changes nothing
     * on screen. Announcing it anyway re-renders every row of a leaderboard
     * full of people without photos, for no visible difference.
     */
    const settle = (uid, url, name) => {
      const before = cache.get(uid);
      const shownUrl = before ? before.url : null;
      const shownName = before ? before.name : null;
      cache.set(uid, { url, name, at: Date.now() });
      if (shownUrl !== url || shownName !== name) announce(uid);
    };

    const seen = new Set();
    for (const d of docs) {
      seen.add(d.id);
      const data = d.data() || {};
      settle(d.id, data.photoURL || null, data.displayName || null);
    }
    // A uid the query did not return is a user document that does not exist —
    // a deleted account, or a guest. That IS an answer ("no photo"), and
    // caching it is what stops the same missing uid being asked for on every
    // single render.
    for (const uid of batch) {
      if (!seen.has(uid)) settle(uid, null, null);
    }
  }));
}

function request(uid) {
  if (!uid || fresh(cache.get(uid)) || wanted.has(uid)) return;
  wanted.add(uid);
  // setTimeout rather than queueMicrotask on purpose: a list of twenty avatars
  // mounts across React's commit, and a microtask flushes between them —
  // turning one batched query into twenty single-id ones.
  if (!flushTimer) flushTimer = setTimeout(flush, 0);
}

/**
 * Watch one uid's photo. Returns an unsubscribe.
 *
 * Asking is a side effect of watching, which is what keeps this honest: a
 * component cannot render an avatar without the lookup happening, and cannot
 * render one from anywhere else.
 */
export function watchPhoto(uid, onChange) {
  if (!uid) return () => {};
  let set = watchers.get(uid);
  if (!set) { set = new Set(); watchers.set(uid, set); }
  set.add(onChange);
  request(uid);
  return () => {
    set.delete(onChange);
    if (!set.size) watchers.delete(uid);
  };
}

/**
 * Seed the cache with a value that already came from users/{uid}.photoURL.
 *
 * ── THE ONE RULE FOR CALLING THIS ───────────────────────────────────────────
 *
 * The value must have come from the moderated field itself. It is not a way to
 * put an arbitrary image on screen, and it is the only door in this module that
 * could be used as one.
 *
 * Two callers satisfy that. Edit Profile seeds the photo setProfilePhoto has
 * just ACCEPTED and written — without it, changing your picture leaves the old
 * one showing everywhere else until the TTL runs out, which reads as "it didn't
 * save". The admin photo panel seeds the pictures it has just read off the user
 * documents, so its rows do not re-query for values it is already holding.
 */
export function primePhoto(uid, url) {
  if (!uid) return;
  const before = cache.get(uid);
  // Keeps any name already looked up. Seeding a photo must not blank the name,
  // which would make every chat line from that person read "Player" until the
  // next refresh.
  cache.set(uid, { url: url || null, name: before ? before.name : null, at: Date.now() });
  announce(uid);
}

/** Test seam only — the cache is module state and would otherwise leak. */
export function _resetPhotoDirectory() {
  cache.clear();
  watchers.clear();
  wanted.clear();
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
}
