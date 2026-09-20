/**
 * gambDay.js — which UTC day a gambling write belongs to. Pure, and its own
 * file for a reason the budget found.
 *
 * ── WHY THIS IS NOT IN gamblingLedger.js ────────────────────────────────────
 *
 * It was, and one pure function dragged the whole settlement module — the
 * Firestore writes, the retry, the refusal report, 9.7kB of it — into the
 * ENTRY CHUNK on every phone. Not because anybody opened a casino: coinLog.js
 * and placementLedger.js are on the home screen's path and each wanted
 * `gambDayNumber` and nothing else. `node scripts/perf-budget.mjs` is what
 * said so, when a 0.1kB change to the ledger put the first load over budget
 * and the report named the file rather than the number.
 *
 * Same shape as the mistakes CLAUDE.md already records under "know what a
 * change costs a phone": a tiny import that carries a large module behind it.
 * Anything here must stay pure — no firebase, no db, nothing that writes.
 */

/**
 * The UTC day as one number, exactly as gambDay() computes it in
 * firestore.rules. These two must agree to the digit: if they drift, every
 * casino settlement is refused and the games silently stop paying.
 *
 * Firestore's timestamp.month() is 1-based; JavaScript's getUTCMonth() is not,
 * which is the whole reason for the +1 and for the test that pins it.
 */
export function gambDayNumber(now = new Date()) {
  return now.getUTCFullYear() * 10000 + (now.getUTCMonth() + 1) * 100 + now.getUTCDate();
}

/** How far either side of midnight the other day is worth trying. */
export const DAY_EDGE_MS = 30 * 60 * 1000;

/**
 * ── THE DAY COMES FROM THE PHONE'S CLOCK, AND THE RULE'S FROM THE SERVER'S ──
 *
 * The two functions agree to the digit, and they still disagreed in the wild:
 * "slots stake refused: Missing or insufficient permissions", one player,
 * 2026-09-20 at 00:03 UTC - three minutes past a UTC midnight. A device clock
 * a few minutes off is ordinary, and while it sits on the far side of
 * midnight from the server EVERY casino write is refused, because the rule
 * asks `after.gambDay == gambDay()` against its own `request.time`. The error
 * log throttles one line per ten minutes per message, so a several-minute
 * outage shows up as the single report it did.
 *
 * The client cannot know the server's day, but it does know there are only
 * ever TWO candidates, and only near midnight. So a refused write is retried
 * on the other one. Half an hour of tolerance either side is far more skew
 * than a phone has and still a narrow enough window that no write away from
 * midnight ever takes the extra attempt.
 *
 * @returns the other candidate day number, or null when midnight is not near.
 */
export function adjacentGambDay(now = new Date()) {
  const msIntoDay = ((now.getUTCHours() * 60 + now.getUTCMinutes()) * 60
    + now.getUTCSeconds()) * 1000 + now.getUTCMilliseconds();
  const DAY = 24 * 60 * 60 * 1000;
  // Just after midnight here: the server may still be on yesterday.
  if (msIntoDay < DAY_EDGE_MS) return gambDayNumber(new Date(now.getTime() - DAY));
  // Just before it: the server may already be on tomorrow.
  if (msIntoDay >= DAY - DAY_EDGE_MS) return gambDayNumber(new Date(now.getTime() + DAY));
  return null;
}
