/**
 * chatRead.js — where you had read up to in a chat, and what is new since.
 *
 * "If I send a message and someone responds it gives me a 1 on the bubble.
 * When I look at that chat it dismisses the notification. Then leave and
 * join back into blackjack, it will re pop up and say I have a notification.
 * I feel like we need like a 'last read'."
 *
 * THE OLD COUNT WAS A COUNT, AND IT STARTED FROM ZERO ON EVERY MOUNT. The room
 * chat kept "how many messages there were when I last looked" in a ref that
 * was seeded on the first render - when the listener had not delivered
 * anything yet, so it was seeded at zero. The first snapshot then arrived
 * with the whole history, and every line in it that was not yours was "new".
 * Rejoin the blackjack table and the one reply you had already read was
 * unread again, and would be on every visit for as long as it stayed inside
 * the last fifty messages. A count cannot survive a mount; a STAMP can.
 *
 * So the marker is the `createdAt` of the newest message you have had on
 * screen, kept in localStorage per account and per room. A message is unread
 * when it is somebody else's and newer than the marker. Nothing you have
 * read comes back, and something said while you were away DOES show, which
 * the count never managed either.
 *
 * The marker is per device on purpose: a room chat is a thing you are in on
 * one phone, and putting a stamp per room on users/{uid} would spend rule
 * budget that document does not have. DMs keep theirs on the thread (dms.js)
 * because a DM follows you between devices.
 */

const STORAGE_KEY = 'roomChatLastRead';
/** Rooms are short-lived, so the map is pruned to the most recent entries. */
const KEEP = 40;

/** A Firestore Timestamp, a Date or a number, as epoch milliseconds; null otherwise. */
export function stampMs(ts) {
  if (!ts) return null;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'number') return ts;
  return null;
}

/** The newest stamp in a list of messages, or null when none carries one. */
export function newestStampMs(messages) {
  let best = null;
  for (const m of messages) {
    const ms = stampMs(m.createdAt);
    if (ms !== null && (best === null || ms > best)) best = ms;
  }
  return best;
}

/**
 * Messages that are somebody else's and newer than the marker. A message
 * with no stamp yet is your own write waiting for the server, never unread.
 */
export function countUnread(messages, myUid, lastReadMs) {
  return messages.filter(m => {
    if (m.uid === myUid) return false;
    const ms = stampMs(m.createdAt);
    return ms !== null && (lastReadMs === null || ms > lastReadMs);
  }).length;
}

function readMap() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    return map && typeof map === 'object' ? map : {};
  } catch {
    // private mode and disabled storage both throw; the marker then lives
    // for the session only and the badge is right until the next reload
    return {};
  }
}

/** The stored marker for a room, or undefined when this device has never seen it. */
export function loadRoomRead(key) {
  const v = readMap()[key];
  return typeof v === 'number' ? v : undefined;
}

export function saveRoomRead(key, ms) {
  if (typeof ms !== 'number') return;
  try {
    const map = readMap();
    delete map[key];                         // re-insert so it is the newest entry
    map[key] = ms;
    const keys = Object.keys(map);
    for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) delete map[k];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // see readMap
  }
}

/** One key per account and room, so two accounts on one phone do not share a marker. */
export function roomReadKey(uid, roomCollection, roomId) {
  return `${uid || 'anon'}:${roomCollection}/${roomId}`;
}
