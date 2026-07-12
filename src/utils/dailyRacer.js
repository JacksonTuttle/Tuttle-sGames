/**
 * dailyRacer.js — Firestore + daily-selection helpers for Daily Racer.
 * Mirrors utils/dailyGolf.js: one official run per day, times leaderboard,
 * admin track override synced to all players.
 *
 * Collections:
 *   dailyRacerTimes/{date}_{uid}   — { date, uid, name, photoURL, timeMs, ... }
 *   dailyRacerBests/{date}_{uid}   — best time today incl. practice attempts
 *   dailyRacerGhosts/{date}        — recorded trajectory of TODAY's fastest
 *                                     real lap (official or practice), for
 *                                     the ghost car shown during practice
 *   dailyRacerTracks/{date}        — { trackName, version } admin override
 */
import { collection, doc, setDoc, getDoc, getDocs, deleteDoc, writeBatch, query, where, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { todayDateStr, PLACEMENT_COINS } from './dailyGolf';
import { STARTING_COINS } from './coins';

export { todayDateStr };

// ── SEEDED DAILY TRACK ─────────────────────────────────────────────────────────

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

/** Picks today's track from the pool, seeded by the date string. */
export function getDailyTrack(dateStr, tracks, excludeNames = []) {
  const rng  = mulberry32(seedFromStr(`racer_${dateStr}`));
  const excl = new Set(excludeNames);
  const pool = tracks.filter(t => !excl.has(t.name));
  const src  = pool.length > 0 ? pool : tracks;
  return src[Math.floor(rng() * src.length)];
}

// ── FIRESTORE ──────────────────────────────────────────────────────────────────

export async function fetchTodayTime(uid) {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'dailyRacerTimes', `${todayDateStr()}_${uid}`));
    return snap.exists() ? snap.data() : null;
  } catch { return null; }
}

export async function submitDailyRacerTime({ uid, name, photoURL, timeMs, trackName, sectorMs }) {
  const dateStr = todayDateStr();
  await setDoc(doc(db, 'dailyRacerTimes', `${dateStr}_${uid}`), {
    date: dateStr, uid, name,
    photoURL: photoURL || null,
    timeMs,
    trackName,
    sectorMs: sectorMs || null,
    completedAt: Date.now(),
  });
}

// DNF rows still need a numeric timeMs so Firestore's orderBy('timeMs') query
// on the leaderboard actually includes them (a missing field is excluded from
// range/order queries entirely) — this sentinel sorts after every real time
// (which is capped at 1,800,000ms by isPlausibleRacerTime in firestore.rules)
// so DNFs always land at the bottom of the board without a real rank.
export const RACER_DNF_SENTINEL_MS = 1800001;

/** Backing out of an official run mid-race forfeits the day — still shows up
 *  on the leaderboard (as DNF, no rank) via the sentinel timeMs above. */
export async function submitDailyRacerDNF({ uid, name, photoURL, trackName }) {
  const dateStr = todayDateStr();
  await setDoc(doc(db, 'dailyRacerTimes', `${dateStr}_${uid}`), {
    date: dateStr, uid, name,
    photoURL: photoURL || null,
    dnf: true,
    timeMs: RACER_DNF_SENTINEL_MS,
    trackName,
    completedAt: Date.now(),
  });
}

export async function setDailyRacerComment(uid, dateStr, comment) {
  await setDoc(
    doc(db, 'dailyRacerTimes', `${dateStr}_${uid}`),
    { comment },
    { merge: true },
  );
}

/** Admin: clear one player's time for today so they can race again. */
export async function resetDailyRacerTime(uid) {
  try {
    await deleteDoc(doc(db, 'dailyRacerTimes', `${todayDateStr()}_${uid}`));
    return true;
  } catch { return false; }
}

/** Admin: clear today's ghost (e.g. when swapping the track mid-day, since a
 *  ghost recorded on the old track layout would be meaningless on the new one). */
export async function resetRacerGhost(dateStr) {
  try {
    await deleteDoc(doc(db, 'dailyRacerGhosts', dateStr));
    return true;
  } catch { return false; }
}

export async function resetAllDailyRacerTimes() {
  try {
    const dateStr = todayDateStr();
    const snap    = await getDocs(query(collection(db, 'dailyRacerTimes'), where('date', '==', dateStr)));
    const batch   = writeBatch(db);
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    return true;
  } catch { return false; }
}

// ── PLACEMENT STATS ────────────────────────────────────────────────────────────
// Mirrors settleDailyPlacements in dailyGolf.js: each user settles their OWN
// finished past days on load, ranking strictly off the OFFICIAL dailyRacerTimes
// board (never dailyRacerBests — a practice-only lap should never itself earn
// a placement payout), and credits PLACEMENT_COINS in the same write.
// Returns a summary of what was just credited (so the UI can tell the player)
// or null when there was nothing to settle.
export async function settleDailyRacerPlacements(uid) {
  try {
    if (!uid) return null;
    const userRef = doc(db, 'users', uid);
    const uSnap = await getDoc(userRef);
    const data = uSnap.exists() ? uSnap.data() : {};
    const settledThrough = data.racerPlacementsThrough ?? '';
    const today = todayDateStr();

    const mine = await getDocs(query(collection(db, 'dailyRacerTimes'), where('uid', '==', uid)));
    const days = mine.docs.map(d => d.data().date)
      .filter(ds => ds && ds < today && ds > settledThrough)
      .sort()
      .slice(-14);   // bound the catch-up work
    if (!days.length) return null;

    let wins   = data.racerWins      ?? 0;
    let second = data.racerRunnerUps ?? 0;
    let third  = data.racerThirds    ?? 0;
    let coins  = typeof data.coins === 'number' ? data.coins : STARTING_COINS;
    const earned = { wins: 0, seconds: 0, thirds: 0, coins: 0 };
    for (const ds of days) {
      const snap = await getDocs(query(
        collection(db, 'dailyRacerTimes'),
        where('date', '==', ds), orderBy('timeMs', 'asc'), limit(100)));
      const rows = snap.docs.map(d => d.data());
      const me = rows.find(r => r.uid === uid);
      if (!me || me.dnf || typeof me.timeMs !== 'number') continue;   // DNFs don't place
      // Ties share the better rank (two fastest times = two wins)
      const rank = 1 + rows.filter(r => typeof r.timeMs === 'number' && r.timeMs < me.timeMs).length;
      if (rank === 1) { wins++; coins += PLACEMENT_COINS[1]; earned.wins++; earned.coins += PLACEMENT_COINS[1]; }
      else if (rank === 2) { second++; coins += PLACEMENT_COINS[2]; earned.seconds++; earned.coins += PLACEMENT_COINS[2]; }
      else if (rank === 3) { third++; coins += PLACEMENT_COINS[3]; earned.thirds++; earned.coins += PLACEMENT_COINS[3]; }
    }
    await setDoc(userRef, {
      racerWins: wins, racerRunnerUps: second, racerThirds: third, coins,
      racerPlacementsThrough: days[days.length - 1],
    }, { merge: true });
    return earned.coins > 0 ? earned : null;
  } catch { return null; }
}

/** Records a personal best for today (practice OR official — whichever is
 *  fastest), so "Best Times" can show who's actually quickest even if their
 *  fastest lap wasn't their one official run.
 *
 *  Separately from the single fastest lap, `bestSectorMs` accumulates the
 *  fastest split for EACH sector across every run — a lap can be slower
 *  overall yet still set your (or the field's) fastest sector 1, and that
 *  split must count toward the "Best Possible Lap" numbers. */
export async function updateRacerBestIfImproved({ uid, name, photoURL, timeMs, trackName, sectorMs }) {
  if (!uid) return;
  const dateStr = todayDateStr();
  const ref = doc(db, 'dailyRacerBests', `${dateStr}_${uid}`);
  try {
    const snap = await getDoc(ref);
    const data = snap.exists() ? snap.data() : null;
    const existing = data?.bestMs ?? null;
    const prevSectors = Array.isArray(data?.bestSectorMs) ? data.bestSectorMs
      : Array.isArray(data?.sectorMs) ? data.sectorMs
      : [null, null, null];
    const mergedSectors = Array.isArray(sectorMs) && sectorMs.length === 3
      ? prevSectors.map((b, i) => (b == null || (typeof sectorMs[i] === 'number' && sectorMs[i] < b) ? sectorMs[i] : b))
      : prevSectors;
    if (typeof existing === 'number' && timeMs >= existing) {
      // Overall lap not improved — still persist any improved sector splits
      if (mergedSectors.some((v, i) => v !== prevSectors[i])) {
        await setDoc(ref, { bestSectorMs: mergedSectors }, { merge: true });
      }
      return;
    }
    await setDoc(ref, {
      date: dateStr, uid, name,
      photoURL: photoURL || null,
      bestMs: timeMs,
      trackName,
      sectorMs: sectorMs || null,
      bestSectorMs: mergedSectors,
      updatedAt: Date.now(),
    });
  } catch { /* best-effort — a missed update just means this run isn't reflected */ }
}

/** Fetches today's ghost — the recorded trajectory of the current fastest
 *  real lap (official or practice) — for practice runs to race against. */
export async function fetchRacerGhost(dateStr) {
  try {
    const snap = await getDoc(doc(db, 'dailyRacerGhosts', dateStr));
    return snap.exists() ? snap.data() : null;
  } catch { return null; }
}

/** Uploads this run's recorded trajectory as the new ghost, but only if it's
 *  actually faster than whatever ghost is currently stored (checked again by
 *  the security rules, since a race with another client's upload is possible). */
export async function updateRacerGhostIfFaster({ uid, name, timeMs, trackName, sectorMs, trajectory }) {
  if (!uid || !Array.isArray(trajectory) || trajectory.length < 2) return;
  const dateStr = todayDateStr();
  const ref = doc(db, 'dailyRacerGhosts', dateStr);
  try {
    const snap = await getDoc(ref);
    const existing = snap.exists() ? snap.data().timeMs : null;
    if (typeof existing === 'number' && timeMs >= existing) return;
    await setDoc(ref, {
      date: dateStr, uid, name,
      timeMs, trackName,
      sectorMs: sectorMs || null,
      samples: trajectory,
      updatedAt: Date.now(),
    });
  } catch { /* best-effort — a missed upload just means no ghost update this time */ }
}

export function listenRacerBestTimes(dateStr, callback) {
  const q = query(
    collection(db, 'dailyRacerBests'),
    where('date', '==', dateStr),
    orderBy('bestMs', 'asc'),
    limit(100)
  );
  return onSnapshot(
    q,
    snap => callback(snap.docs.map(d => d.data()), null),
    err => callback([], err)
  );
}

export function listenRacerLeaderboard(dateStr, callback) {
  const q = query(
    collection(db, 'dailyRacerTimes'),
    where('date', '==', dateStr),
    orderBy('timeMs', 'asc'),
    limit(100)
  );
  return onSnapshot(
    q,
    snap => callback(snap.docs.map(d => d.data()), null),
    err => callback([], err)
  );
}

// Admin track override — Firestore so EVERY player races the same track
export async function fetchTrackOverride(dateStr) {
  try {
    const snap = await getDoc(doc(db, 'dailyRacerTracks', dateStr));
    return snap.exists() ? snap.data() : null;
  } catch { return null; }
}

export async function setTrackOverride(dateStr, trackName, version) {
  await setDoc(doc(db, 'dailyRacerTracks', dateStr), {
    date: dateStr, trackName, version, updatedAt: Date.now(),
  });
}
