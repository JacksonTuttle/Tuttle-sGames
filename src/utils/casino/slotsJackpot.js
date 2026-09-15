/**
 * slotsJackpot.js — the shared, ever-growing progressive Jackpot pot for
 * Tuttle Slot Time. One global doc (slotsJackpot/state) everyone reads and
 * (lazily) grows, mirroring the "whoever opens the app first catches it up"
 * pattern used for daily placement settlements — no Cloud Function needed.
 *
 * Mini/Minor/Major are flat, fixed amounts (see JACKPOT_TIER_AMOUNTS in
 * gameLogic.js) settled straight onto the winner's coins by this phone, under
 * the daily gambling ledger — see settleSlotsJackpotWin below.
 *
 * ── THE GRAND TIER IS THE SERVER'S, NOT THIS PHONE'S ────────────────────────
 *
 * It used to be settled here too: the phone saw five diamonds, fetched the
 * pot, and wrote itself the pot's amount with the pot reset in the same batch.
 * The rule matched the payout against the live pot and bounded it to one a
 * day — which is to say that any player who WROTE "five diamonds" was paid
 * the pot once a day, and the rule could not tell that write from a real one,
 * because both are a browser saying so. The security sweep of 2026-09-14
 * left exactly that finding open, and the daily gambling ledger cannot close
 * it: the pot climbs to 25,000,000 and the ledger caps a day at 1,000,000.
 *
 * So the grand tier is drawn by the rollSlotsJackpot Cloud Function, once
 * per PAID spin (placeSlotsBet takes the stake first; the function refuses a
 * roll with no fresh stake). It pays with the Admin SDK, resets the pot in the
 * same transaction, and tells this phone whether it hit. The rules no longer
 * accept a grand win or a pot reset from a client at all. rollSlotsJackpot()
 * below is the call; SlotsGame paints the five diamonds on a hit.
 */
import { doc, getDoc, setDoc, updateDoc, writeBatch, increment, serverTimestamp, onSnapshot } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db } from '../../firebase';
import { todayDateStr } from '../golf/dailyGolf';
import { logCoins } from '../economy/coinLog';
import { gambDayNumber } from '../economy/gamblingLedger';
import { logClientError } from '../errorLog';

export const JACKPOT_BASE = 1000000;
/**
 * What the pot gains on a day somebody plays.
 *
 * THE RULE HARDCODES THIS NUMBER. Firestore rules cannot import, so
 * `isValidJackpotGrowth` in firestore.rules carries its own copy of 150000 and
 * demands the new amount be EXACTLY the old one plus it. A change here without
 * a matching change there is refused on every growth write, for ever, silently
 * — the write lives inside a catch — and the pot freezes at whatever it
 * happened to be. gameLogic.test.js reads the rules file and fails the build if
 * the two drift.
 */
export const JACKPOT_GROWTH_PER_DAY = 150000;
export const JACKPOT_CAP = 25000000;

/** How long to wait before a refused jackpot payout is tried again. Longer than
 *  the rule's own one-second cooldown on slotsJackpotWonAt, which is the
 *  refusal this exists to ride out. */
export const JACKPOT_RETRY_MS = 1400;

const JACKPOT_DOC = () => doc(db, 'slotsJackpot', 'state');

// Per-win-tier stat field on users/{uid} — bumped by settleSlotsJackpotWin.
// The grand tier's counter (slotsGrandWins) is written by the server only.
const TIER_STAT_FIELD = { mini: 'slotsMiniWins', minor: 'slotsMinorWins', major: 'slotsMajorWins' };

/** The functions live in one region; getFunctions() would otherwise guess. */
const REGION = 'us-central1';

/**
 * Ask the server to draw the grand jackpot for the spin whose stake was just
 * placed. Resolves to `{ tier: 'jackpot', amount }` on a hit and null on a
 * miss — and null on ANY failure, because this is called from a spin that is
 * already turning and a rejection here would be an unhandled one.
 *
 * A failure is not silent, though. A stake that was paid and never rolled is
 * a chance at the pot the player bought and did not get, so it is reported
 * under its own label; errorLog's flood guard (one per fingerprint per ten
 * minutes) keeps a dead function from filing a fault per spin. The one thing
 * NOT reported is 'failed-precondition' with reason 'no-stake': that is the
 * server saying the stake write never landed, which placeSlotsBet has already
 * reported as a refused stake.
 *
 * `force` is the admin's 5-diamond test button; the server checks the email.
 */
export async function rollSlotsJackpot({ force = false } = {}) {
  const call = httpsCallable(getFunctions(app, REGION), 'rollSlotsJackpot');
  const payload = force ? { force: true } : {};
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await call(payload);
      const data = res?.data;
      if (data?.grand && data.amount > 0) return { tier: 'jackpot', amount: data.amount };
      return null;
    } catch (e) {
      if (e?.details?.reason === 'no-stake') return null;
      // ONE RETRY on a transient answer. The log had three "INTERNAL ·
      // slots-roll" faults in a day, one per build, each a paid stake with no
      // draw made for it. A draw that failed wrote nothing, so the stake is
      // still unrolled and a second draw is the same draw, not an extra one;
      // and the reels are still turning, so there is time for it. The
      // function now names the cause in `details` (see asCallableError), and
      // if the retry fails too that cause is what gets logged.
      if (attempt === 0 && RETRY_CODES.has(e?.code)) {
        await new Promise(r => setTimeout(r, RETRY_AFTER_MS));
        continue;
      }
      logClientError({ error: describeRollFailure(e), where: 'slots-roll' });
      return null;
    }
  }
}

/** The answers worth one more try: the function was reached and could not
 *  finish, not a refusal. */
const RETRY_CODES = new Set(['functions/aborted', 'functions/internal', 'functions/unavailable', 'functions/deadline-exceeded']);
const RETRY_AFTER_MS = 700;

/** The callable's error as a log line that says WHICH failure: the code, the
 *  message, and the cause the function attached. "INTERNAL" on its own was
 *  the whole message before, three times over. */
export function describeRollFailure(e) {
  const cause = e?.details?.cause ? ` (${e.details.cause})` : '';
  return new Error(`${e?.code || 'error'}: ${e?.message || ''}${cause}`.slice(0, 200));
}

/** Live subscription to the current pot amount (defaults to the base if the
 *  doc hasn't been seeded yet — growSlotsJackpotIfNeeded() creates it). */
export function listenSlotsJackpot(callback) {
  return onSnapshot(JACKPOT_DOC(),
    snap => callback(snap.exists() ? (snap.data().amount ?? JACKPOT_BASE) : JACKPOT_BASE),
    () => callback(JACKPOT_BASE));
}

/** One-shot fetch of the current pot amount — used right before resolving a
 *  Jackpot-tier win, so the payout matches what's actually live. */
export async function fetchSlotsJackpot() {
  try {
    const snap = await getDoc(JACKPOT_DOC());
    return snap.exists() ? (snap.data().amount ?? JACKPOT_BASE) : JACKPOT_BASE;
  } catch { return JACKPOT_BASE; }
}

/** Lazily catches the pot up by however many days it missed since it last
 *  grew (capped at JACKPOT_CAP), same "no-op unless behind" shape as the
 *  daily placement settlements. Called once when the Slots screen mounts —
 *  cheap and safe to call repeatedly since it's a no-op once caught up. */
export async function growSlotsJackpotIfNeeded() {
  const today = todayDateStr();
  try {
    const snap = await getDoc(JACKPOT_DOC());
    if (!snap.exists()) {
      await setDoc(JACKPOT_DOC(), { amount: JACKPOT_BASE, lastGrowthDate: today });
      return;
    }
    const data = snap.data();
    const amount = data.amount ?? JACKPOT_BASE;

    // A POT LEFT BELOW THE BASE IS LIFTED TO IT AT ONCE.
    //
    // Raising JACKPOT_BASE does nothing to a pot that is already live: the
    // growth below only ever adds to whatever is stored, so a pot sitting at
    // 450,000 when the base became a million would have crept up to it over
    // several days and the new floor would have been a fiction until it got
    // there. This is the only case that ignores the date, and it can: the rule
    // permits setting the pot to exactly the base at any time (it is how the
    // reset after a win works), so no admin and no rule change is needed, and
    // the first player to open Slots fixes it for everybody.
    if (amount < JACKPOT_BASE) {
      await updateDoc(JACKPOT_DOC(), { amount: JACKPOT_BASE, lastGrowthDate: today });
      return;
    }

    const lastDate = data.lastGrowthDate || today;
    if (lastDate >= today) return; // already grown today

    // ── ONE DAY'S GROWTH, NOT A CATCH-UP FOR EVERY DAY MISSED ────────────────
    //
    // This used to multiply by however many days had passed since the stored
    // date. That number came from a date string on a document EVERY PLAYER MAY
    // WRITE, and the rule bounding it asked only that the step be a multiple of
    // 25,000 and the date be lexically bigger — so "I last grew in 1970" was a
    // legal claim, and one write could take the pot from its base to its
    // 25,000,000 ceiling. Winning it immediately afterwards was then a
    // perfectly honest write, because the payout really did match the live pot.
    //
    // The rule now pins `lastGrowthDate` to the server's own day, which means
    // the pot can move at most once per day however many writes arrive — and
    // once that is true, a fixed step is all that is needed and the whole
    // catch-up arithmetic (the part that was forgeable) has nothing left to do.
    //
    // THE TRADE, PLAINLY: a stretch where nobody opens Slots no longer accrues.
    // The pot gains 150,000 on each day somebody plays rather than for each day
    // on the calendar.
    const nextAmount = Math.min(JACKPOT_CAP, amount + JACKPOT_GROWTH_PER_DAY);
    // Already at the cap — nothing to write (next call recomputes the same
    // no-op harmlessly; the amount-must-increase rule wouldn't allow a
    // lastGrowthDate-only bump anyway).
    if (nextAmount === amount) return;
    await updateDoc(JACKPOT_DOC(), { amount: nextAmount, lastGrowthDate: today });
  } catch { /* best-effort — next player to open Slots will catch it up */ }
}

/** Settles a Mini/Minor/Major win: credits the coins, stamps the rate-limit
 *  timestamp, bumps that tier's win counter, all under the daily gambling
 *  ledger. `amount` must be the exact value resolveJackpotTier() returned.
 *
 *  THE GRAND TIER IS REFUSED HERE ON PURPOSE. It is paid by the server (see
 *  the header); a client write of it is exactly the hole that was closed, and
 *  the rules deny it, so a call for 'jackpot' writes nothing rather than
 *  filing a refused-payout fault for a payout that was never this phone's to
 *  make. */
export async function settleSlotsJackpotWin(uid, tier, amount) {
  if (!uid || !tier || !amount) return;
  if (!TIER_STAT_FIELD[tier]) return;

  // ── BUILT FRESH EACH ATTEMPT, INCLUDING THE LEDGER READ ──────────────────
  //
  // A WriteBatch can be committed exactly once, so a retry needs its own. The
  // serverTimestamp() sentinels are rebuilt with it, and that is the point:
  // one of the refusals being waited out is a comparison against request.time.
  //
  // THE READ IS INSIDE HERE, AND THAT IS THE FIX. It used to sit above, once,
  // so both attempts wrote the same `gambNet` — which meant a retry could only
  // ever ride out the cooldown. Anything that made the FIRST attempt's number
  // stale made the second attempt stale in exactly the same way, and the
  // player lost the jackpot with `where: slots-jackpot` in the log. See below.
  const commit = async () => {
    // ── THE DAILY GAMBLING LEDGER, WHICH THIS PATH USED TO SKIP ─────────────
    //
    // Every other casino payout in the app is on it. These two were not, and a
    // one-second cooldown is not a bound: the same write repeated on a timer
    // paid the Major tier 14,000 a second, and the grand tier the pot's whole
    // amount a second — against an untouched pot, because nothing required the
    // reset and nothing marked a win as spent.
    //
    // Read before the write for the same reason gamblingLedger.js does it: the
    // rule wants `gambNet` to land on exactly the day's prior net plus this
    // payout, and on a fresh day the net is written absolutely rather than
    // incremented so a rolled-over day cannot inherit yesterday's total.
    const today = gambDayNumber();
    let sameDay = false;
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      sameDay = snap.exists() && snap.data().gambDay === today;
    } catch { /* unread — treat as a fresh day and write the net absolutely */ }

    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      coins: increment(amount),
      slotsJackpotWonAt: serverTimestamp(),
      [TIER_STAT_FIELD[tier]]: increment(1),
      // ── increment(), NOT priorNet + amount ────────────────────────────────
      //
      // THE FAULT THIS COMES FROM. SlotsGame fires settleSlotsSpin() and this
      // function back to back and awaits NEITHER, so two writes to users/{uid}
      // are in the air at once and both move `gambNet`. settleGamblingRound
      // increments; this one read the net first and wrote the sum absolutely.
      // Whichever landed second lost the other's delta, and the rule's
      // `after.gambNet == before.gambNet + dCoins` refused it — so a player who
      // had genuinely hit a tier was not paid, twice in twenty minutes, which
      // is what issue #19 is. The spin's delta is a LOSS on most jackpot spins
      // (the tier pays through this path, not through the spin), so the number
      // written was too big by exactly the bet and the refusal was reliable
      // rather than occasional.
      //
      // An increment is order-independent: the server adds it to whatever is
      // stored at the moment the write lands, so the two settlements commute
      // and neither has to know about the other.
      gambDay: today,
      gambNet: sameDay ? increment(amount) : amount,
    });
    return batch.commit();
  };

  // ── THIS WAS ONE UNGUARDED await, ON A PAYOUT ───────────────────────────
  //
  // `await batch.commit()` with nothing around it, called WITHOUT await from
  // both of its call sites in SlotsGame. So a refused commit rejected a
  // promise nobody was holding: an unhandledrejection, which reached the error
  // log as `where: promise` on /slots/table carrying the message every denied
  // write in this app shares — and the player was simply not paid for a
  // jackpot they had won.
  //
  // The refusal is usually legitimate and temporary. isValidJackpotFixedTierWin
  // requires request.time > prevAt + 1s, and free spins can land two tiers
  // inside the same second; the second is refused for being quick, not for
  // being wrong. That is why the wait below is longer than the rule's second
  // rather than an arbitrary pause.
  try {
    await commit();
  } catch {
    await new Promise(r => setTimeout(r, JACKPOT_RETRY_MS));
    try {
      await commit();
    } catch (e) {
      // A jackpot that could not be paid is exactly what must not be
      // swallowed. Reported under its own label so the log says WHICH write
      // failed — and this never rejects, so it can go on being called without
      // await from a click handler.
      logClientError({ error: e, where: 'slots-jackpot' });
      return;
    }
  }
  // Its own source rather than folded into Slots, because the STAKE is
  // different — a tier is won off a spin that was already logged. It moves the
  // daily gambling ledger, so 'jackpotTier' is on LEDGER_SOURCES; the grand
  // tier's line is written by the server under 'jackpot', which is off it —
  // reconcile() compares the ledger against the lines, and one source covering
  // both halves would flag every grand winner as a discrepancy. See
  // COIN_SOURCES.
  logCoins({ uid, source: 'jackpotTier', amount, detail: `${tier} jackpot` });
}
