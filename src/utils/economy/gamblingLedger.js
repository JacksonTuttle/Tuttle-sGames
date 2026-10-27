/**
 * gamblingLedger.js — the daily ceiling on what the casino games can pay out.
 *
 * WHY THIS EXISTS
 * Craps, Roulette and Slots each settle a whole round as one net coin delta,
 * because replaying their payout tables inside a security rule isn't
 * practical. For a long time the rule bounded that delta against the player's
 * own balance: "a win can't exceed N times what you're holding". That bounds
 * ONE write and nothing else — every win raises the balance, so the next
 * allowed win is larger again. At the Slots multiplier it compounded from 100
 * coins past a billion in three writes, one per second.
 *
 * A daily ceiling cannot be compounded past. However many writes are sent, and
 * however fast, the day's total gain stops at DAILY_GAMBLING_CAP.
 *
 * WHAT MAKES IT HOLD
 * The day is `gambDay`, and the rule computes it from `request.time` — server
 * time, which no client can set. A ledger whose reset the writer chooses is
 * not a ledger, so the write must name today's day number and no other. It is
 * UTC rather than Central on purpose: this is an abuse bound, not a daily
 * bonus, so it does not have to agree with the player's midnight — it only has
 * to advance exactly once every 24 hours.
 *
 * `gambNet` is the running NET, so losses pull it back down. An honest session
 * that wins and loses in turn hovers near zero and never approaches the cap;
 * only a stream of pure gains climbs toward it.
 */
import { doc, getDoc, updateDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '../../firebase';
import { logClientError } from '../errorLog';
import { stampMs } from '../social/chatRead';
import { gambDayNumber, adjacentGambDay } from './gambDay';

/** Mirrors dailyGamblingCap() in firestore.rules. 40x the whole rest of the
 *  game's daily earn cap — no honest session comes near it. */
export const DAILY_GAMBLING_CAP = 1000000;

/** Mirrors the one-second cooldown in isValidGamblingRoll. Only used to work
 *  out what refused a write, never to decide whether to send one - the rule
 *  measures it on server time, which is the point of it. */
const RATE_LIMIT_MS = 1000;

/**
 * The UTC day, and the day either side of it. Both live in gambDay.js - a
 * pure file, because coinLog and placementLedger want the day and are on the
 * home screen's path, and importing it from here put this whole module in
 * every phone's first load. Re-exported so casino callers keep one import.
 */
export { gambDayNumber, adjacentGambDay, DAY_EDGE_MS } from './gambDay';

/**
 * A payout that could not be written, said out loud.
 *
 * ── WHY THIS FUNCTION EXISTS ────────────────────────────────────────────────
 *
 * The catch below used to hold one comment — "best-effort, the round just
 * isn't recorded" — and that is exactly what it did: a refused settlement left
 * no trace. No log line, nothing on screen, nothing in the coin ledger.
 * The player watched the machine say +400 and their balance not move, and
 * there was no way — from the app, from an admin panel, or from the source —
 * to find out why, because "why" was never written down.
 *
 * This is the same hole settleSlotsJackpotWin already closed for the jackpot
 * ("a jackpot that could not be paid is exactly what must not be swallowed"),
 * left open on the path that every ordinary spin, roll and wheel goes through.
 *
 * ── THE MESSAGE IS DELIBERATELY THE SAME EVERY TIME ─────────────────────────
 *
 * errorLog throttles on a fingerprint of the message, so one line lands per
 * ten minutes per distinct message. Putting the delta or the running net in
 * here would make every refused spin a NEW fingerprint — thousands of
 * documents from a player on a broken connection, which is the flood the
 * logger's own header calls worse than having no logger at all. So the
 * numbers are turned into a CAUSE and the cause goes in the message.
 *
 * The cap is worth naming on its own because it is the one refusal that is
 * working as designed: a player who has won DAILY_GAMBLING_CAP today stops
 * being paid for the rest of the UTC day while their LOSSES still apply,
 * which from the machine looks exactly like the payout being broken.
 *
 * ── AND THE CAP WAS THE ONLY CAUSE IT COULD NAME, WHICH WAS NOT ENOUGH ──────
 *
 * "roulette payout refused: Missing or insufficient permissions", 2026-09-29,
 * one player, and that is the WHOLE of what the log could say. Four different
 * clauses can refuse a settlement and the message distinguished exactly one
 * of them, so the fault sat open as an unanswerable report: somebody won and
 * was not paid, and nothing anywhere said which bound had done it. Working it
 * out took reproducing all four against the emulator by hand.
 *
 * `likelyCause` is that answer, worked out from numbers this function already
 * holds. It is a GUESS and says so — the rule's verdict never comes back, so
 * all the client can do is check the same bounds against its own last read —
 * but a guess that names one of four clauses is the difference between a
 * report somebody can act on and a line that only proves something broke.
 *
 * It stays a FIXED SET OF SENTENCES for the reason the section above gives:
 * errorLog throttles on a fingerprint of the message, so a delta or a balance
 * in here would make every refused spin a new fault document. Five possible
 * strings, however many spins.
 */
export function likelyCause(delta, priorNet, bal, prevAtMs) {
  if (priorNet !== null && priorNet + delta > DAILY_GAMBLING_CAP) {
    return ' (daily gambling ledger at its cap)';
  }
  /**
   * How long ago the last settlement of THIS game was — and the one number
   * here that is not measured on one clock.
   *
   * ── THE REPORT THAT MADE THIS NECESSARY ───────────────────────────────────
   *
   * "slots stake refused (a second settlement inside the one-second rate
   * limit): Missing or insufficient permissions." — once, one person,
   * 2026-10-19, build 2.141.0.0.
   *
   * That cause cannot be true, and the slots screen is what proves it.
   * `slotsBetAt` moves ONLY when a stake is taken, a stake is taken only at
   * the top of a paid spin, and a paid spin cannot start until the reels from
   * the last one have stopped: FIRST_STOP_MS + 4 x STOP_STAGGER_MS + 250 =
   * 2,850ms, before the 700ms auto-play adds its own pause. There is no tap,
   * no auto-play and no bonus path that can put two stakes inside one second.
   *
   * So the sentence was wrong, and the reason is the subtraction. `prevAtMs`
   * is a SERVER stamp and `Date.now()` is the PHONE's clock. A phone running
   * a few seconds behind the server — which this file already knows happens,
   * because adjacentGambDay exists for exactly that — makes the difference
   * NEGATIVE, and negative is less than a second, so the rate-limit branch
   * claimed every refusal on that device whatever had really caused it. It
   * then shadowed the two causes below, which are the ones that can actually
   * refuse a stake.
   *
   * Hence both halves: a gap must be genuinely inside the window to count,
   * and a device far enough behind the server to break the test gets told so,
   * because a clock that far out is itself a cause — gambDay is computed from
   * it, and a day that disagrees with the server's fails gambleLedgerOk.
   */
  const sinceLast = prevAtMs === null ? null : Date.now() - prevAtMs;
  if (sinceLast !== null && sinceLast <= -RATE_LIMIT_MS) {
    return ' (this device\'s clock is behind the server\'s)';
  }
  // The rate limit: one settlement per second, measured on the server's clock
  // against the stamp already on the document. A second spin inside that
  // window is the other thing that refuses a perfectly ordinary win.
  if (sinceLast !== null && sinceLast >= 0 && sinceLast < RATE_LIMIT_MS) {
    return ' (a second settlement inside the one-second rate limit)';
  }
  // A loss bigger than the balance it is measured against — the stale-funds
  // case useTableFunds exists for, and the only bound a negative delta can
  // break. See the note at the top of that hook.
  if (delta < 0 && bal !== null && -delta > bal + 10) {
    return ' (staked more than the balance the rule measured it against)';
  }
  // A win out of all proportion to what was at stake. Craps and roulette have
  // no absolute ceiling any more (see isValidGamblingRoll), so reaching this
  // means the balance-scaled bound, which takes a stake far above the balance.
  if (delta > 0 && bal !== null && delta > bal * 10 + 5000) {
    return ' (a win far larger than the balance at stake could pay)';
  }
  /**
   * NOTHING THE PHONE CAN SEE EXPLAINS IT, and saying so is worth a sentence.
   *
   * This used to be the empty string, which made "every bound looked fine" and
   * "we have not worked out how to tell" read identically in the log — and the
   * first of those is a finding. A write whose every client-visible bound held
   * was refused by something the client cannot model, and since 2026-09-13
   * there is an obvious candidate: App Check is ENFORCED on Cloud Firestore,
   * and a request with a missing, stale or rejected token is refused with this
   * same "Missing or insufficient permissions." before any rule is consulted.
   * A stale tab, a token refresh that lost a race, a script blocker. One
   * refusal, one person, no bound broken, is what that looks like.
   *
   * Deliberately hedged. It is still a guess — the rule's verdict never comes
   * back — and the other possibility is a clause this function does not model
   * (the key-set check, or a balance the read could not fetch, which leaves
   * `bal` null and the two tests above silent).
   */
  return ' (no bound this device can check was broken)';
}

function reportRefusedSettlement(atField, delta, seen, error) {
  // 'slotsLastSpinAt' -> 'slots', 'crapsLastRollAt' -> 'craps', and the slots
  // stake's own stamp 'slotsBetAt' -> 'slots'. The field is the only thing
  // here that knows which game asked.
  const game = String(atField).replace(/(Last|Bet).*$/, '');
  logClientError({
    error: new Error(`${game} ${delta < 0 ? 'stake' : 'payout'} refused`
      + likelyCause(delta, seen.priorNet, seen.balance, seen.prevAtMs)
      + `: ${error?.message || error}`),
    where: 'casino-payout',
  });
}

/**
 * Settle one round: the net coin delta, the game's own rate-limit stamp, and
 * the day's ledger, in a single write.
 *
 * The read first is only to learn whether the ledger is already open for
 * today. On a new day the net is written absolutely (it starts at this
 * delta); within a day it is incremented, which keeps concurrent settlements
 * from clobbering each other. The one retry covers the narrow case where the
 * day turned over — or another write landed — between the read and the write;
 * without it, that spin's payout would simply be lost.
 *
 * Returns whether the coins actually moved, so a caller can tell the player
 * rather than leaving them to notice. It never throws: these are called from
 * click handlers and animation callbacks that do not await, and an unguarded
 * rejection on a payout path is how the jackpot used to go missing.
 *
 * `extra` rides along in the same write. The one user is the slots stake,
 * which carries `slotsLastBet` beside its debit so the rule can tie the bet
 * the server will roll at to the coins that actually left — see
 * placeSlotsBet in casino/slots.js.
 */
export async function settleGamblingRound(uid, delta, atField, extra = {}) {
  if (!uid || !delta) return true;   // nothing to move is not a failure
  const ref = doc(db, 'users', uid);
  /**
   * What the last read saw of the three numbers every bound is measured
   * against. A refusal is worth far more with them than without: between
   * them they tell the four clauses apart, which is the whole of
   * likelyCause. `null` means the read itself failed, and each cause checks
   * for that rather than guessing its bound was clear.
   */
  const seen = { priorNet: null, balance: null, prevAtMs: null };

  const attempt = async (day) => {
    const today = day ?? gambDayNumber();
    let sameDay = false;
    try {
      const snap = await getDoc(ref);
      const data = snap.exists() ? snap.data() : null;
      sameDay = data?.gambDay === today;
      seen.priorNet = sameDay ? (data.gambNet || 0) : 0;
      seen.balance = typeof data?.coins === 'number' ? data.coins : null;
      seen.prevAtMs = stampMs(data?.[atField]);
    } catch { /* unread — treat as a fresh day and write the net absolutely */ }
    await updateDoc(ref, {
      ...extra,
      coins: increment(delta),
      [atField]: serverTimestamp(),
      gambDay: today,
      gambNet: sameDay ? increment(delta) : delta,
    });
  };

  // The refusal that is finally reported is the LAST one, not a fresh write
  // made to produce one: another attempt for the sake of the log would be a
  // fourth write in as many seconds, and the rate limit would answer it.
  let lastError = null;

  try {
    await attempt();
    return true;
  } catch (e) { lastError = e; }

  // The retry that has always been here: the day turning over between the
  // read and the write, and anything else that passes.
  try {
    await attempt();
    return true;
  } catch (e) { lastError = e; }

  // Near a UTC midnight, on the day the SERVER is on rather than the one this
  // device believes - see adjacentGambDay, where a phone whose clock is
  // minutes off has every casino write refused until it catches up.
  const otherDay = adjacentGambDay();
  if (otherDay != null) {
    try {
      await attempt(otherDay);
      return true;
    } catch (e) { lastError = e; }
  }

  reportRefusedSettlement(atField, delta, seen, lastError);
  return false;
}
