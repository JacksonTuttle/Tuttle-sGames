/**
 * dayKey.js — when a day ends in this app.
 *
 * ── WHY THIS IS ONE FILE NOW ────────────────────────────────────────────────
 *
 * The sentence that decides it —
 *
 *     new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })
 *
 * — was written out four separate times: as `todayDateStr` in dailyGolf.js, as
 * `bonusDateStr` in coins.js, as `todayKey` in tiger.js (whose own comment
 * says "matching every other daily reset in the game", which was a promise
 * nothing kept), and inline in challengeProgress.js.
 *
 * Four copies of a constant is untidy. Four copies of a BOUNDARY is a bug
 * waiting for the day somebody moves it, because they will move one or two.
 * The result is not a crash: the daily coin bonus rolls over at one instant,
 * the tiger's earnings budget at another, and every daily game score at a
 * third. A player claiming near midnight gets a bonus for "today" while
 * remainingToday() still thinks it is yesterday and pays nothing. Silent,
 * intermittent, and reproducible only inside a one-hour window.
 *
 * This is the same shape as the story format.js records about `num()` — eight
 * copies existed and they did not agree — and the reason seededRng.js was
 * pulled out of dailyGolf.js: a pure calculation should not have to import a
 * database to be reused.
 *
 * ── WHY THE OLD NAMES STAY WHERE THEY WERE ──────────────────────────────────
 *
 * Nothing that already imports `todayDateStr` from `golf/dailyGolf` changes
 * its import, and that is a rule rather than laziness. Six test files mock the
 * whole dailyGolf module to pin the clock:
 *
 *     vi.mock('../../utils/golf/dailyGolf', () => ({ todayDateStr: () => '…' }))
 *
 * Move a consumer to import from here instead and that mock silently stops
 * applying — the test keeps passing today against the real clock and starts
 * failing on some future date, for a reason nobody will connect to this
 * change. So dailyGolf, coins and tiger each keep their own exported name and
 * re-export it from here.
 */

/**
 * The zone the whole app's day is measured in.
 *
 * 'America/Chicago' rather than a fixed offset, so CST/CDT is handled by the
 * platform and a daily reset does not walk an hour twice a year.
 */
export const APP_TIME_ZONE = 'America/Chicago';

/**
 * Which day a given instant falls on, as YYYY-MM-DD.
 *
 * Takes a Date rather than assuming now, because two callers ask about a
 * timestamp rather than about the present: challengeProgress checks which day
 * a stored claim happened on, and the coin ledger reads a server stamp. Those
 * used to inline the expression precisely because `todayDateStr()` could not
 * answer them, which is how the fourth copy came to exist.
 *
 * 'en-CA' is the trick that makes this readable: it is the one common locale
 * whose short date format is already YYYY-MM-DD, so no reformatting is needed
 * and no part can be transposed on the way.
 */
export function dayKeyOf(date) {
  return date.toLocaleDateString('en-CA', { timeZone: APP_TIME_ZONE });
}

/** Today, in the app's day. Every daily reset in the game is this string. */
export function todayDateStr() {
  return dayKeyOf(new Date());
}

/**
 * Seconds until the next midnight in the app's day.
 *
 * Here rather than in coins.js because it is the same boundary asked from the
 * other side — "how long until the day rolls over" has to move whenever "which
 * day is it" moves, and those two living in different files is exactly how the
 * four copies above drifted apart in the first place.
 */
export function secondsUntilNextDay() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIME_ZONE, hour12: false,
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date());
  const get = t => Number(parts.find(p => p.type === t)?.value ?? 0);
  const elapsed = (get('hour') % 24) * 3600 + get('minute') * 60 + get('second');
  return 86400 - elapsed;
}
