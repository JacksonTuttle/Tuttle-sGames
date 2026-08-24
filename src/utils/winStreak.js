/**
 * winStreak.js — Tracks each user's win/loss record across both games'
 * multiplayer modes, stored on their existing `users/{uid}` Firestore doc
 * (alongside `photoURL` — see profilePhoto.js):
 *
 *   winStreak       — current consecutive-win streak (resets to 0 on a loss)
 *   longestWinStreak — the highest winStreak ever reached
 *   stats.{game}    — { wins, losses } per game key (e.g. 'golf', 'fivecrowns')
 */
import {
  doc, getDoc, setDoc, updateDoc, increment, serverTimestamp,
  collection, query, where, getCountFromServer,
} from 'firebase/firestore';
import { db } from '../firebase';
import { STARTING_COINS } from './economy/coins';
import { isGuest } from './social/guest';
import { reportCardGame } from './daily/challengeHooks';

// Card-game win payouts: AI opponents are worth less than beating a human.
//
// Both bounded by the same 60-second server-timestamp cooldown in the rules,
// which is what stops these being scaled freely — the ceiling on someone
// calling the write in a loop is the payout per minute, so beating a human
// pays 400 rather than the several thousand a real multiplayer game (ten
// minutes, four people) is arguably worth. The exact numbers are pinned in
// isValidStreakUpdate and can't be changed here alone.
export const AI_WIN_COINS = 60;
export const HUMAN_WIN_COINS = 400;

export async function fetchWinStreak(uid) {
  if (!uid) return 0;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? snap.data().winStreak || 0 : 0;
  } catch {
    return 0;
  }
}

/**
 * How many days a player has an entry in a daily game's leaderboard.
 *
 * Daily Golf keeps its own `golfPlayed` counter, but Racer and Word Hunt
 * don't: their user-doc fields are written only by commitPlacements(), which
 * increments on a top-three finish and nothing else. A 4th-place day — or a
 * DNF — leaves no trace there, so rounds played can't be recovered from the
 * user doc and has to be counted from the leaderboard collection itself.
 *
 * Uses an aggregation query, which bills roughly one read regardless of how
 * many days are matched, rather than paging every entry back to the client.
 */
async function dailyEntryCount(collectionName, uid) {
  try {
    const snap = await getCountFromServer(
      query(collection(db, collectionName), where('uid', '==', uid)));
    return snap.data().count || 0;
  } catch {
    return 0;   // best-effort: a failed count just means those rounds don't show
  }
}

/** Fetches the win-streak summary and per-game win/loss record for "My Stats". */
export async function fetchStats(uid) {
  if (!uid) return { winStreak: 0, longestWinStreak: 0, totalPlaySeconds: 0, games: {} };
  try {
    // Counted alongside the user doc rather than after it, so folding daily
    // games into the overall record costs no extra round trip.
    const [snap, racerPlayed, wordHuntPlayed] = await Promise.all([
      getDoc(doc(db, 'users', uid)),
      dailyEntryCount('dailyRacerTimes', uid),
      dailyEntryCount('dailyWordHuntScores', uid),
    ]);
    const data = snap.exists() ? snap.data() : {};
    return {
      winStreak: data.winStreak || 0,
      longestWinStreak: data.longestWinStreak || 0,
      totalPlaySeconds: data.totalPlaySeconds || 0,
      games: data.stats || {},
      dailyGolf: {
        played:    data.golfPlayed         || 0,
        best:      data.golfBestScore      ?? null,
        bestToPar: data.golfBestScoreToPar ?? null,
        wins:      data.golfWins           || 0,
        runnerUps: data.golfRunnerUps      || 0,
        thirds:    data.golfThirds         || 0,
      },
      dailyRacer: {
        played:    racerPlayed,
        wins:      data.racerWins      || 0,
        runnerUps: data.racerRunnerUps || 0,
        thirds:    data.racerThirds    || 0,
      },
      dailyWordHunt: {
        played:    wordHuntPlayed,
        wins:      data.wordHuntWins      || 0,
        runnerUps: data.wordHuntRunnerUps || 0,
        thirds:    data.wordHuntThirds    || 0,
      },
      grandPrix: {
        races:   data.gpRaces   || 0,
        wins:    data.gpWins    || 0,
        podiums: data.gpPodiums || 0,
      },
    };
  } catch {
    return { winStreak: 0, longestWinStreak: 0, totalPlaySeconds: 0, games: {} };
  }
}

/**
 * Records a game result: increments or resets `winStreak`, raises
 * `longestWinStreak` if the new streak is a new record, (when `game` is
 * given) increments that game's win/loss count under `stats.{game}`, and on
 * a win with `coinAward` set, credits that many coins in the same write
 * (AI_WIN_COINS or HUMAN_WIN_COINS — see call sites). `lastWinAt` stamps a
 * server timestamp the security rules use to throttle repeat claims.
 */
export async function recordGameResult(uid, won, game, coinAward = 0) {
  if (!uid) return;
  // Challenge progress rides along here rather than at the five call sites,
  // so a new game wired to recordGameResult counts for challenges for free.
  // `game` is null for Grand Prix, which is a race and not a card win.
  reportCardGame(uid, !!game, won && !!game, coinAward === HUMAN_WIN_COINS);
  // A guest's results are theirs for the session only — nothing is written,
  // so there's no half-kept record to reconcile if they sign up later.
  if (isGuest()) return;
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
    if (won && coinAward > 0) {
      const currentCoins = typeof data.coins === 'number' ? data.coins : STARTING_COINS;
      updates.coins = currentCoins + coinAward;
      updates.lastWinAt = serverTimestamp();
    }
    if (snap.exists()) {
      await updateDoc(ref, updates);
    } else {
      await setDoc(ref, updates, { merge: true });
    }
  } catch {
    // Best-effort — a failed write just means the streak/stats/coins don't update this time
  }
}
