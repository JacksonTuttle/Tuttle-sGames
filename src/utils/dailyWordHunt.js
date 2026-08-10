/**
 * dailyWordHunt.js — Firestore helpers for Word Hunt's daily board. Mirrors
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
import { collection, doc, setDoc, getDoc, getDocs, writeBatch, query, where, orderBy, limit, onSnapshot, updateDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { todayDateStr, PLACEMENT_COINS, commitPlacements } from './dailyGolf';
import { isGuest } from './guest';

export { todayDateStr };

/**
 * Pays out a finished round — either board — at 1 coin per 100 points.
 *
 * Same shape as settleGolfHoleCoins — a plain increment plus a
 * server-timestamped rate-limit field, because that timestamp is the only
 * part of the write a client cannot forge. The rule bounds the amount and
 * requires the field to advance, so the size of the payout is capped and its
 * frequency is too; the points themselves are self-reported, like every
 * other score in this app.
 *
 * Guests are refused here rather than at the call site as well: they hold no
 * balance by design, and `coins` is a protected field their session cannot
 * write anyway.
 */
export async function awardRoundCoins(uid, coins) {
  if (!uid || !(coins > 0) || isGuest()) return 0;
  try {
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(coins),
      // Field name predates the daily board paying too — it's storage, never
      // shown, and renaming it would mean a rules deploy for nothing.
      whFunLastAwardAt: serverTimestamp(),
    });
    return coins;
  } catch {
    return 0;   // best-effort: a missed payout must never cost the round
  }
}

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

    const ranked = [];
    for (const ds of days) {
      const snap = await getDocs(query(
        collection(db, 'dailyWordHuntScores'),
        where('date', '==', ds), orderBy('points', 'desc'), limit(100)));
      const rows = snap.docs.map(d => d.data());
      const me = rows.find(r => r.uid === uid);
      if (!me || typeof me.points !== 'number') continue;
      // Ties share the better rank (two top scores = two wins)
      ranked.push({
        period: ds,
        rank: 1 + rows.filter(r => typeof r.points === 'number' && r.points > me.points).length,
      });
    }
    if (!ranked.length) return null;

    return await commitPlacements({
      uid, periods: ranked,
      throughField: 'wordHuntPlacementsThrough',
      fields: { wins: 'wordHuntWins', seconds: 'wordHuntRunnerUps', thirds: 'wordHuntThirds' },
      payouts: PLACEMENT_COINS,
    });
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
