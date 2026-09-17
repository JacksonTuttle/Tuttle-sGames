import { gameLabel } from './gameInfo';
/**
 * format.js — Shared string formatting helpers.
 */

/**
 * A whole number with thousands separators — coins, prizes, hit points, space.
 *
 * ── EIGHT COPIES OF THIS EXISTED AND THEY DID NOT AGREE ─────────────────────
 *
 * Every screen that shows a coin balance had defined its own two-line `n()` at
 * the top of the file. Six were `Math.round(x).toLocaleString()`, one was
 * `Math.round(x || 0)...`, and one did not round at all. That is not a tidiness
 * problem, it is a bug with eight places to hide in: `Math.round(undefined)` is
 * NaN, and `NaN.toLocaleString()` is the string "NaN", so any of those screens
 * would happily print
 *
 *     Upgrade · NaN 🪙
 *
 * the moment a value it was handed had not loaded yet. The null-safe variant
 * existed precisely because somebody hit that once, in one file, and fixed it
 * there.
 *
 * So: one copy, and it is the safe one. Call sites import it as `n` — the name
 * they already used — but the export has a real name, because `n` is not
 * something anybody should be reading in an import list.
 *
 * NOT A CURRENCY FORMATTER. It deliberately does not know about coins or add a
 * symbol; the screens put the 🪙 where it belongs and some of these numbers are
 * not coins at all.
 */
export const num = (x) => Math.round(Number(x) || 0).toLocaleString();

/**
 * Shortens a full name to "First L." format for compact UI display.
 * Single-word names are returned as-is.
 *
 * @example shortName("Jackson Tuttle") // "Jackson T."
 * @example shortName("Alice")          // "Alice"
 *
 * @param {string} fullName
 * @returns {string}
 */
export function shortName(fullName) {
  const parts = (fullName || '').trim().split(/\s+/);
  if (parts.length <= 1) return parts[0] || '?';
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

/**
 * Splits a full name into first and last name parts for display.
 *
 * @example splitName("Jackson Tuttle") // { first: "Jackson", last: "Tuttle" }
 * @example splitName("Alice")          // { first: "Alice", last: "" }
 */
export function splitName(fullName) {
  const parts = (fullName || '').trim().split(/\s+/);
  if (parts.length <= 1) return { first: parts[0] || '', last: '' };
  return { first: parts[0], last: parts.slice(1).join(' ') };
}

/** How recent a heartbeat has to be to count as "Online". Exported so the
 *  admin's who-is-on panel draws the same line as the friends list. */
export const ONLINE_WINDOW_MS = 2 * 60 * 1000;

function toDate(timestamp) {
  if (!timestamp) return null;
  return typeof timestamp.toDate === 'function' ? timestamp.toDate() : new Date(timestamp);
}

/** True when a Firestore `lastSeen` timestamp falls within the "online" window. */
export function isOnline(timestamp) {
  const date = toDate(timestamp);
  if (!date) return false;
  return Date.now() - date.getTime() < ONLINE_WINDOW_MS;
}

/** Converts a Firestore `lastSeen` timestamp to epoch ms, or 0 if absent. */
export function lastSeenMillis(timestamp) {
  const date = toDate(timestamp);
  return date ? date.getTime() : 0;
}

/**
 * Formats a Firestore `lastSeen` timestamp as a friend-list status string.
 *
 * @example formatLastSeen(recentTimestamp) // "Online"
 * @example formatLastSeen(olderTimestamp)  // "2h ago"
 */
export function formatLastSeen(timestamp) {
  const date = toDate(timestamp);
  if (!date) return 'Offline';
  if (isOnline(timestamp)) return 'Online';

  const diffMin = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return 'A while ago';
}



/**
 * Shows what a friend is currently doing, falling back to last-seen time:
 * "Playing Five Crowns", "Playing Golf (vs AI)", "In Golf lobby",
 * "Watching Blackjack", or plain "Online" when they're just browsing.
 */
export function formatUserStatus(lastSeen, activeGame) {
  if (!isOnline(lastSeen)) return formatLastSeen(lastSeen);
  // The shop isn't a game, so it carries no game key and reports itself.
  // Checked before the game branch, which would otherwise fall straight
  // through to "last seen" for anything without one.
  if (activeGame?.status === 'shopping') return 'Shopping';
  if (activeGame?.game) {
    const label = gameLabel(activeGame.game);
    const ai = activeGame.vsAI ? ' (vs AI)' : '';
    if (activeGame.status === 'playing')  return `Playing ${label}${ai}`;
    if (activeGame.status === 'watching') return `Watching ${label}`;
    return `In ${label} lobby`;
  }
  return formatLastSeen(lastSeen);
}

/**
 * Formats a DM message's `createdAt` timestamp for display under a chat
 * bubble — just the time for a message sent today, otherwise a short
 * weekday + time.
 *
 * @example formatMessageTime(todayTimestamp)     // "3:45 PM"
 * @example formatMessageTime(yesterdayTimestamp) // "Mon, 3:45 PM"
 */
export function formatMessageTime(timestamp) {
  const date = toDate(timestamp);
  if (!date) return '';
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return time;
  return `${date.toLocaleDateString([], { weekday: 'short' })}, ${time}`;
}

/** Just the clock time of a message - "3:45 PM". The day is on the divider. */
export function formatClockTime(timestamp) {
  const date = toDate(timestamp);
  if (!date) return '';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** True when two stamps fall on the same local calendar day. */
export function sameLocalDay(a, b) {
  const da = toDate(a), dbb = toDate(b);
  return !!da && !!dbb && da.toDateString() === dbb.toDateString();
}

/**
 * The day a chat message was sent, for the divider above the first message
 * of each day: "Today", "Yesterday", then "Mon, Sep 14", and with the year
 * once it is not this one.
 *
 * "I also think we need to time stamp the messages with the date." A time
 * under every bubble said WHEN but not WHICH DAY, and the blackjack table is
 * one thread that never ends, so "3:45 PM" three screens up could be last
 * Tuesday's.
 */
export function formatDayLabel(timestamp, now = new Date()) {
  const date = toDate(timestamp);
  if (!date) return '';
  if (date.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  const opts = { weekday: 'short', month: 'short', day: 'numeric' };
  if (date.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return date.toLocaleDateString([], opts);
}

/**
 * Formats accumulated playtime seconds as a compact "Xd Yh", "Xh Ym", or
 * "Xm" string — whichever two largest units apply — for profile/stats display.
 *
 * @example formatPlaytime(65)      // "1m"
 * @example formatPlaytime(5400)    // "1h 30m"
 * @example formatPlaytime(266400)  // "3d 2h"
 */
export function formatPlaytime(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  if (s < 60) return '< 1m';
  const mins = Math.floor(s / 60);
  const hrs = Math.floor(mins / 60);
  const days = Math.floor(hrs / 24);
  if (days > 0) return `${days}d ${hrs % 24}h`;
  if (hrs > 0) return `${hrs}h ${mins % 60}m`;
  return `${mins}m`;
}
