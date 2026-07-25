/**
 * admin.js — Admin-only game-availability controls + role-based access.
 *
 * Roles (stored in appConfig/roles.betaEmails):
 *   normal — default, sees 'enabled' games only
 *   beta   — email is in betaEmails list; also sees 'test-admin' games
 *   admin  — email in ADMIN_EMAILS; sees everything
 *
 * Game statuses (appConfig/games):
 *   enabled     — everyone can see & play
 *   test-all    — everyone can see & play, with a "Test Mode" note shown to all
 *   test-admin  — hidden from normal users; beta + admin can see it
 *   disabled    — hidden from everyone except admin
 */
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../firebase';

export const ADMIN_EMAILS = ['admin@gmail.com', 'jacksontuttlemail@gmail.com'];
export const FOUNDER_EMAIL = 'jacksontuttlemail@gmail.com';

export function isFounder(user) {
  return !!user && user.email === FOUNDER_EMAIL;
}

/** Stamp founder:true on the founder's own users doc so every screen that
 *  resolves profiles from users/{uid} can render the Founder badge. */
export async function syncFounderFlag(user) {
  if (!isFounder(user)) return;
  try { await setDoc(doc(db, 'users', user.uid), { founder: true }, { merge: true }); } catch {}
}

/** Admin: overwrite another user's display name. `adminRenamed` stops the
 *  friends-page auth-name auto-sync from reverting it. Requires the
 *  admin-update clause on users/{uid} in the Firestore rules. */
export async function adminSetUserName(uid, displayName) {
  await setDoc(doc(db, 'users', uid), { displayName, adminRenamed: true }, { merge: true });
}

export const GAME_STATUSES = ['enabled', 'test-all', 'test-admin', 'disabled'];

// Hidden from normal users (non-beta, non-admin)
export const HIDDEN_FOR_NON_ADMIN = ['test-admin', 'disabled'];
// Hidden even from beta users
export const HIDDEN_FOR_BETA = ['disabled'];

const DEFAULT_STATUS = { blackjack: 'test-admin', dailyGolf: 'test-admin', dailyRacer: 'test-admin', craps: 'test-admin', grandPrix: 'test-admin', roulette: 'test-admin', slots: 'test-admin', dailyWordHunt: 'test-admin' };

export function isAdmin(user) {
  return !!user && ADMIN_EMAILS.includes(user.email);
}

/** Returns true if the given email is in the beta list. Call with the list from useBetaEmails. */
export function isBetaEmail(email, betaEmails) {
  return Array.isArray(betaEmails) && betaEmails.includes(email);
}

/** Streams the per-game status doc, defaulting any missing game to 'enabled'. */
export function listenGameStatus(callback) {
  return onSnapshot(
    doc(db, 'appConfig', 'games'),
    snap => callback({ ...DEFAULT_STATUS, ...(snap.exists() ? snap.data() : {}) }),
    () => callback({ ...DEFAULT_STATUS })
  );
}

export async function setGameStatus(game, status) {
  await setDoc(doc(db, 'appConfig', 'games'), { [game]: status }, { merge: true });
}

/** Streams the beta-user email list from Firestore. */
export function listenBetaEmails(callback) {
  return onSnapshot(
    doc(db, 'appConfig', 'roles'),
    snap => callback(snap.exists() ? (snap.data().betaEmails || []) : []),
    () => callback([])
  );
}

/** Admin: overwrite the full beta email list. */
export async function setBetaEmails(emails) {
  await setDoc(doc(db, 'appConfig', 'roles'), { betaEmails: emails }, { merge: true });
}

/** Status for a single game, defaulting to 'enabled' if not set. */
export function statusFor(gameStatus, game) {
  return gameStatus?.[game] || 'enabled';
}
