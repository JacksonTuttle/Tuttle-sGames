import { collection, doc, setDoc, getDoc, deleteDoc, getDocs, writeBatch, query, where, orderBy, limit, onSnapshot, updateDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { STARTING_COINS } from './coins';

/** Awards coins for a Par-or-better hole result on an officially-scored
 *  Daily or Weekly Golf round — same shape as settleCrapsRoll/
 *  settleRouletteRoll (src/utils/craps.js, src/utils/roulette.js): a
 *  plain increment() plus a server-timestamped rate-limit field. */
export async function settleGolfHoleCoins(uid, amount) {
  if (!uid || !amount) return;
  try {
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(amount),
      dgLastHoleAwardAt: serverTimestamp(),
    });
  } catch { /* best-effort */ }
}

// Daily placement payout: 1st/2nd/3rd on the day's leaderboard earns coins
// once that day is over (see settleDailyPlacements below).
export const PLACEMENT_COINS = { 1: 500, 2: 250, 3: 100 };

// ── SEEDED RNG ─────────────────────────────────────────────────────────────────

function seedFromStr(str) {
  let h = 0xdeadbeef;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 2654435761);
  return (h ^ (h >>> 16)) >>> 0;
}

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function todayDateStr() {
  // Midnight Central Time (America/Chicago handles CST/CDT automatically)
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
}

// Pick 6 unique holes seeded from the date string, optionally excluding specific hole names
export function getDailyHoles(dateStr, allHoles, excludeNames = []) {
  const rng  = mulberry32(seedFromStr(dateStr));
  const excl = new Set(excludeNames);
  const pool = [...allHoles].filter(h => !excl.has(h.name));
  // Fallback: if exclusion leaves fewer than a day's course, use the full pool
  const src  = pool.length >= 5 ? pool : [...allHoles];
  for (let i = src.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [src[i], src[j]] = [src[j], src[i]];
  }
  return src.slice(0, 6);
}

// ── WEEKLY COURSE ──────────────────────────────────────────────────────────────

/** Monday of the current week in Central Time (the weekly course's key —
 *  everyone worldwide is on the same course, rolling over Monday midnight CT).
 *  Computed from todayDateStr's date parts in UTC so DST can't shift it. */
export function thisWeekStr() {
  const [y, m, d] = todayDateStr().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7)); // back to Monday
  return dt.toISOString().slice(0, 10);
}

/** The week's 18-hole course. Seeded with a distinct prefix so a week's
 *  course never correlates with any day's 5-hole course. */
export function getWeeklyHoles(weekStr, allHoles) {
  const rng = mulberry32(seedFromStr(`week:${weekStr}`));
  const src = [...allHoles];
  for (let i = src.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [src[i], src[j]] = [src[j], src[i]];
  }
  return src.slice(0, 18);
}

export async function fetchWeeklyBest(uid) {
  try {
    const snap = await getDoc(doc(db, 'weeklyGolfScores', `${thisWeekStr()}_${uid}`));
    return snap.exists() ? snap.data() : null;
  } catch { return null; }
}

/** Unlimited attempts — only the best (lowest) round is kept, and the rules
 *  enforce that an update must actually improve on the stored total. */
export async function submitWeeklyGolfScore({ uid, name, photoURL, totalStrokes, holeStrokes, totalPar }) {
  const weekStr = thisWeekStr();
  await setDoc(doc(db, 'weeklyGolfScores', `${weekStr}_${uid}`), {
    week: weekStr, uid, name,
    photoURL: photoURL || null,
    totalStrokes,
    holeStrokes,
    totalPar,
    scoreToPar: totalStrokes - totalPar,
    completedAt: Date.now(),
  });
}

export function listenWeeklyLeaderboard(weekStr, callback) {
  const q = query(
    collection(db, 'weeklyGolfScores'),
    where('week', '==', weekStr),
    orderBy('totalStrokes', 'asc'),
    limit(100)
  );
  return onSnapshot(q, snap => callback(snap.docs.map(d => d.data())), () => callback([]));
}

// Weekly placement payout — bigger than the daily's 500/250/100 since a week
// of unlimited attempts is a much longer competition to win.
export const WEEKLY_PLACEMENT_COINS = { 1: 1500, 2: 1000, 3: 500 };

// Admin course override for the CURRENT week — same pattern as the daily's
// dailyGolfCourses doc, keyed by the week string so it naturally expires
// when the week rolls over on Monday.
export async function fetchWeeklyCourseOverride(weekStr) {
  try {
    const snap = await getDoc(doc(db, 'weeklyGolfCourses', weekStr));
    return snap.exists() ? snap.data() : null;
  } catch { return null; }
}

export async function setWeeklyCourseOverride(weekStr, holeNames, version) {
  await setDoc(doc(db, 'weeklyGolfCourses', weekStr), {
    week: weekStr, holeNames, version, updatedAt: Date.now(),
  });
}

export async function resetAllWeeklyGolfScores() {
  try {
    const weekStr = thisWeekStr();
    const snap    = await getDocs(query(collection(db, 'weeklyGolfScores'), where('week', '==', weekStr)));
    const batch   = writeBatch(db);
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    return true;
  } catch { return false; }
}

// Weekly placements settle exactly like the daily ones (see
// settleDailyPlacements below) — each user settles their own finished weeks
// on load: rank on each past week's board, bump weeklyGolf* counters, and
// credit WEEKLY_PLACEMENT_COINS in the same write.
export async function settleWeeklyPlacements(uid) {
  try {
    if (!uid) return null;
    const userRef = doc(db, 'users', uid);
    const uSnap = await getDoc(userRef);
    const data = uSnap.exists() ? uSnap.data() : {};
    const settledThrough = data.weeklyGolfPlacementsThrough ?? '';
    const currentWeek = thisWeekStr();

    const mine = await getDocs(query(collection(db, 'weeklyGolfScores'), where('uid', '==', uid)));
    const weeks = mine.docs.map(d => d.data().week)
      .filter(ws => ws && ws < currentWeek && ws > settledThrough)
      .sort()
      .slice(-8);   // bound the catch-up work
    if (!weeks.length) return null;

    let wins   = data.weeklyGolfWins      ?? 0;
    let second = data.weeklyGolfRunnerUps ?? 0;
    let third  = data.weeklyGolfThirds    ?? 0;
    let coins  = typeof data.coins === 'number' ? data.coins : STARTING_COINS;
    const earned = { wins: 0, seconds: 0, thirds: 0, coins: 0 };
    for (const ws of weeks) {
      const snap = await getDocs(query(
        collection(db, 'weeklyGolfScores'),
        where('week', '==', ws), orderBy('totalStrokes', 'asc'), limit(100)));
      const rows = snap.docs.map(d => d.data());
      const me = rows.find(r => r.uid === uid);
      if (!me) continue;
      const rank = 1 + rows.filter(r => r.totalStrokes < me.totalStrokes).length;
      if (rank === 1)      { wins++;   coins += WEEKLY_PLACEMENT_COINS[1]; earned.wins++;    earned.coins += WEEKLY_PLACEMENT_COINS[1]; }
      else if (rank === 2) { second++; coins += WEEKLY_PLACEMENT_COINS[2]; earned.seconds++; earned.coins += WEEKLY_PLACEMENT_COINS[2]; }
      else if (rank === 3) { third++;  coins += WEEKLY_PLACEMENT_COINS[3]; earned.thirds++;  earned.coins += WEEKLY_PLACEMENT_COINS[3]; }
    }
    await setDoc(userRef, {
      weeklyGolfWins: wins, weeklyGolfRunnerUps: second, weeklyGolfThirds: third, coins,
      weeklyGolfPlacementsThrough: weeks[weeks.length - 1],
    }, { merge: true });
    return earned.coins > 0 ? earned : null;
  } catch { return null; }
}

// ── FIRESTORE ──────────────────────────────────────────────────────────────────

// Admin course override — stored in Firestore so EVERY player gets the same
// course when an admin swaps it (localStorage would only change this device).
export async function fetchCourseOverride(dateStr) {
  try {
    const snap = await getDoc(doc(db, 'dailyGolfCourses', dateStr));
    return snap.exists() ? snap.data() : null;
  } catch { return null; }
}

export async function setCourseOverride(dateStr, holeNames, version) {
  await setDoc(doc(db, 'dailyGolfCourses', dateStr), {
    date: dateStr, holeNames, version, updatedAt: Date.now(),
  });
}

export async function fetchTodayScore(uid) {
  try {
    const snap = await getDoc(doc(db, 'dailyGolfScores', `${todayDateStr()}_${uid}`));
    return snap.exists() ? snap.data() : null;
  } catch { return null; }
}

export async function submitDailyGolfScore({ uid, name, photoURL, totalStrokes, holeStrokes, totalPar }) {
  const dateStr = todayDateStr();
  await setDoc(doc(db, 'dailyGolfScores', `${dateStr}_${uid}`), {
    date: dateStr, uid, name,
    photoURL: photoURL || null,
    totalStrokes,
    holeStrokes,
    totalPar,
    scoreToPar: totalStrokes - totalPar,
    completedAt: Date.now(),
  });
}

export async function resetDailyGolfScore(uid) {
  try {
    await deleteDoc(doc(db, 'dailyGolfScores', `${todayDateStr()}_${uid}`));
    return true;
  } catch { return false; }
}

export async function resetAllDailyGolfScores() {
  try {
    const dateStr = todayDateStr();
    const snap    = await getDocs(query(collection(db, 'dailyGolfScores'), where('date', '==', dateStr)));
    const batch   = writeBatch(db);
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    return true;
  } catch { return false; }
}

// ── PLACEMENT STATS ────────────────────────────────────────────────────────────
// Final standings only settle once a day is over. Each user settles their OWN
// past days on load (rules only allow self-writes on users/{uid}): find every
// day they played that hasn't been counted yet, compute their final rank on
// that day's board, bump golfWins / golfRunnerUps / golfThirds, and credit
// the matching PLACEMENT_COINS payout in the same write.
// Returns a summary of what was just credited (so the UI can tell the player)
// or null when there was nothing to settle.
export async function settleDailyPlacements(uid) {
  try {
    if (!uid) return null;
    const userRef = doc(db, 'users', uid);
    const uSnap = await getDoc(userRef);
    const data = uSnap.exists() ? uSnap.data() : {};
    const settledThrough = data.golfPlacementsThrough ?? '';
    const today = todayDateStr();

    const mine = await getDocs(query(collection(db, 'dailyGolfScores'), where('uid', '==', uid)));
    const days = mine.docs.map(d => d.data().date)
      .filter(ds => ds && ds < today && ds > settledThrough)
      .sort()
      .slice(-14);   // bound the catch-up work
    if (!days.length) return null;

    let wins   = data.golfWins       ?? 0;
    let second = data.golfRunnerUps  ?? 0;
    let third  = data.golfThirds     ?? 0;
    let coins  = typeof data.coins === 'number' ? data.coins : STARTING_COINS;
    const earned = { wins: 0, seconds: 0, thirds: 0, coins: 0 };
    for (const ds of days) {
      const snap = await getDocs(query(
        collection(db, 'dailyGolfScores'),
        where('date', '==', ds), orderBy('totalStrokes', 'asc'), limit(100)));
      const rows = snap.docs.map(d => d.data());
      const me = rows.find(r => r.uid === uid);
      if (!me) continue;
      // Ties share the better rank (two lowest scores = two wins)
      const rank = 1 + rows.filter(r => r.totalStrokes < me.totalStrokes).length;
      if (rank === 1) { wins++; coins += PLACEMENT_COINS[1]; earned.wins++; earned.coins += PLACEMENT_COINS[1]; }
      else if (rank === 2) { second++; coins += PLACEMENT_COINS[2]; earned.seconds++; earned.coins += PLACEMENT_COINS[2]; }
      else if (rank === 3) { third++; coins += PLACEMENT_COINS[3]; earned.thirds++; earned.coins += PLACEMENT_COINS[3]; }
    }
    await setDoc(userRef, {
      golfWins: wins, golfRunnerUps: second, golfThirds: third, coins,
      golfPlacementsThrough: days[days.length - 1],
    }, { merge: true });
    return earned.coins > 0 ? earned : null;
  } catch { return null; }
}

export async function updateGolfStats(uid, { totalStrokes, scoreToPar, dateStr: ds }) {
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    const data = snap.exists() ? snap.data() : {};
    const currentBest = data.golfBestScore ?? null;
    const isNewBest = currentBest === null || totalStrokes < currentBest;
    const updates = { golfPlayed: (data.golfPlayed ?? 0) + 1 };
    if (isNewBest) {
      updates.golfBestScore = totalStrokes;
      updates.golfBestScoreToPar = scoreToPar;
      updates.golfBestDate = ds;
    }
    await setDoc(userRef, updates, { merge: true });
  } catch {}
}

export async function setDailyGolfComment(uid, dateStr, comment) {
  await setDoc(
    doc(db, 'dailyGolfScores', `${dateStr}_${uid}`),
    { comment },
    { merge: true },
  );
}

export function listenDailyLeaderboard(dateStr, callback) {
  const q = query(
    collection(db, 'dailyGolfScores'),
    where('date', '==', dateStr),
    orderBy('totalStrokes', 'asc'),
    limit(100)
  );
  return onSnapshot(q, snap => callback(snap.docs.map(d => d.data())), () => callback([]));
}
