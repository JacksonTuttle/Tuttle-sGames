/**
 * winStreak.js — Tracks each user's current consecutive-win streak across
 * both games' multiplayer modes, stored as `winStreak` on their existing
 * `users/{uid}` Firestore doc (alongside `photoURL` — see profilePhoto.js).
 */
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../firebase';

export async function fetchWinStreak(uid) {
  if (!uid) return 0;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? snap.data().winStreak || 0 : 0;
  } catch {
    return 0;
  }
}

/** Increments the streak on a win, or resets it to 0 on a loss. */
export async function recordGameResult(uid, won) {
  if (!uid) return;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    const current = snap.exists() ? snap.data().winStreak || 0 : 0;
    await setDoc(ref, { winStreak: won ? current + 1 : 0 }, { merge: true });
  } catch {
    // Best-effort — a failed write just means the streak doesn't update this time
  }
}
