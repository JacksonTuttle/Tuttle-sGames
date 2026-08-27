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
import { db } from '../../firebase';
import { logClientError } from '../errorLog';
import { isGuest } from '../social/guest';
import { todayDateStr } from '../golf/dailyGolf';
import { METRICS, isMetric, CHALLENGE_TIER_IDS, tierMeta } from './challenges';

/** Most boxes of one difficulty anyone can be holding unopened. */
export const MAX_FREE_BOXES = 5;

// What we believe the server holds for this player today. Kept so the common
// path is a single write; dropped whenever the uid or the day changes.
let cache = null;   // { uid, date, prog, claimed }

/** Forget the cached day — used on sign-out and by the tests. */
export function resetChallengeCache() { cache = null; }

/**
 * The claims that genuinely belong to `date`.
 *
 * `chClaimed` alone can't be trusted against `chDate`, because a document
 * could already have been left in the broken state the rollover now prevents:
 * dated today, carrying yesterday's claims. `chLastClaimAt` is a SERVER
 * timestamp written by the claim itself, so it says when the list was really
 * last added to — and a list last touched yesterday is yesterday's, whatever
 * the date field says.
 *
 * A pending timestamp reads as today on purpose. serverTimestamp() is null in
 * the local snapshot for the moment between writing and the server answering,
 * and treating that as "not today" would flash the Claim button back for
 * someone who had just claimed.
 */
function claimsOn(data, date) {
  const claimed = Array.isArray(data.chClaimed) ? data.chClaimed : [];
  if (!claimed.length) return [];
  if (data.chDate !== date) return [];
  const at = data.chLastClaimAt;
  if (!at || typeof at.toDate !== 'function') return claimed;   // pending write
  const on = at.toDate().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  return on === date ? claimed : [];
}

/**
 * The CHALLENGES already cashed in, by id.
 *
 * `chClaimed` records difficulties — "the Easy slot is spent today" — and
 * that turned out to be the wrong thing to hang a button on. A difficulty is
 * a slot that exists every single day, so anything that leaves a stale or
 * unexpected entry in that list silently disables today's Claim button, and
 * the player has no way to tell a bug from a rule.
 *
 * An id is specific to one challenge on one day. A leftover entry names
 * something that isn't on today's card, so it cannot hide today's button —
 * whatever put it there. That is the property, and it holds without anyone
 * having to work out what went wrong.
 */
function claimedIdsOn(data, date) {
  if (data.chDate !== date) return [];
  return Array.isArray(data.chClaimedIds) ? data.chClaimedIds : [];
}

/**
 * Make sure TODAY's counters are what the stored document holds, rolling the
 * day over there — not only here — when the date has moved on.
 *
 * WHY THE WRITE MATTERS
 *
 * This used to reset only the in-memory cache, and it produced a genuinely
 * bad bug. The first progress bump of a new day writes `chDate: today`
 * alongside its counter, so the document ended up dated today while
 * `chClaimed` and `chProg` still held YESTERDAY'S values. Everything reading
 * the document then trusted the date and believed them:
 *
 *   · a challenge finished today showed a tick instead of Claim, because
 *     yesterday's claim for that difficulty read as today's — the box was
 *     simply unreachable;
 *   · progress carried across midnight, since `increment` was adding to
 *     yesterday's total, so a challenge could be part-done before it started.
 *
 * Clearing them here is what makes the date mean what every reader assumes it
 * means. Writing it costs one update per player per day.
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
    claimed: [...claimsOn(data, date)],
    claimedIds: [...claimedIdsOn(data, date)],
  };
  if (!fresh && snap.exists()) {
    // Its own write, and only ever a clearing one — see
    // isValidChallengeRollover. Awaited so the increments that follow are
    // counting up from zero rather than from yesterday.
    try {
      await updateDoc(doc(db, 'users', uid),
        { chDate: date, chProg: {}, chClaimed: [], chClaimedIds: [] });
    } catch (e) {
      // ── WRITTEN DOWN BEFORE IT IS RE-THROWN ────────────────────────────────
      //
      // This is the write that clears yesterday, and when the rules refuse it
      // the whole challenge card is stranded on yesterday's counters — the
      // symptom being that the day's boxes cannot be claimed at all.
      //
      // It happened, for three days, and NOTHING RECORDED IT. Both callers
      // handle the throw: bumpChallenge swallows it so a counter can never cost
      // anybody a round, and claim() turns it into "try again in a moment" so a
      // rules denial is not shown to a player as PERMISSION_DENIED. Both are
      // right, and between them they made a rules bug invisible — errorLog only
      // ever sees what nobody caught, and this was caught twice on purpose.
      //
      // So it is reported here, at the source, where it is still known to be a
      // refused write rather than a friendly message. Re-thrown unchanged, so
      // no caller's behaviour moves.
      logClientError({ error: e, where: 'ch-rollover' });
      throw e;
    }
  }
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
  if (!uid || isGuest()) return { prog: {}, claimed: [], claimedIds: [], freeBoxes: {} };
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    const data = snap.exists() ? snap.data() : {};
    const fresh = data.chDate === todayDateStr();
    return {
      prog: fresh && data.chProg ? data.chProg : {},
      claimed: claimsOn(data, todayDateStr()),
      claimedIds: claimedIdsOn(data, todayDateStr()),
      freeBoxes: data.freeBoxes || {},
    };
  } catch {
    return { prog: {}, claimed: [], claimedIds: [], freeBoxes: {} };
  }
}

/** Read the same shape out of a live user-doc snapshot, with no extra read. */
export function challengeStateFrom(data = {}, date = todayDateStr()) {
  const fresh = data.chDate === date;
  return {
    prog: fresh && data.chProg ? data.chProg : {},
    claimed: claimsOn(data, date),
    claimedIds: claimedIdsOn(data, date),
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
export async function claimChallengeReward(uid, tier, challengeId, held = null) {
  if (!uid) throw new Error('Sign in to claim');
  if (isGuest()) throw new Error('Create an account to claim');
  if (!CHALLENGE_TIER_IDS.includes(tier)) throw new Error('Unknown challenge');

  // ── THE CAP THE RULES ALREADY ENFORCE, CHECKED BEFORE THE WRITE ───────────
  //
  // MAX_FREE_BOXES was declared here, documented as the most anybody may hold
  // unopened, and then used by NOTHING. The rules enforce it —
  // `newBoxes.get('loot_uncommon', 0) <= 5` in isValidChallengeClaim — so once
  // somebody was holding five of a tier, every claim of that tier was refused
  // for good. Not slowed down: refused. The four retries behind the button
  // cannot help, because nothing about waiting changes how many boxes you are
  // holding.
  //
  // What the player saw was "Could not claim just now — try again in a moment",
  // which was untrue in both halves, and four PERMISSION_DENIED faults in the
  // error log that read as a permissions bug rather than a full shelf.
  //
  // A PLAIN Error, deliberately, with no `code`. That is what the card uses to
  // tell our own refusals from Firestore's: ours are shown to the player as
  // written, and are not written to the error log, because a full shelf is the
  // app working correctly rather than a fault.
  if (typeof held === 'number' && held >= MAX_FREE_BOXES) {
    throw new Error(
      `You are holding ${MAX_FREE_BOXES} unopened boxes of this kind — that is the most `
      + 'you can have at once. Open one and then claim this.',
    );
  }

  const state = await ensureToday(uid);
  // Checked by challenge, not by difficulty — see claimedIdsOn. The tier list
  // is still written, because that is what the security rule bounds the box
  // against, but it is not what decides whether the button is available.
  if (challengeId && state.claimedIds.includes(challengeId)) return { claimed: false };
  const boxId = tierMeta(tier).box;
  await updateDoc(doc(db, 'users', uid), {
    chDate: state.date,
    chClaimed: [...state.claimed, tier],
    chClaimedIds: [...state.claimedIds, challengeId || tier],
    [`freeBoxes.${boxId}`]: increment(1),
    chLastClaimAt: serverTimestamp(),
  });
  state.claimed.push(tier);
  state.claimedIds.push(challengeId || tier);
  return { claimed: true, boxId };
}

/** How many free boxes of a tier this player is holding. */
export const freeBoxCount = (freeBoxes, boxId) =>
  (typeof freeBoxes?.[boxId] === 'number' ? freeBoxes[boxId] : 0);
