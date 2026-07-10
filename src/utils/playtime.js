/**
 * playtime.js — accumulates each user's total time spent on the site into
 * users/{uid}.totalPlaySeconds, shown on the friend profile modal and My Stats.
 */
import { doc, updateDoc, increment } from 'firebase/firestore';
import { db } from '../firebase';

/** Credits `seconds` more playtime to the given user (best-effort). */
export async function bumpPlaytime(uid, seconds) {
  if (!uid || !(seconds > 0)) return;
  try {
    await updateDoc(doc(db, 'users', uid), { totalPlaySeconds: increment(seconds) });
  } catch { /* doc may not exist yet on a brand-new account — next tick will succeed */ }
}
