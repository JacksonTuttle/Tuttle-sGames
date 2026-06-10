/**
 * admin.js — Admin-only game-availability controls.
 *
 *   appConfig/games — { golf: 'enabled'|'test'|'disabled', fivecrowns: ... }
 *
 * Statuses:
 *   enabled  — everyone can play
 *   test     — hidden from everyone except the admin, who can play it
 *   disabled — shown to everyone but unplayable (including the admin's own
 *              "off switch" for maintenance)
 */
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../firebase';

export const ADMIN_EMAIL = 'admin@gmail.com';

export const GAME_STATUSES = ['enabled', 'test', 'disabled'];
const DEFAULT_STATUS = {};

export function isAdmin(user) {
  return !!user && user.email === ADMIN_EMAIL;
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
