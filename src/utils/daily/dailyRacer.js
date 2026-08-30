/**
 * dailyRacer.js — Firestore + daily-selection helpers for Daily Racer.
 * Mirrors utils/dailyGolf.js: one official run per day, times leaderboard,
 * admin track override synced to all players.
 *
 * Collections:
 *   dailyRacerTimes/{date}_{uid}   — { date, uid, name, timeMs, ... }
 *   dailyRacerBests/{date}_{uid}   — best time today incl. practice attempts
 *   dailyRacerGhosts/{date}        — recorded trajectory of TODAY's fastest
 *                                     real lap (official or practice), for
 *                                     the ghost car shown during practice
 *   dailyRacerTracks/{date}        — { trackName, version } admin override
 */
import { collection, doc, setDoc, getDoc, getDocs, deleteDoc, writeBatch, query, where, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { db } from '../../firebase';
import { todayDateStr, PLACEMENT_COINS, commitPlacements } from '../golf/dailyGolf';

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

/**
 * ── NO PHOTO IS COPIED ONTO A SCORE ROW ─────────────────────────────────────
 *
 * A profile picture is a data URI living on users/{uid}.photoURL, moderated by
 * a Cloud Function and refused to clients by protectedUserFields(). These score
 * documents are written by ordinary players under ordinary rules, so copying
 * the picture in put an UNMODERATED image next to a name on a leaderboard: a
 * hand-crafted write could carry any picture at all, without the moderated
 * field ever being touched.
 *
 * The screens render <PlayerAvatar uid=…/> and look the photo up themselves —
 * avatarSource.test.jsx fails if one ever goes back to rendering a handed-in
 * one — so the copy was doing nothing but keeping that hole open and adding
 * tens of kilobytes to a row that is otherwise a few hundred bytes.
 *
 * `name` is still written, and is still read as a fallback when a profile has
 * not loaded. It is a few bytes and it is not an image.
 */
export async function submitDailyRacerTime({ uid, name, timeMs, trackName, sectorMs }) {
  const dateStr = todayDateStr();
  await setDoc(doc(db, 'dailyRacerTimes', `${dateStr}_${uid}`), {
    date: dateStr, uid, name,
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
export async function submitDailyRacerDNF({ uid, name, trackName }) {
  const dateStr = todayDateStr();
  await setDoc(doc(db, 'dailyRacerTimes', `${dateStr}_${uid}`), {
    date: dateStr, uid, name,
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
/**
 * Admin: wipe one player's whole day of racing, not just their official run.
 *
 * A player's day lives in three places, and clearing only the first left the
 * reset half-done — they could race again, but their old practice lap still
 * sat on Best Times, and if it was the fastest of the day they were still
 * the ghost everyone else raced against:
 *
 *   dailyRacerTimes  — the official run, what the leaderboard ranks
 *   dailyRacerBests  — best lap incl. practice, what Best Times shows
 *   dailyRacerGhosts — the day's single fastest lap, if it happens to be theirs
 *
 * The ghost is one shared doc for the whole day, so it's only cleared when
 * it actually belongs to this player — resetting one racer must not delete
 * somebody else's ghost.
 *
 * The 3-attempt practice counter is NOT here: it lives in localStorage on
 * the player's own device (so backing out of the game can't dodge the cap),
 * and nothing server-side can reach it. See clearLocalRacerPractice.
 */
export async function resetDailyRacerTime(uid) {
  const dateStr = todayDateStr();
  try {
    await Promise.all([
      deleteDoc(doc(db, 'dailyRacerTimes', `${dateStr}_${uid}`)),
      deleteDoc(doc(db, 'dailyRacerBests', `${dateStr}_${uid}`)),
    ]);
    try {
      const ghost = await getDoc(doc(db, 'dailyRacerGhosts', dateStr));
      if (ghost.exists() && ghost.data().uid === uid) {
        await deleteDoc(doc(db, 'dailyRacerGhosts', dateStr));
      }
    } catch { /* ghost is a bonus — never fail the reset over it */ }
    return true;
  } catch { return false; }
}

/**
 * Clears the local practice-attempt count for a date, giving back the three
 * runs. Only ever affects THIS device: the counter is deliberately local, so
 * an admin resetting another player restores their times but not their
 * attempts — that player gets their attempts back when the day rolls over.
 */
export function clearLocalRacerPractice(dateStr = todayDateStr()) {
  try { localStorage.removeItem(`dailyRacer_${dateStr}`); } catch { /* best-effort */ }
}

/** Admin: clear today's ghost (e.g. when swapping the track mid-day, since a
 *  ghost recorded on the old track layout would be meaningless on the new one). */
export async function resetRacerGhost(dateStr) {
  try {
    await deleteDoc(doc(db, 'dailyRacerGhosts', dateStr));
    return true;
  } catch { return false; }
}

/** Admin: same wipe as resetDailyRacerTime, for every player at once —
 *  official runs AND practice bests, so nobody keeps a lap from before the
 *  reset. Callers clear the ghost separately (they already do it when
 *  swapping the track, where the ghost is meaningless on the new layout). */
export async function resetAllDailyRacerTimes() {
  try {
    const dateStr = todayDateStr();
    const [times, bests] = await Promise.all([
      getDocs(query(collection(db, 'dailyRacerTimes'), where('date', '==', dateStr))),
      getDocs(query(collection(db, 'dailyRacerBests'), where('date', '==', dateStr))),
    ]);
    const batch = writeBatch(db);
    times.docs.forEach(d => batch.delete(d.ref));
    bests.docs.forEach(d => batch.delete(d.ref));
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

    const ranked = [];
    for (const ds of days) {
      const snap = await getDocs(query(
        collection(db, 'dailyRacerTimes'),
        where('date', '==', ds), orderBy('timeMs', 'asc'), limit(100)));
      const rows = snap.docs.map(d => d.data());
      const me = rows.find(r => r.uid === uid);
      if (!me || me.dnf || typeof me.timeMs !== 'number') continue;   // DNFs don't place
      // Ties share the better rank (two fastest times = two wins)
      ranked.push({
        period: ds,
        rank: 1 + rows.filter(r => typeof r.timeMs === 'number' && r.timeMs < me.timeMs).length,
      });
    }
    if (!ranked.length) return null;

    return await commitPlacements({
      uid, periods: ranked,
      throughField: 'racerPlacementsThrough',
      fields: { wins: 'racerWins', seconds: 'racerRunnerUps', thirds: 'racerThirds' },
      payouts: PLACEMENT_COINS,
    });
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
export async function updateRacerBestIfImproved({ uid, name, timeMs, trackName, sectorMs }) {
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
