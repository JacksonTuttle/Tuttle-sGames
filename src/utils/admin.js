/**
 * admin.js — Admin-only game-availability controls.
 *
 *   appConfig/games — { golf: <status>, fivecrowns: <status> }
 *
 * Statuses:
 *   enabled     — everyone can see & play
 *   test-all    — everyone can see & play, with a "Test Mode" note shown to all
 *   test-admin  — hidden from everyone except the admin, who can play it
 *   disabled    — hidden from everyone except the admin (off for everyone else)
 */
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../firebase';

export const ADMIN_EMAILS = ['admin@gmail.com', 'jacksontuttlemail@gmail.com'];

export const GAME_STATUSES = ['enabled', 'test-all', 'test-admin', 'disabled'];

// Statuses where non-admins can't see the game at all.
export const HIDDEN_FOR_NON_ADMIN = ['test-admin', 'disabled'];

const DEFAULT_STATUS = { blackjack: 'test-admin', coffeeGolf: 'test-admin' };

export function isAdmin(user) {
  return !!user && ADMIN_EMAILS.includes(user.email);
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

/** Status for a single game, defaulting to 'enabled' if not set. */
export function statusFor(gameStatus, game) {
  return gameStatus?.[game] || 'enabled';
}
