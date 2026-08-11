/**
 * challengeProgress.js — recording progress against the day's challenges, and
 * claiming the loot box a finished one pays.
 *
 * users/{uid} gains:
 *   chDate:    'YYYY-MM-DD' — the Central day the counters below belong to
 *   chProg:    { [metric]: number } — today's totals
 *   chClaimed: string[] — difficulties already cashed in today
 *   freeBoxes: { [tierId]: number } — boxes won and not yet opened
 *
 * THE TRUST MODEL, PLAINLY
 *
 * Progress is self-reported, like every score in this app — there is no
 * server to referee "did they really hole an albatross". What the rules can
 * enforce is the SHAPE: a claim adds exactly one box, of a difficulty not
 * already claimed today, at most three per day, no faster than one a minute,
 * and the stockpile is capped. So the worst a crafted write buys is a few
 * boxes rather than an unbounded supply, and that is the same bargain every
 * other payout here makes.
 *
 * WRITES ARE INCREMENTS, NOT READ-THEN-WRITE
 *
 * A golf hole, a casino spin and a Word Hunt round each report progress, so
 * this is the most-called write in the app by some margin. Reading the doc
 * first every time would double that for nothing: `sum` metrics use
 * increment() and never need to know the old value. The day's rollover does
 * need a read, so it happens once per session per player and is remembered.
 */
import { doc, getDoc, updateDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { isGuest } from './guest';
import { todayDateStr } from './dailyGolf';
import { METRICS, isMetric, CHALLENGE_TIER_IDS, tierMeta } from './challenges';

/** Most boxes of one difficulty anyone can be holding unopened. */
export const MAX_FREE_BOXES = 5;

// What we believe the server holds for this player today. Kept so the common
// path is a single write; dropped whenever the uid or the day changes.
let cache = null;   // { uid, date, prog, claimed }

/** Forget the cached day — used on sign-out and by the tests. */
export function resetChallengeCache() { cache = null; }

/**
 * Make sure the cache reflects TODAY, resetting the stored counters if the
 * day has rolled over. Returns null when there's nothing to track against.
 */
async function ensureToday(uid) {
  const date = todayDateStr();
  if (cache && cache.uid === uid && cache.date === date) return cache;
  const snap = await getDoc(doc(db, 'users', uid));
  const data = snap.exists() ? snap.data() : {};
  const fresh = data.chDate === date;
  cache = {
    uid,
    date,
    prog: fresh && data.chProg ? { ...data.chProg } : {},
    claimed: fresh && Array.isArray(data.chClaimed) ? [...data.chClaimed] : [],
  };
  return cache;
}

/**
 * Report `amount` of `metric` for today.
 *
 * Best-effort throughout: a challenge counter that fails to save must never
 * cost anyone a round, so nothing here throws and nothing is awaited by the
 * games that call it.
 */
export async function bumpChallenge(uid, metric, amount = 1) {
  if (!uid || isGuest() || !isMetric(metric) || !(amount > 0)) return;
  try {
    const state = await ensureToday(uid);
    const mode = METRICS[metric].mode;
    const old = state.prog[metric] || 0;
    // 'best' keeps the high-water mark — three 2,000-point rounds are not a
    // 6,000-point round, and adding them up would say they were.
    const next = mode === 'best' ? Math.max(old, amount) : old + amount;
    if (next === old) return;
    state.prog[metric] = next;
    await updateDoc(doc(db, 'users', uid), {
      chDate: state.date,
      // An absolute write for 'best' (the value IS the new maximum) and an
      // increment for 'sum', which is what makes the read unnecessary once
      // the day is known.
      [`chProg.${metric}`]: mode === 'best' ? next : increment(amount),
    });
  } catch {
    cache = null;   // the write may or may not have landed; re-read next time
  }
}

/** Today's counters and claims, for rendering. Never throws. */
export async function fetchChallengeState(uid) {
  if (!uid || isGuest()) return { prog: {}, claimed: [], freeBoxes: {} };
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    const data = snap.exists() ? snap.data() : {};
    const fresh = data.chDate === todayDateStr();
    return {
      prog: fresh && data.chProg ? data.chProg : {},
      claimed: fresh && Array.isArray(data.chClaimed) ? data.chClaimed : [],
      freeBoxes: data.freeBoxes || {},
    };
  } catch {
    return { prog: {}, claimed: [], freeBoxes: {} };
  }
}

/** Read the same shape out of a live user-doc snapshot, with no extra read. */
export function challengeStateFrom(data = {}, date = todayDateStr()) {
  const fresh = data.chDate === date;
  return {
    prog: fresh && data.chProg ? data.chProg : {},
    claimed: fresh && Array.isArray(data.chClaimed) ? data.chClaimed : [],
    freeBoxes: data.freeBoxes || {},
  };
}

/**
 * Cash in a finished challenge for its box.
 *
 * Whether it's actually finished is decided by the caller against the day's
 * challenge — the rules can't know today's three, so they check the shape
 * instead. Throws on a genuine failure so the button can say so.
 */
export async function claimChallengeReward(uid, tier) {
  if (!uid) throw new Error('Sign in to claim');
  if (isGuest()) throw new Error('Create an account to claim');
  if (!CHALLENGE_TIER_IDS.includes(tier)) throw new Error('Unknown challenge');
  const state = await ensureToday(uid);
  if (state.claimed.includes(tier)) return { claimed: false };
  const boxId = tierMeta(tier).box;
  await updateDoc(doc(db, 'users', uid), {
    chDate: state.date,
    chClaimed: [...state.claimed, tier],
    [`freeBoxes.${boxId}`]: increment(1),
    chLastClaimAt: serverTimestamp(),
  });
  state.claimed.push(tier);
  return { claimed: true, boxId };
}

/** How many free boxes of a tier this player is holding. */
export const freeBoxCount = (freeBoxes, boxId) =>
  (typeof freeBoxes?.[boxId] === 'number' ? freeBoxes[boxId] : 0);
