/**
 * grandPrix.js — Grand Prix career stats on users/{uid}:
 *   gpRaces   — races finished (multiplayer + solo vs AI)
 *   gpWins    — 1st places
 *   gpPodiums — top-3 finishes (includes wins)
 *
 * Plain self-written counters (not in the rules' protected list — they carry
 * no coins), recorded once per race by each player's own client. A win also
 * extends the shared cross-game win streak; anything else (2nd place on down,
 * or a DNF) ends it — same convention Golf/Five Crowns use.
 */
import { doc, setDoc, increment } from 'firebase/firestore';
import { db } from '../firebase';
import { recordGameResult } from './winStreak';

export async function recordGrandPrixResult(uid, place) {
  if (!uid || !place) return;
  try {
    await setDoc(doc(db, 'users', uid), {
      gpRaces: increment(1),
      gpWins: increment(place === 1 ? 1 : 0),
      gpPodiums: increment(place <= 3 ? 1 : 0),
    }, { merge: true });
  } catch { /* best-effort — stats only */ }
  recordGameResult(uid, place === 1, null, 0);
}
