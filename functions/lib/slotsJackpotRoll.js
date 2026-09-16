/**
 * slotsJackpotRoll.js — what one grand-jackpot roll decides, with no Firestore
 * in it so it can be tested to the digit.
 *
 * ── WHY THE POT IS DRAWN HERE AND NOT ON THE PHONE ──────────────────────────
 *
 * Every spin of Tuttle Slot Time is rolled by the browser, and the rules bound
 * what a browser may then pay itself: the daily gambling ledger caps a day's
 * casino gain at 1,000,000, which covers line wins, the pick-em, the free
 * spins and the Mini/Minor/Major tiers. The GRAND tier could not live under
 * that ledger, because the pot climbs to 25,000,000 and the ledger would have
 * refused every honest win above the base — so it was bounded by a RATE, one a
 * day, and that is the hole the security sweep left open: a player who fakes
 * the five diamonds is paid the whole pot, once a day, every day, and the
 * rules cannot tell the fake from the real thing because both are a client
 * saying "I saw five diamonds".
 *
 * The only fix is for the client to stop being the one who says it. The
 * function draws the grand tier itself, pays it with the Admin SDK, and the
 * rules no longer let a client write a grand win at all (isValidJackpotGrandWin
 * and the pot's reset branch are gone). The phone's five-diamond screen is now
 * the CELEBRATION of a server decision, not the evidence for it.
 *
 * ── A ROLL COSTS A BET, AND THIS IS HOW ─────────────────────────────────────
 *
 * A free draw would be a free lottery ticket: a script calling this in a loop
 * gets max-bet odds at the pot without ever spinning. So the phone takes the
 * stake BEFORE the reels turn, in a write firestore.rules validates
 * (isValidSlotsBet): `coins` down by at least `slotsLastBet`, `slotsBetAt`
 * stamped with the server's clock. The roll then requires that stamp to be
 * newer than the function's own `slotsRollAt`, which it writes on every roll,
 * hit or miss. One paid stake, one draw, at the odds of the bet that was
 * actually paid — the bet cannot be claimed higher than it was paid, because
 * the same rule ties the two together in the same write.
 *
 * `force` is the admin's test button. It skips the stake gate and pays the
 * real pot; the caller's email is checked in index.js against ADMIN_EMAILS.
 */

import { grandJackpotChance, JACKPOT_FULL_ODDS_BET } from './slotsJackpotOdds.js';

/** Mirrors JACKPOT_BASE in src/utils/casino/slotsJackpot.js — pinned by
 *  slotsJackpotRoll.test.js so the two cannot drift. */
export const JACKPOT_BASE = 1000000;

/** Mirrors ADMIN_EMAILS in src/utils/social/admin.js and isAdminEmail() in
 *  firestore.rules — also pinned by the test. */
export const ADMIN_EMAILS = ['jacksontuttlemail@gmail.com'];

/** The app's day, the way the phone writes `lastGrowthDate`
 *  (dayKey.js: 'en-CA' in America/Chicago is already YYYY-MM-DD). */
export function appDayStr(nowMs) {
  return new Date(nowMs).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
}

/** A Firestore Timestamp, a Date, a number of millis, or nothing -> millis. */
export function toMillis(v) {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v instanceof Date) return v.getTime();
  return 0;
}

export function isAdminEmail(token) {
  return !!token && token.email_verified === true && ADMIN_EMAILS.includes(token.email);
}

/**
 * A cryptographic uniform in [0, 1), built on node:crypto's randomInt.
 *
 * ── THE RANGE IS 2^48 - 1, NOT 2^48, AND THE DIFFERENCE WAS EVERY DRAW ──────
 *
 * randomInt(min, max) refuses a range of 2^48 or more: "The value of
 * 'max - min' is out of range. It must be <= 281474976710655" - and the
 * first version asked for exactly 2^48, one past the line. It threw on
 * EVERY call, so from the day the function shipped no grand draw was ever
 * made: the phone staked, the function refused with `aborted`, the retry
 * refused too, and the log said "The draw could not be made (The value of
 * 'max - min' is out of range...)" under slots-roll. The pot could not be
 * won by anyone. Nothing in the suite caught it because the function's own
 * `rand` was an inline closure in index.js that no test could reach; the
 * unit tests fed planRoll a seeded stand-in. So the uniform lives here,
 * takes `randomInt` as an argument, and slotsJackpot.test.js calls it with
 * the REAL node:crypto randomInt - which is the only thing that fails when
 * the range is wrong again.
 *
 * (2^48 - 1) / (2^48 - 1) is never produced because randomInt's upper bound
 * is exclusive, so the result stays strictly below 1, which is what
 * `rand() < chance` needs to keep a chance of 1 a certain hit.
 */
export const UNIFORM_RANGE = 2 ** 48 - 1;
export function cryptoUniform(randomInt) {
  return randomInt(0, UNIFORM_RANGE) / UNIFORM_RANGE;
}

/**
 * Decide one roll.
 *
 * @param {object|null} user  users/{uid} as stored
 * @param {object|null} pot   slotsJackpot/state as stored
 * @param {number} nowMs
 * @param {() => number} rand uniform in [0, 1) — a CRYPTOGRAPHIC source in
 *                             production (index.js), seeded in tests
 * @param {boolean} force     admin test path: no stake needed
 * @returns {{ok:false, reason:string, message:string}
 *        | {ok:true, grand:boolean, amount:number, bet:number, potDate:string}}
 */
export function planRoll({ user, pot, nowMs, rand, force = false }) {
  if (!user) return { ok: false, reason: 'no-user', message: 'No player document.' };

  let bet;
  if (force) {
    bet = JACKPOT_FULL_ODDS_BET;
  } else {
    // THE GATE. A stake newer than the last roll, or there is nothing to
    // draw for. Both stamps are server-written, so neither can be pushed
    // forward or back by the caller.
    const betAt = toMillis(user.slotsBetAt);
    const rolledAt = toMillis(user.slotsRollAt);
    if (!betAt || betAt <= rolledAt) {
      return { ok: false, reason: 'no-stake', message: 'No unrolled spin — place a bet first.' };
    }
    bet = user.slotsLastBet;
    if (!Number.isInteger(bet) || bet < 1 || bet > JACKPOT_FULL_ODDS_BET) {
      return { ok: false, reason: 'bad-bet', message: 'The stake is not a bet this machine takes.' };
    }
  }

  const chance = force ? 1 : grandJackpotChance(bet);
  const grand = rand() < chance;
  // The pot as it stands, never below the base: growSlotsJackpotIfNeeded lifts
  // a below-base pot the moment somebody opens Slots, and a winner must never
  // be paid less than the sign promised because that lift had not landed yet.
  const amount = grand ? Math.max(JACKPOT_BASE, Number(pot?.amount) || 0) : 0;
  return { ok: true, grand, amount, bet, potDate: appDayStr(nowMs) };
}

/**
 * The error a failed draw hands the phone.
 *
 * ── WHY "INTERNAL" WAS NOT GOOD ENOUGH ──────────────────────────────────────
 *
 * A callable that throws anything but an HttpsError answers the browser with
 * the code `internal` and NOTHING ELSE - by design, since a stack trace is not
 * for clients. The error log then filled with "INTERNAL · slots-roll", one per
 * build, and the only place the reason existed was the Cloud Run log, which
 * this project can reach only through a workflow. Three of them in a day and
 * still no idea which line.
 *
 * So anything the transaction throws that is not already an HttpsError is
 * re-thrown as one: `aborted`, with the underlying code or message as
 * `details.cause`. The phone can then RETRY (the draw wrote nothing, so the
 * stake is still unrolled and a second draw is legitimate), and if the retry
 * fails too the log line names the cause. A Firestore transaction that loses
 * its five attempts to contention on users/{uid} - the phone writes presence,
 * stakes and settlements to that same document while the reels turn - is the
 * likeliest shape, and it is exactly the shape a retry fixes.
 *
 * @param err          whatever the transaction rejected with
 * @param HttpsError   the class from firebase-functions, passed in so this
 *                     file stays free of the SDK and unit-testable
 */
export function asCallableError(err, HttpsError) {
  if (err instanceof HttpsError) return err;
  // The message first: a gRPC failure's `code` is a bare number (10 is
  // ABORTED) and its message says "too much contention on these documents".
  const cause = String(err?.message || err?.code || err || 'unknown').slice(0, 120);
  return new HttpsError('aborted', `The draw could not be made (${cause}).`, { reason: 'transaction', cause });
}

