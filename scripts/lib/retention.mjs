/**
 * retention.mjs — how far back the daily boards are kept, and the arithmetic
 * that decides it.
 *
 * ── WHY ─────────────────────────────────────────────────────────────────────
 *
 * "For all standings and like record keeping, only keep up to the last 30
 * days, so we do not have to back up everything all the time."
 *
 * Every one of these collections grows by one document per player per day and
 * is never read again after a day or two: the leaderboard screen walks
 * backwards a day at a time and the placement settler bounds itself to a
 * player's last fourteen unsettled days. The backup copies all of it, every
 * night, for ever.
 *
 * ── WHY THE NUMBERS ARE IN A FILE OF THEIR OWN ──────────────────────────────
 *
 * Because this DELETES THINGS, and a delete is the one operation in this
 * project with no undo short of restoring a backup. Everything that decides
 * what goes is pure and tested here — the cutoff, which collections are in
 * scope, and the refusals — so the script that talks to Firestore has no
 * judgement left in it.
 */

/** How much is kept. The request, and also comfortably more than anything
 *  reads: the placement catch-up bounds itself to 14 days. */
export const KEEP_DAYS = 30;

/**
 * The collections that are pruned, and the field holding their day.
 *
 * ── WHAT IS DELIBERATELY NOT HERE, AND WHY ──────────────────────────────────
 *
 * This list is an allow-list, not a pattern, because the dangerous version of
 * this script is the one that works out for itself what looks old.
 *
 *   users, turtles, bases      a player's whole account. Never.
 *   coinLog                    the ledger the coin tracker audits balances
 *                              against; pruning it would make an old
 *                              discrepancy unexplainable rather than small.
 *   dailyRacerBests            all-time personal bests, not a day's board.
 *                              The name is one letter from a pruned
 *                              collection, which is exactly why it is named
 *                              here rather than left to a glob.
 *   funStreaks                 a forever record, by design.
 *
 * Each entry's field is a `YYYY-MM-DD` string — the daily boards store the
 * day, the weekly one stores its Monday — so one cutoff serves all four and
 * the comparison is a single-field inequality that rides the automatic index.
 */
export const PRUNED = [
  { collection: 'dailyGolfScores', field: 'date' },
  { collection: 'dailyRacerTimes', field: 'date' },
  { collection: 'dailyWordHuntScores', field: 'date' },
  // Weeks, keyed on the Monday. A week whose Monday is inside the window is
  // kept whole, so the last 30 days are always completely covered.
  { collection: 'weeklyGolfScores', field: 'week' },
];

/**
 * The oldest day that survives: anything strictly before this goes.
 *
 * `now` is taken as an argument so the boundary can be checked exactly rather
 * than by waiting a month, and so a run cannot be made to delete more by a
 * machine whose clock is wrong — see `refuseCutoff`.
 */
export function cutoffDay(now = new Date(), keepDays = KEEP_DAYS) {
  // '' rather than a throw for a keepDays that is not a number: the caller
  // computes the cutoff and then asks refuseCutoff about it, and a clear
  // refusal naming the bad input is worth more than "Invalid time value"
  // from inside a date library.
  if (!Number.isInteger(keepDays)) return '';
  const d = new Date(Date.UTC(
    now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(),
  ));
  d.setUTCDate(d.getUTCDate() - keepDays);
  return d.toISOString().slice(0, 10);
}

/**
 * Why this cutoff must not be used, or null when it is fine.
 *
 * ── THE GUARD IS THE POINT OF THE WHOLE FILE ────────────────────────────────
 *
 * A cutoff is a date that decides what is destroyed. The ways it goes wrong
 * are not exotic: a runner with a wrong clock, a `keepDays` read from an
 * environment variable that arrived empty and became NaN, a future date from
 * a timezone mistake. Each of those deletes everything, quietly, and the
 * first anybody hears is a leaderboard with nothing in it.
 *
 * So the cutoff is checked against the day it was computed from before a
 * single document is read.
 */
export function refuseCutoff(cutoff, now = new Date(), keepDays = KEEP_DAYS) {
  // keepDays FIRST, because a bad one is what produced the bad cutoff: told
  // about the date instead, somebody goes looking at the clock rather than at
  // the empty environment variable that actually caused it.
  if (!Number.isInteger(keepDays) || keepDays < 7) {
    return `keepDays must be a whole number of at least 7, got ${keepDays}`;
  }
  if (typeof cutoff !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(cutoff)) {
    return `cutoff is not a YYYY-MM-DD day: ${JSON.stringify(cutoff)}`;
  }
  const today = now.toISOString().slice(0, 10);
  if (cutoff >= today) {
    return `cutoff ${cutoff} is not in the past (today is ${today})`;
  }
  // And it has to be about as far back as it claims. Catches the arithmetic
  // going wrong in a way that still produces a valid-looking past date.
  if (cutoff !== cutoffDay(now, keepDays)) {
    return `cutoff ${cutoff} does not match ${keepDays} days before ${today}`;
  }
  return null;
}

/**
 * Of the rows read, the ones that go.
 *
 * Re-checked here rather than trusted from the query, because the query is
 * the thing most likely to be edited later: a `<=` typed for a `<`, or a
 * field renamed, would otherwise take a day nobody meant. A row with no day
 * on it at all is KEPT — an unreadable record is not evidence that it is old.
 */
export function prunable(rows, cutoff, field) {
  return (rows || []).filter((r) => {
    const day = r?.[field];
    return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && day < cutoff;
  });
}
