/**
 * placementLedger.js — the daily ceiling on what placements can pay out.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * A placement prize is payable exactly once because the write that pays it
 * moves a WATERMARK forward on the player's own document, and firestore.rules
 * refuses a watermark that does not strictly advance. Daily Golf, Weekly Golf,
 * the Daily Racer, Word Hunt and the golf tournament all rest on that, and the
 * tournament's number is 260,000 a write.
 *
 * The check was `after > before` on a string, with nothing anywhere saying
 * what kind of string. "2026-08-23a" is greater than "2026-08-23". So is
 * "2026-08-23aa", for as long as anybody cares to keep typing: the same day's
 * prize, paid again on every write, without limit.
 *
 * The rule now requires the mark to be a real YYYY-MM-DD no later than the
 * SERVER's today, which makes the set of values it can take the calendar and
 * nothing else. That bounds the SHAPE. It does not bound the RATE — a
 * watermark can still be walked forward one real day at a time — and this is
 * the other half: a running daily total that many writes cannot climb past,
 * exactly the shape gamblingLedger.js already uses against exactly the same
 * failure.
 *
 * ── WHAT MAKES IT HOLD ──────────────────────────────────────────────────────
 *
 * The day number comes from `request.time` inside the rule — server time,
 * which no client can set. A ledger whose reset the writer chooses is not a
 * ledger. It is the same UTC day number the gambling ledger uses, reused
 * rather than copied, and for the same reason: this is an abuse bound, not a
 * daily bonus, so it does not have to agree with anybody's midnight — only to
 * advance exactly once every 24 hours.
 *
 * It is deliberately a SEPARATE pair of fields from `gambDay`/`gambNet`.
 * Placements are not gambling, and folding them into that ledger would report
 * every honest winner as a discrepancy on the Coin Tracker, whose whole value
 * is that a clean result means something.
 */
import { gambDayNumber } from './gamblingLedger';

/**
 * Mirrors dailyPlacementCap() in firestore.rules — they must agree to the
 * digit or settlements are silently refused, inside the `catch` every settle
 * path is wrapped in, and players simply stop being paid with nothing on any
 * screen to say why.
 *
 * It has to clear the worst HONEST catch-up, which is somebody returning after
 * a long gap and settling everything at once: 14 daily golf days (70,000) plus
 * 8 weekly (160,000) plus 14 racer (70,000) plus 14 Word Hunt (70,000), plus a
 * tournament at up to 260,000. A million clears that with room, and is the
 * same figure the casino games already live under.
 */
export const DAILY_PLACEMENT_CAP = 1000000;

/**
 * The two ledger fields to merge into a placement write.
 *
 * `data` is the user document as it was READ — the rule wants
 * `plNet == prior + coins`, where prior is only carried over when the stored
 * day is still today. Pass the snapshot from the same transaction (or the same
 * getDoc) that the payout was computed from, so the two cannot disagree.
 *
 * Written absolutely rather than with increment() because every caller already
 * holds the document it read: a placement settle is a read-compute-write, not
 * a blind bump, and the transaction (or the watermark itself) is what makes it
 * safe against a race.
 *
 * ALWAYS WRITE THESE, EVEN FOR A ZERO PAYOUT. The rule checks the ledger on
 * every branch that carries a watermark, so a settle that pays nothing still
 * has to say so — omitting them turns a harmless no-op write into a refusal.
 */
export function placementLedgerFields(data, coins) {
  const today = gambDayNumber();
  const prior = data?.plDay === today ? (data.plNet || 0) : 0;
  return { plDay: today, plNet: prior + (coins || 0) };
}
