import { collection, doc, setDoc, getDoc, deleteDoc, getDocs, writeBatch, query, where, orderBy, limit, onSnapshot, updateDoc, increment, serverTimestamp, runTransaction } from 'firebase/firestore';
import { mulberry32, seedFromStr } from '../seededRng';
import { todayDateStr, sameRulesDay } from '../dayKey';
import { db } from '../../firebase';
import { isGuest } from '../social/guest';
import { GOLF_FUN_DAILY_COIN_CAP, funCoinsForHole } from '../../pages/games/dailyGolf/utils/scoring';
import { placementLedgerFields } from '../economy/placementLedger';
import { logCoins } from '../economy/coinLog';

/**
 * The most the OFFICIAL daily and weekly holes may pay in one day. Mirrors
 * the rule (isValidGolfHoleCoinAward): a real day is five daily holes and at
 * most a weekly round or two, a few hundred coins; the security sweep found
 * the rate-only bound let a script take about three million. Must match the
 * rule's cap or a legitimate hole late in a long day is silently refused.
 */
export const GOLF_DAILY_COIN_CAP = 5000;

/**
 * What the official golf award has already paid on the rules' current day.
 *
 * Keyed on the LAST AWARD'S SERVER STAMP, the way the rule keys it (see
 * sameRulesDay), not on a date string the client writes - a string the
 * writer chooses is a string the writer can change. Unknown reads as the cap
 * rather than zero, for the same reason fetchGolfFunEarnedToday does.
 */
export async function fetchGolfEarnedToday(uid) {
  if (!uid) return GOLF_DAILY_COIN_CAP;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    const data = snap.exists() ? snap.data() : {};
    if (!sameRulesDay(data.dgLastHoleAwardAt)) return 0;
    return typeof data.dgEarnedToday === 'number' ? data.dgEarnedToday : 0;
  } catch {
    return GOLF_DAILY_COIN_CAP;
  }
}

/** Awards coins for a Par-or-better hole result on an officially-scored
 *  Daily or Weekly Golf round — an increment() plus a server-timestamped
 *  rate-limit field, and since the sweep a running daily total the rule
 *  holds to GOLF_DAILY_COIN_CAP. Read-then-write like the for-fun award;
 *  the losing side of a race is a payout that did not happen. */
export async function settleGolfHoleCoins(uid, amount) {
  if (!uid || !amount) return;
  try {
    const earnedToday = await fetchGolfEarnedToday(uid);
    const paid = Math.min(amount, Math.max(0, GOLF_DAILY_COIN_CAP - earnedToday));
    if (paid <= 0) return;
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(paid),
      dgLastHoleAwardAt: serverTimestamp(),
      dgEarnedToday: earnedToday + paid,
    });
    logCoins({ uid, source: 'golf', amount: paid, detail: 'Hole payout' });
  } catch { /* best-effort */ }
}

/**
 * How much of today's Play for Fun allowance this player has already taken.
 *
 * A stored total from an earlier day counts as nothing — the allowance is per
 * Central day, on the same clock as the rest of this file.
 */
export async function fetchGolfFunEarnedToday(uid) {
  if (!uid) return GOLF_FUN_DAILY_COIN_CAP;         // nothing left to give
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    const data = snap.exists() ? snap.data() : {};
    // The day of the last award's server stamp, as the rule counts it - not
    // the dgFunDate string, which was the writer's to choose. See sameRulesDay.
    if (!sameRulesDay(data.dgLastHoleAwardAt)) return 0;
    return typeof data.dgFunEarnedToday === 'number' ? data.dgFunEarnedToday : 0;
  } catch {
    // Unknown rather than zero. Paying out on a failed read would hand back
    // the full allowance on every hole to anyone whose reads keep failing —
    // the exact bug the cap exists to prevent.
    return GOLF_FUN_DAILY_COIN_CAP;
  }
}

/**
 * Pays out one PLAY FOR FUN hole, trimmed by what is left of today's
 * allowance. See GOLF_FUN_DAILY_COIN_CAP for why there is an allowance.
 *
 * Read-then-write, like every other coin helper here. Two tabs finishing a
 * hole at the same instant will race and one write loses — the safe
 * direction, since the loser is a payout that did not happen rather than one
 * that happened twice.
 *
 * Returns what was ACTUALLY paid and why, so the hole popup can say "that's
 * today's lot" rather than quietly showing a smaller number than the hole was
 * worth. A refusal and a cap are different things and need different
 * sentences: "you've hit today's limit", told to somebody nowhere near it, is
 * a second wrong answer on top of the missing coins.
 */
export async function awardFunGolfHole(uid, diff) {
  if (!uid || isGuest()) return { paid: 0, earnedToday: GOLF_FUN_DAILY_COIN_CAP, status: 'none' };
  const earnedToday = await fetchGolfFunEarnedToday(uid);
  const paid = funCoinsForHole(diff, earnedToday);
  if (paid <= 0) {
    return {
      paid: 0,
      earnedToday,
      status: earnedToday >= GOLF_FUN_DAILY_COIN_CAP ? 'capped' : 'none',
    };
  }
  try {
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(paid),
      // Shared with the official award on purpose — the two cannot happen at
      // once, and sharing it means they cannot be alternated to halve the
      // cooldown. See isValidGolfFunHoleAward.
      dgLastHoleAwardAt: serverTimestamp(),
      dgFunDate: todayDateStr(),
      dgFunEarnedToday: earnedToday + paid,
    });
    logCoins({ uid, source: 'golfFun', amount: paid, detail: 'For-fun hole' });
    return { paid, earnedToday: earnedToday + paid, status: 'paid' };
  } catch {
    return { paid: 0, earnedToday, status: 'refused' };   // best-effort, as above
  }
}

/**
 * A throwaway course for Play for Fun: five holes drawn fresh every time.
 *
 * RANDOM RATHER THAN TODAY'S COURSE, and that is the whole difference from
 * Practice Round. Practice exists to rehearse the day's five before your one
 * scored attempt, so it has to BE the day's five — and it pays nothing,
 * because paying for rehearsal of the holes you are about to be scored on is
 * a farm. For Fun is the opposite bargain: it pays, so it must never be the
 * course you can memorise. Every call deals a different one.
 *
 * `randomSeed` is injectable so tests can pin a course.
 */
export function getFunHoles(allHoles, randomSeed = () => `${Date.now()}_${Math.random().toString(36).slice(2)}`) {
  return getDailyHoles(`golf_fun_${randomSeed()}`, allHoles).slice(0, 5);
}

// Daily placement payout: 1st/2nd/3rd on the day's leaderboard earns coins
// once that day is over (see settleDailyPlacements below).
//
// This is where the economy's real money lives, and deliberately so. Every
// other faucet is bounded by a rate limit, which means its ceiling is set by
// how fast a script could call it rather than by how well anyone played.
// Placements have no such problem: the watermark means a period can be paid
// exactly once, ever, so the payout can be as large as the design wants
// without opening anything. Beating everyone at a game should be the best
// money in the app, and now it is.
export const PLACEMENT_COINS = { 1: 5000, 2: 2500, 3: 1000 };

/**
 * Atomically commit a placement catch-up.
 *
 * Every settle*Placements() below reads a watermark, works out which past
 * periods are unpaid, then writes. Read-then-write is not atomic, so two
 * settles racing (two tabs, a quick reload, a double mount) could both see
 * the old watermark and both pay out. The Firestore rule that requires the
 * watermark to strictly advance rejected the second write and covered this
 * for ordinary players — but admin accounts match `allow write: if
 * isAdminEmail()` first and bypass every validator, so for an admin BOTH
 * writes landed and the same winnings were credited twice, over and over.
 *
 * Re-checking the watermark inside a transaction makes the guard part of the
 * settlement itself instead of something the rules have to catch: the loser
 * of a race re-reads the freshly-written watermark, finds nothing left to
 * pay, and writes nothing. Correct for admins and everyone else alike.
 *
 * `periods` is [{ period, rank }] already ranked (queries can't run inside a
 * transaction, so ranking happens before we open one).
 */
async function commitPlacements({ uid, periods, throughField, fields, payouts }) {
  const userRef = doc(db, 'users', uid);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(userRef);
    const already = (snap.exists() ? snap.data()[throughField] : '') ?? '';
    const todo = periods.filter(p => p.period > already);
    if (!todo.length) return null;

    // `ids` NAMES WHAT WAS PAID — the days or weeks this write settles. The
    // recap popup remembers what it has already announced and refuses to
    // announce it twice, and it needs a name on the prize to do that. See
    // SEEN_KEY in GamesPage.
    const earned = { wins: 0, seconds: 0, thirds: 0, coins: 0, ids: todo.map(p => String(p.period)) };
    for (const { rank } of todo) {
      if (rank === 1)      { earned.wins++;    earned.coins += payouts[1]; }
      else if (rank === 2) { earned.seconds++; earned.coins += payouts[2]; }
      else if (rank === 3) { earned.thirds++;  earned.coins += payouts[3]; }
    }
    tx.update(userRef, {
      [fields.wins]:    increment(earned.wins),
      [fields.seconds]: increment(earned.seconds),
      [fields.thirds]:  increment(earned.thirds),
      coins:            increment(earned.coins),
      [throughField]:   todo[todo.length - 1].period,
      // THE DAILY PLACEMENT CEILING, in the same write as the coins because
      // the rule checks them together. The watermark stops a period being
      // paid twice; this stops a watermark that is being WALKED forward from
      // paying an unbounded amount along the way. See placementLedger.js.
      ...placementLedgerFields(snap.exists() ? snap.data() : null, earned.coins),
    });
    if (earned.coins > 0) {
      // One helper serves golf, weekly golf, the racer and Word Hunt, so the
      // watermark field is what says which — the alternative was four call
      // sites that could drift apart.
      logCoins({ uid, source: 'placement', amount: earned.coins, detail: placementDetail(throughField, earned) });
    }
    return earned.coins > 0 ? earned : null;
  });
}

/** Which leaderboard a placement payout came from, read off the watermark
 *  field the payout advances. */
function placementDetail(throughField, earned) {
  const game = {
    golfPlacementsThrough: 'Daily Golf',
    weeklyGolfPlacementsThrough: 'Weekly Golf',
    racerPlacementsThrough: 'Daily Racer',
    wordHuntPlacementsThrough: 'Word Hunt',
  }[throughField] || throughField;
  const parts = [];
  if (earned.wins) parts.push(`${earned.wins}x 1st`);
  if (earned.seconds) parts.push(`${earned.seconds}x 2nd`);
  if (earned.thirds) parts.push(`${earned.thirds}x 3rd`);
  return `${game} — ${parts.join(', ')}`;
}
export { commitPlacements };

// ── SEEDED RNG ─────────────────────────────────────────────────────────────────
// Moved to utils/seededRng.js when the tournament needed the same shuffle:
// this file imports Firestore, and a pure calculation should not need one.

// THE NAME STAYS HERE, THE DEFINITION DOES NOT. Nineteen modules import
// todayDateStr from this file and six test files mock this whole module to pin
// the clock, so moving the import would silently un-mock them — see the note
// in dayKey.js. Re-exported rather than redefined so there is one boundary.
export { todayDateStr };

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
export async function submitWeeklyGolfScore({ uid, name, totalStrokes, holeStrokes, totalPar }) {
  const weekStr = thisWeekStr();
  await setDoc(doc(db, 'weeklyGolfScores', `${weekStr}_${uid}`), {
    week: weekStr, uid, name,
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

// Weekly placement payout — bigger than the daily's 5,000/2,500/1,000 since a
// week of unlimited attempts is a much longer competition to win. Taking the
// week is the single biggest thing anyone can earn in one go, which is what a
// week-long competition ought to be worth.
export const WEEKLY_PLACEMENT_COINS = { 1: 20000, 2: 10000, 3: 5000 };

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

    const ranked = [];
    for (const ws of weeks) {
      const snap = await getDocs(query(
        collection(db, 'weeklyGolfScores'),
        where('week', '==', ws), orderBy('totalStrokes', 'asc'), limit(100)));
      const rows = snap.docs.map(d => d.data());
      const me = rows.find(r => r.uid === uid);
      if (!me) continue;
      ranked.push({ period: ws, rank: 1 + rows.filter(r => r.totalStrokes < me.totalStrokes).length });
    }
    if (!ranked.length) return null;

    return await commitPlacements({
      uid, periods: ranked,
      throughField: 'weeklyGolfPlacementsThrough',
      fields: { wins: 'weeklyGolfWins', seconds: 'weeklyGolfRunnerUps', thirds: 'weeklyGolfThirds' },
      payouts: WEEKLY_PLACEMENT_COINS,
    });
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

export async function submitDailyGolfScore({ uid, name, totalStrokes, holeStrokes, totalPar }) {
  const dateStr = todayDateStr();
  await setDoc(doc(db, 'dailyGolfScores', `${dateStr}_${uid}`), {
    date: dateStr, uid, name,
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

    const ranked = [];
    for (const ds of days) {
      const snap = await getDocs(query(
        collection(db, 'dailyGolfScores'),
        where('date', '==', ds), orderBy('totalStrokes', 'asc'), limit(100)));
      const rows = snap.docs.map(d => d.data());
      const me = rows.find(r => r.uid === uid);
      if (!me) continue;
      // Ties share the better rank (two lowest scores = two wins)
      ranked.push({ period: ds, rank: 1 + rows.filter(r => r.totalStrokes < me.totalStrokes).length });
    }
    if (!ranked.length) return null;

    return await commitPlacements({
      uid, periods: ranked,
      throughField: 'golfPlacementsThrough',
      fields: { wins: 'golfWins', seconds: 'golfRunnerUps', thirds: 'golfThirds' },
      payouts: PLACEMENT_COINS,
    });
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
  } catch {
    // lifetime stats are a running total, not the round. The round is already
    // posted; a lost increment costs a number on a profile page
  }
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
