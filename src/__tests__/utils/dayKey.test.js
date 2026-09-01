/**
 * dayKey.test.js — every daily reset in this app ends its day at one instant.
 *
 * ── THE BUG THIS PREVENTS ───────────────────────────────────────────────────
 *
 * The sentence that decides when a day ends was written out four times: as
 * `todayDateStr` in dailyGolf.js, `bonusDateStr` in coins.js, `todayKey` in
 * tiger.js, and inline in challengeProgress.js. tiger.js's own comment said
 * "matching every other daily reset in the game", which was a promise nothing
 * kept — four copies match only until somebody edits one.
 *
 * The failure is not a crash. Move the reset (a timezone change, a "resets at
 * 4am so a late-night session counts as yesterday" request) and you will change
 * one or two of four: the daily coin bonus rolls over at one instant, the
 * tiger's earnings budget at another, and every daily game score at a third. A
 * player claiming near the boundary gets a bonus for "today" while
 * remainingToday() still thinks it is yesterday and pays nothing. Silent,
 * intermittent, and only reproducible inside a one-hour window.
 *
 * So the assertions below are about AGREEMENT, not about correctness of any one
 * of them. A test that only checked `todayDateStr()` returns a date string
 * would have passed happily the whole time the four were drifting.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { APP_TIME_ZONE, dayKeyOf, todayDateStr, secondsUntilNextDay } from '../../utils/dayKey';
import { bonusDateStr, secondsUntilNextBonus } from '../../utils/economy/coins';
import { todayKey } from '../../utils/turtle/tiger';
import { todayDateStr as golfToday } from '../../utils/golf/dailyGolf';

afterEach(() => vi.useRealTimers());

describe('every daily reset agrees', () => {
  it('IS THE SAME FUNCTION, not merely the same answer today', () => {
    /**
     * Identity, deliberately, rather than `expect(a()).toBe(b())`.
     *
     * Comparing the ANSWERS is the vacuous version of this test: four separate
     * copies of the same expression return the same string on every day of the
     * year, so it would have passed for the entire time the bug existed and
     * would keep passing for months after somebody edited one of them — right
     * up until the edit was one that changed behaviour, at which point it fails
     * in one timezone-dependent hour and nowhere else.
     */
    expect(bonusDateStr, 'the daily coin bonus has its own day boundary again')
      .toBe(todayDateStr);
    expect(todayKey, 'the tiger has its own day boundary again').toBe(todayDateStr);
    expect(golfToday, 'the daily games have their own day boundary again')
      .toBe(todayDateStr);
    expect(secondsUntilNextBonus, 'the countdown to the reset is computed separately')
      .toBe(secondsUntilNextDay);
  });

  it('still answers with a plain YYYY-MM-DD', () => {
    // The format is load-bearing: it is a Firestore document id component
    // (`${todayDateStr()}_${uid}`) and it is compared with `>` and `<` as a
    // string, both of which only work while it sorts lexicographically.
    expect(todayDateStr()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('sorts lexicographically, which is how watermarks compare', () => {
    // String comparison, not numeric — that is the operator the watermarks
    // actually use (`data.chDate !== date`, `row.day > e.lastDay`), and it is
    // only correct while the format is zero-padded and big-endian.
    const before = dayKeyOf(new Date('2026-01-02T18:00:00Z'));
    const after = dayKeyOf(new Date('2026-01-03T18:00:00Z'));
    expect(before < after).toBe(true);
    // Across a month boundary, where a non-padded format would get it wrong.
    expect(dayKeyOf(new Date('2026-09-30T18:00:00Z'))
      < dayKeyOf(new Date('2026-10-01T18:00:00Z'))).toBe(true);
    // And across a year boundary.
    expect(dayKeyOf(new Date('2026-12-31T18:00:00Z'))
      < dayKeyOf(new Date('2027-01-01T18:00:00Z'))).toBe(true);
  });
});

describe('where the boundary actually falls', () => {
  /**
   * The app's day is Central, not UTC and not the phone's. A player in Chicago
   * at 11pm and one in London at 5am the next morning are in the SAME app day,
   * which is the whole reason a zone is named rather than the device trusted.
   */
  it('rolls over at Central midnight, not UTC midnight', () => {
    // 05:30 UTC on the 3rd is 23:30 on the 2nd in Chicago (CDT, UTC-6... -5).
    // Either way it is still the 2nd there, and that is the point.
    const lateNightCentral = new Date('2026-07-03T04:30:00Z');
    expect(dayKeyOf(lateNightCentral)).toBe('2026-07-02');
    // An hour and a half later it has rolled.
    expect(dayKeyOf(new Date('2026-07-03T06:30:00Z'))).toBe('2026-07-03');
  });

  it('handles both sides of daylight saving without walking an hour twice', () => {
    // A named zone rather than a fixed offset is what buys this. In 2026 the US
    // springs forward on 8 March and falls back on 1 November.
    expect(dayKeyOf(new Date('2026-03-08T07:30:00Z'))).toBe('2026-03-08'); // CST→CDT
    expect(dayKeyOf(new Date('2026-11-01T06:30:00Z'))).toBe('2026-11-01'); // CDT→CST
    expect(APP_TIME_ZONE).toBe('America/Chicago');
  });

  it('agrees with itself: today is the day now falls on', () => {
    const now = new Date();
    expect(todayDateStr()).toBe(dayKeyOf(now));
  });
});

describe('the countdown to the next day', () => {
  it('is a whole day at midnight and shrinks toward it', () => {
    vi.useFakeTimers();
    // 00:00:30 Central — thirty seconds into the new day.
    vi.setSystemTime(new Date('2026-07-03T05:00:30Z'));
    const justAfter = secondsUntilNextDay();
    vi.setSystemTime(new Date('2026-07-03T16:00:30Z'));
    const later = secondsUntilNextDay();
    expect(justAfter).toBeGreaterThan(later);
    expect(justAfter).toBeLessThanOrEqual(86400);
    expect(later).toBeGreaterThan(0);
  });

  it('never returns zero or a negative, which would read as "already reset"', () => {
    vi.useFakeTimers();
    for (const t of ['2026-07-03T04:59:59Z', '2026-07-03T05:00:00Z', '2026-01-15T23:59:59Z']) {
      vi.setSystemTime(new Date(t));
      const s = secondsUntilNextDay();
      expect(s, `${t} gave ${s}`).toBeGreaterThan(0);
      expect(s).toBeLessThanOrEqual(86400);
    }
  });
});
