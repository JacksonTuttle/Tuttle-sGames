import { collection, doc, setDoc, getDoc, deleteDoc, getDocs, writeBatch, query, where, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';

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
  // Fallback: if exclusion leaves fewer than 3, use the full pool
  const src  = pool.length >= 3 ? pool : [...allHoles];
  for (let i = src.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [src[i], src[j]] = [src[j], src[i]];
  }
  return src.slice(0, 6);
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
