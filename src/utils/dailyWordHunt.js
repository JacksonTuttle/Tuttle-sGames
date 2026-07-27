/**
 * dailyWordHunt.js — Firestore helpers for Daily Word Hunt. Mirrors
 * utils/dailyRacer.js: one official attempt per day, points leaderboard,
 * daily top-3 placement coins settled through a watermark field.
 *
 * Collections:
 *   dailyWordHuntScores/{date}_{uid} — { date, uid, name, photoURL,
 *     points, words, foundWords, completedAt }. The foundWords list is
 *     only ever DISPLAYED to viewers who have finished that day's hunt
 *     themselves (client-gated in WordHuntLeaderboard) — a determined
 *     player could read the raw collection early, accepted like the
 *     app's other client-trust trade-offs.
 */
import { collection, doc, setDoc, getDoc, getDocs, writeBatch, query, where, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { todayDateStr, PLACEMENT_COINS } from './dailyGolf';
import { STARTING_COINS } from './coins';

export { todayDateStr };

/** Today's official result for this player, or null if not played yet. */
export async function fetchTodayWordHuntScore(uid) {
  try {
    if (!uid) return null;
    const snap = await getDoc(doc(db, 'dailyWordHuntScores', `${todayDateStr()}_${uid}`));
    return snap.exists() ? snap.data() : null;
  } catch { return null; }
}

export async function submitDailyWordHuntScore({ uid, name, photoURL, points, words, foundWords = [] }) {
  const dateStr = todayDateStr();
  await setDoc(doc(db, 'dailyWordHuntScores', `${dateStr}_${uid}`), {
    date: dateStr, uid, name,
    photoURL: photoURL || null,
    points,
    words,
    foundWords,
    completedAt: Date.now(),
  });
}

/** Live leaderboard for a day, best points first. */
export function listenWordHuntLeaderboard(dateStr, callback) {
  const q = query(
    collection(db, 'dailyWordHuntScores'),
    where('date', '==', dateStr),
    orderBy('points', 'desc'),
    limit(100)
  );
  return onSnapshot(q, snap => callback(snap.docs.map(d => d.data()), null), err => callback([], err));
}

// Catch-up settlement for past days' top-3 placements — same watermark
// design as settleDailyRacerPlacements (see dailyRacer.js), with the
// rank comparison inverted for points (higher = better). Idempotent: the
// wordHuntPlacementsThrough watermark only ever advances, and the
// Firestore rule (isValidWordHuntPlacementCatchup) enforces the exact
// coin payout for the placement deltas.
export async function settleDailyWordHuntPlacements(uid) {
  try {
    if (!uid) return null;
    const userRef = doc(db, 'users', uid);
    const uSnap = await getDoc(userRef);
    const data = uSnap.exists() ? uSnap.data() : {};
    const settledThrough = data.wordHuntPlacementsThrough ?? '';
    const today = todayDateStr();

    const mine = await getDocs(query(collection(db, 'dailyWordHuntScores'), where('uid', '==', uid)));
    const days = mine.docs.map(d => d.data().date)
      .filter(ds => ds && ds < today && ds > settledThrough)
      .sort()
      .slice(-14);   // bound the catch-up work
    if (!days.length) return null;

    let wins   = data.wordHuntWins      ?? 0;
    let second = data.wordHuntRunnerUps ?? 0;
    let third  = data.wordHuntThirds    ?? 0;
    let coins  = typeof data.coins === 'number' ? data.coins : STARTING_COINS;
    const earned = { wins: 0, seconds: 0, thirds: 0, coins: 0 };
    for (const ds of days) {
      const snap = await getDocs(query(
        collection(db, 'dailyWordHuntScores'),
        where('date', '==', ds), orderBy('points', 'desc'), limit(100)));
      const rows = snap.docs.map(d => d.data());
      const me = rows.find(r => r.uid === uid);
      if (!me || typeof me.points !== 'number') continue;
      // Ties share the better rank (two top scores = two wins)
      const rank = 1 + rows.filter(r => typeof r.points === 'number' && r.points > me.points).length;
      if (rank === 1) { wins++; coins += PLACEMENT_COINS[1]; earned.wins++; earned.coins += PLACEMENT_COINS[1]; }
      else if (rank === 2) { second++; coins += PLACEMENT_COINS[2]; earned.seconds++; earned.coins += PLACEMENT_COINS[2]; }
      else if (rank === 3) { third++; coins += PLACEMENT_COINS[3]; earned.thirds++; earned.coins += PLACEMENT_COINS[3]; }
    }
    await setDoc(userRef, {
      wordHuntWins: wins, wordHuntRunnerUps: second, wordHuntThirds: third, coins,
      wordHuntPlacementsThrough: days[days.length - 1],
    }, { merge: true });
    return earned.coins > 0 ? earned : null;
  } catch { return null; }
}

// ── ADMIN TOOLS ──────────────────────────────────────────────────────────────

/** Admin: wipe every score submitted today so the day can be replayed. */
export async function resetAllDailyWordHuntScores() {
  try {
    const dateStr = todayDateStr();
    const snap    = await getDocs(query(collection(db, 'dailyWordHuntScores'), where('date', '==', dateStr)));
    const batch   = writeBatch(db);
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    return true;
  } catch { return false; }
}

/** The board-seed override for a day: '' means the default date-derived
 *  board; anything else salts the seed (see getDailyBoard's nonce arg). */
export async function fetchBoardNonce(dateStr) {
  try {
    const snap = await getDoc(doc(db, 'dailyWordHuntBoards', dateStr));
    return snap.exists() ? (snap.data().nonce || '') : '';
  } catch { return ''; }
}

/** Admin: stamp a fresh nonce so everyone gets a brand-new board today.
 *  Callers should also reset today's scores — old scores were earned on
 *  the old board and wouldn't be comparable. */
export async function setBoardNonce(dateStr, nonce) {
  await setDoc(doc(db, 'dailyWordHuntBoards', dateStr), { nonce, changedAt: Date.now() });
}

// ── DICTIONARY ───────────────────────────────────────────────────────────────

let dictPromise = null;

/** Lazily fetches the 152k-word dictionary (public/wordhunt-dict.txt,
 *  lowercase, 3-12 letters) into a Set — cached for the session. */
export function loadDictionary() {
  if (!dictPromise) {
    dictPromise = fetch('/wordhunt-dict.txt')
      .then(r => {
        if (!r.ok) throw new Error(`dictionary fetch failed: ${r.status}`);
        return r.text();
      })
      .then(text => new Set(text.split('\n').map(w => w.trim()).filter(Boolean)))
      .catch(err => {
        dictPromise = null; // allow a retry on the next call
        throw err;
      });
  }
  return dictPromise;
}
