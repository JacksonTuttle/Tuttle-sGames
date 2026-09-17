/**
 * presenceAdmin.js — who is on the site right now, for the admin panel.
 *
 * ── WHY THIS IS NOT THE FRIENDS LIST ────────────────────────────────────────
 *
 * The friends page shows presence for the people YOU chose, which is the
 * right shape for a player and the wrong one for the owner: "is anybody on
 * right now, and what are they doing" has to cover every account, including
 * the cousin who never sent a friend code and the stranger who arrived from
 * the LinkedIn post. So this reads the users collection ordered by the
 * presence heartbeat and lets the screen decide who counts as online, with
 * the same two-minute window the friends list uses (isOnline in format.js).
 *
 * ── ONE ORDER-BY, NO COMPOSITE INDEX ────────────────────────────────────────
 *
 * `orderBy('lastSeen', 'desc')` alone rides Firestore's automatic single-field
 * index. A `where('lastSeen', '>', cutoff)` would too, but the cutoff would be
 * frozen at subscribe time and the list would go stale as the minutes passed;
 * ordering by recency and cutting client-side keeps one live subscription
 * honest for as long as the panel is open. Nothing here needs an index made
 * by hand - see CLAUDE.md on why that matters in this repo.
 *
 * ── WHAT IT READS, AND WHO MAY ──────────────────────────────────────────────
 *
 * users/{uid} is readable, list included, by any signed-in account (the rule
 * says why: the friends batch-fetch needs `in` queries). So this needs no
 * rule of its own; the panel is admin-only because SettingsPage mounts it
 * only for admins, and the data it shows - a name, a heartbeat, "playing
 * golf" - is what a friend already sees. Nothing here touches coins.
 */
import { collection, getDocs, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../../firebase';
import { ONLINE_WINDOW_MS, lastSeenMillis } from '../format';

/** Somebody seen inside this window but not online is "just left". */
export const RECENT_WINDOW_MS = 60 * 60 * 1000;

/** How many of the most recently seen accounts to watch. Online at once is
 *  a dozen on a busy night; sixty leaves room for the hour's stragglers. */
export const WATCH_LIMIT = 60;

/**
 * Subscribes to the most recently seen accounts, newest heartbeat first.
 * `cb(users)` on every change; `cb(null, error)` if the read is refused,
 * so the panel can say so rather than sit on a spinner.
 */
export function listenRecentlySeen(cb, max = WATCH_LIMIT) {
  const q = query(collection(db, 'users'), orderBy('lastSeen', 'desc'), limit(max));
  return onSnapshot(q, (snap) => {
    const users = [];
    snap.forEach((d) => {
      const data = d.data() || {};
      users.push({
        uid: d.id,
        displayName: data.displayName || '',
        lastSeen: data.lastSeen || null,
        activeGame: data.activeGame || null,
        guest: data.guest === true,
        equipped: data.equipped || null,
      });
    });
    cb(users);
  }, (err) => cb(null, err));
}

/** The most accounts the "All accounts" tab will read in one go. Well above
 *  the family; if it is ever hit the tab says so rather than pretending the
 *  list is complete. */
export const ACCOUNTS_LIMIT = 1000;

/**
 * Every account that has been created, read once when the admin asks.
 *
 * A one-off read rather than a subscription: the online tab already keeps a
 * live listener open, and a second one over the whole collection would cost
 * a read per account per change to any account, for a list whose answer
 * changes when somebody signs up. `truncated` says the limit was hit.
 */
export async function fetchAllAccounts(max = ACCOUNTS_LIMIT) {
  const snap = await getDocs(query(collection(db, 'users'), limit(max)));
  const accounts = [];
  snap.forEach((d) => {
    const data = d.data() || {};
    accounts.push({
      uid: d.id,
      displayName: data.displayName || '',
      lastSeen: data.lastSeen || null,
      activeGame: data.activeGame || null,
      guest: data.guest === true,
      coins: typeof data.coins === 'number' ? data.coins : null,
      equipped: data.equipped || null,
    });
  });
  return { accounts: sortAccounts(accounts), truncated: accounts.length >= max };
}

/**
 * Most recently seen first; accounts that have never sent a heartbeat (a
 * document created but never opened since presence existed) at the end, by
 * name, so they are listed rather than sorted into 1970 at the top.
 */
export function sortAccounts(accounts) {
  return [...(accounts || [])].sort((a, b) => {
    const am = lastSeenMillis(a.lastSeen), bm = lastSeenMillis(b.lastSeen);
    if (am !== bm) return bm - am;
    return (a.displayName || '').localeCompare(b.displayName || '');
  });
}

/**
 * Splits the watched accounts into who is online now and who was seen in the
 * last hour, each newest first. Pure, and takes the clock as an argument, so
 * the panel can re-cut the same snapshot as time passes: a heartbeat stops
 * arriving when somebody closes the app, and without a re-cut they would sit
 * on the online list until the next unrelated snapshot happened to arrive.
 */
export function splitByPresence(users, nowMs = Date.now()) {
  const online = [];
  const recent = [];
  for (const u of users || []) {
    const ms = lastSeenMillis(u.lastSeen);
    if (!ms) continue;
    const age = nowMs - ms;
    if (age < ONLINE_WINDOW_MS) online.push(u);
    else if (age < RECENT_WINDOW_MS) recent.push(u);
  }
  const byRecency = (a, b) => lastSeenMillis(b.lastSeen) - lastSeenMillis(a.lastSeen);
  return { online: online.sort(byRecency), recent: recent.sort(byRecency) };
}
