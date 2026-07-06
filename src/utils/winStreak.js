/**
 * winStreak.js — Tracks each user's win/loss record across both games'
 * multiplayer modes, stored on their existing `users/{uid}` Firestore doc
 * (alongside `photoURL` — see profilePhoto.js):
 *
 *   winStreak       — current consecutive-win streak (resets to 0 on a loss)
 *   longestWinStreak — the highest winStreak ever reached
 *   stats.{game}    — { wins, losses } per game key (e.g. 'golf', 'fivecrowns')
 */
import { doc, getDoc, setDoc, updateDoc, increment } from 'firebase/firestore';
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

/** Fetches the win-streak summary and per-game win/loss record for "My Stats". */
export async function fetchStats(uid) {
  if (!uid) return { winStreak: 0, longestWinStreak: 0, games: {} };
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    const data = snap.exists() ? snap.data() : {};
    return {
      winStreak: data.winStreak || 0,
      longestWinStreak: data.longestWinStreak || 0,
      games: data.stats || {},
      dailyGolf: {
        played:    data.golfPlayed         || 0,
        best:      data.golfBestScore      ?? null,
        bestToPar: data.golfBestScoreToPar ?? null,
        wins:      data.golfWins           || 0,
        runnerUps: data.golfRunnerUps      || 0,
        thirds:    data.golfThirds         || 0,
      },
    };
  } catch {
    return { winStreak: 0, longestWinStreak: 0, games: {} };
  }
}

/**
 * Records a game result: increments or resets `winStreak`, raises
 * `longestWinStreak` if the new streak is a new record, and (when `game` is
 * given) increments that game's win/loss count under `stats.{game}`.
 */
export async function recordGameResult(uid, won, game) {
  if (!uid) return;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    const data = snap.exists() ? snap.data() : {};
    const newStreak = won ? (data.winStreak || 0) + 1 : 0;
    const updates = {
      winStreak: newStreak,
      longestWinStreak: Math.max(data.longestWinStreak || 0, newStreak),
    };
    if (game) {
      // updateDoc correctly interprets "stats.golf.wins" as a nested path.
      // setDoc (even with merge:true) treats dotted keys as literal field names.
      updates[`stats.${game}.${won ? 'wins' : 'losses'}`] = increment(1);
    }
    if (snap.exists()) {
      await updateDoc(ref, updates);
    } else {
      await setDoc(ref, updates, { merge: true });
    }
  } catch {
    // Best-effort — a failed write just means the streak/stats don't update this time
  }
}
