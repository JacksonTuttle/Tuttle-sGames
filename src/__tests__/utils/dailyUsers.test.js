/**
 * dailyUsers.test.js — the daily player count.
 *
 * A statistic is the easiest thing in a repository to get quietly wrong: it has
 * no user to complain, no screen to look at, and a number that is 40% low looks
 * exactly like a number that is right. So the arithmetic is tested here, away
 * from Firestore, and the script is left holding only the read.
 */
import { describe, it, expect } from 'vitest';
import * as D from '../../utils/stats/dailyUsers';

const T = Date.parse('2026-08-28T04:10:00Z');
const hoursAgo = (h) => T - h * 3_600_000;

describe('counting who was here', () => {
  it('COUNTS THE LAST 24 HOURS, and not the day before', () => {
    const beats = [hoursAgo(1), hoursAgo(12), hoursAgo(23.9), hoursAgo(25), hoursAgo(400)];
    expect(D.activeWithin(beats, T)).toBe(3);
  });

  it('counts a person ONCE however many times they played', () => {
    // Implicit in the shape — one heartbeat per user document, overwritten —
    // and worth pinning, because a future version that read a list of sessions
    // instead would silently start reporting visits rather than people.
    const beats = [hoursAgo(2), hoursAgo(3)];
    expect(D.activeWithin(beats, T), 'two accounts should be two people').toBe(2);
  });

  it('COUNTS A HEARTBEAT FROM THE FUTURE, rather than dropping it', () => {
    // serverTimestamp is the SERVER's clock and the sample is taken against
    // another one. A few seconds of disagreement is normal, and discarding
    // those would undercount the most recent players — the ones a daily number
    // is most about.
    expect(D.activeWithin([T + 30_000], T), 'a clock skew lost a player').toBe(1);
  });

  it('ignores rubbish rather than counting it', () => {
    expect(D.activeWithin([null, undefined, 0, -1, NaN, 'yesterday'], T)).toBe(0);
    expect(D.activeWithin(null, T)).toBe(0);
  });

  it('names the day in UTC, so a series has one entry per day', () => {
    expect(D.dayKey(Date.parse('2026-08-28T23:59:00Z'))).toBe('2026-08-28');
    expect(D.dayKey(Date.parse('2026-08-29T00:01:00Z'))).toBe('2026-08-29');
  });
});

describe('keeping the series', () => {
  const series = [
    { date: '2026-08-25', users: 4 },
    { date: '2026-08-26', users: 6 },
    { date: '2026-08-27', users: 5 },
  ];

  it('REPLACES A DAY RATHER THAN ADDING A SECOND ONE', () => {
    // What makes the job safe to run twice. A manual dispatch on a day the
    // schedule already covered must correct the number, not append a second
    // Tuesday — two Tuesdays make every average wrong with nothing to show it.
    const out = D.recordDay(series, '2026-08-27', 9);
    expect(out).toHaveLength(3);
    expect(out.find(e => e.date === '2026-08-27').users).toBe(9);
  });

  it('adds a new day and keeps the file in order', () => {
    const out = D.recordDay(series, '2026-08-28', 7);
    expect(out.map(e => e.date)).toEqual([
      '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28',
    ]);
  });

  it('sorts a backfill into place instead of leaving it at the end', () => {
    const out = D.recordDay(series, '2026-08-24', 2);
    expect(out[0].date, 'an out-of-order run broke the ordering').toBe('2026-08-24');
  });

  it('starts from nothing without throwing', () => {
    expect(D.recordDay(undefined, '2026-08-28', 3)).toEqual([{ date: '2026-08-28', users: 3 }]);
  });
});

describe('the averages', () => {
  it('DIVIDES BY THE DAYS IT HAS, not by the days it asked for', () => {
    /**
     * THE BUG THIS EXISTS TO PREVENT. Three days recorded, averaged "over 7",
     * dividing by 7: a seven-day average of 2.1 when the real one is 5. It is
     * wrong by more than half, it is wrong in the first week — when somebody is
     * most likely to be looking at a brand new counter — and it corrects itself
     * silently a week later, so it never gets reported.
     */
    const three = [
      { date: '2026-08-25', users: 4 },
      { date: '2026-08-26', users: 6 },
      { date: '2026-08-27', users: 5 },
    ];
    const week = D.averageOver(three, 7);
    expect(week.average, 'it divided by 7 with only 3 days on record').toBe(5);
    expect(week.over, 'it did not say how short the series really is').toBe(3);
  });

  it('takes the LAST n, so an old series does not drag the number down', () => {
    const long = Array.from({ length: 40 }, (_, i) => ({
      date: `2026-07-${String(i + 1).padStart(2, '0')}`,
      users: i < 30 ? 100 : 2,      // the ancient days are the big ones
    }));
    const week = D.averageOver(long, 7);
    expect(week.average, 'it averaged the whole history rather than the last week').toBe(2);
    expect(week.over).toBe(7);
  });

  it('says zero for an empty series rather than dividing by it', () => {
    expect(D.averageOver([], 7)).toEqual({ average: 0, over: 0 });
    expect(D.averageOver(null, 7).average).toBe(0);
  });

  it('finds the busiest day', () => {
    const s = [
      { date: '2026-08-25', users: 4 },
      { date: '2026-08-26', users: 11 },
      { date: '2026-08-27', users: 5 },
    ];
    expect(D.busiestDay(s)).toEqual({ date: '2026-08-26', users: 11 });
    expect(D.busiestDay([])).toBeNull();
  });
});

describe('what gets written into the README', () => {
  const series = [
    { date: '2026-08-26', users: 6 },
    { date: '2026-08-27', users: 5 },
    { date: '2026-08-28', users: 8 },
  ];

  it('WRITES ONLY BETWEEN THE MARKERS', () => {
    const readme = `# Title\n\nintro\n\n${D.BLOCK_START}\nold\n${D.BLOCK_END}\n\ntail\n`;
    const out = D.writeBlock(readme, 'new body');
    expect(out).toContain('# Title');
    expect(out, 'it ate the text after the block').toContain('tail');
    expect(out).toContain('new body');
    expect(out, 'the old body survived').not.toContain('old');
  });

  it('LEAVES THE FILE ALONE WHEN THE MARKERS ARE GONE', () => {
    /**
     * The failure mode of the obvious implementation. A version that appended
     * when it could not find the markers would add a second copy of the table
     * on every run — daily, unattended, in commits nobody reads — the moment
     * somebody edited the markers out.
     */
    const readme = '# Title\n\nno markers here\n';
    expect(D.writeBlock(readme, 'new body'), 'it appended to a README with no markers')
      .toBe(readme);
  });

  it('is idempotent — running twice writes the same file', () => {
    const readme = `${D.BLOCK_START}\n${D.BLOCK_END}\n`;
    const once = D.writeBlock(readme, D.renderBlock(series));
    expect(D.writeBlock(once, D.renderBlock(series))).toBe(once);
  });

  it('reports the count, both averages and the best day', () => {
    const body = D.renderBlock(series, { today: '2026-08-28' });
    expect(body).toContain('**8**');            // today
    expect(body).toMatch(/Average, last 3 days/);
    expect(body).toContain('2026-08-28');
  });

  it('SAYS WHEN THE LAST NUMBER IS STALE', () => {
    // A job that stopped running must not leave a number that reads as today's.
    const body = D.renderBlock(series, { today: '2026-09-04' });
    expect(body, 'a stale count was presented as current').toMatch(/last recorded/);
  });

  it('DOES NOT PRINT THE SAME ROW TWICE ON A YOUNG SERIES', () => {
    /**
     * Found by running the job for real, not by reading the code. On day one
     * the table came out with "Average, last 1 day | 14" printed twice and a
     * busiest day that was also today — the same number four times, which
     * reads as a broken table rather than a young one.
     */
    const body = D.renderBlock([{ date: '2026-08-28', users: 14 }], { today: '2026-08-28' });
    const avgRows = (body.match(/\| Average, last/g) || []).length;
    expect(avgRows, 'the two averages were printed identically').toBeLessThan(2);
    expect(body, 'the busiest day just restated today').not.toMatch(/Busiest day/);
    expect(body, 'the count itself went missing').toContain('**14**');
  });

  it('and DOES print both averages once they actually differ', () => {
    // The control. A version that dropped the second average for ever would
    // pass the test above and lose the feature.
    const long = Array.from({ length: 20 }, (_, i) => ({
      date: `2026-08-${String(i + 1).padStart(2, '0')}`,
      users: i < 10 ? 2 : 20,
    }));
    const body = D.renderBlock(long, { today: '2026-08-20' });
    expect((body.match(/\| Average, last/g) || []).length,
      'a long series stopped showing both averages').toBe(2);
    expect(body).toMatch(/Average, last 7 days/);
    expect(body).toMatch(/Average, last 20 days/);
    expect(body, 'the busiest day vanished from a long series').toMatch(/Busiest day/);
  });

  it('says so when there is nothing recorded yet', () => {
    expect(D.renderBlock([])).toMatch(/starts with the first run/i);
  });
});

describe('the sparkline', () => {
  it('draws one bar per recorded day, and no more', () => {
    const s = Array.from({ length: 40 }, (_, i) => ({ date: `d${i}`, users: i }));
    const svg = D.sparklineSvg(s, { days: 30 });
    expect((svg.match(/<rect/g) || []).length, 'it drew the whole history').toBe(30);
  });

  it('SCALES TO THE BUSIEST DAY, so a quiet week is not a flat line', () => {
    const svg = D.sparklineSvg([
      { date: 'a', users: 1 }, { date: 'b', users: 10 },
    ], { height: 80 });
    const heights = [...svg.matchAll(/height="(\d+)"/g)].map(m => Number(m[1]));
    // The first is the viewBox-independent bar heights; the tallest must be the
    // busiest day and the two must differ, or the chart says nothing.
    expect(Math.max(...heights)).toBeGreaterThan(Math.min(...heights));
  });

  it('gives a zero day a visible mark, which is not the same as no data', () => {
    const svg = D.sparklineSvg([{ date: 'a', users: 0 }, { date: 'b', users: 4 }]);
    expect((svg.match(/<rect/g) || []).length, 'a zero day vanished from the chart').toBe(2);
  });

  it('survives an empty series without producing broken markup', () => {
    const svg = D.sparklineSvg([]);
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect(svg).not.toContain('NaN');
  });

  it('never contains NaN or Infinity, whatever it is handed', () => {
    // An SVG with NaN in a coordinate renders as nothing at all, and it would
    // do it in the README where the only symptom is a blank space.
    const svg = D.sparklineSvg([
      { date: 'a', users: null }, { date: 'b' }, { date: 'c', users: 'lots' },
    ]);
    expect(svg).not.toMatch(/NaN|Infinity/);
  });
});

describe('the badge at the top of the README', () => {
  /**
   * DRAWN, NOT FETCHED. The usual way to put a number in a badge is shields.io
   * reading a JSON file over HTTP, and this repository is PRIVATE — there is no
   * URL for shields to read, so that badge would say "invalid" for ever, and
   * only to somebody looking at the README rather than to any test.
   */
  it('SAYS THE AVERAGE, and says what the number is', () => {
    const svg = D.badgeSvg('avg daily players', 12.4);
    expect(svg).toContain('avg daily players');
    expect(svg).toContain('12.4');
    expect(svg, 'the badge has no accessible name').toMatch(/aria-label="[^"]+"/);
  });

  it('AVERAGES OVER EVERYTHING RECORDED, not a window nobody can see', () => {
    // "Average daily players" read at a glance must not silently mean "average
    // over the last 7 days" — the windowed figures are in the table below,
    // where they carry their own labels.
    const s = [
      { date: '2026-08-01', users: 2 }, { date: '2026-08-02', users: 4 },
      { date: '2026-08-03', users: 6 },
    ];
    expect(D.headlineAverage(s).average, 'it averaged a subset').toBe(4);
    expect(D.headlineAverage(s).over).toBe(3);
  });

  it('does not divide by zero on an empty series', () => {
    expect(D.headlineAverage([]).average).toBe(0);
    expect(D.badgeSvg('avg daily players', 0)).toContain('<svg');
  });

  it('WIDENS FOR A LONGER NUMBER, so three digits are not clipped', () => {
    // The width is estimated from character counts rather than measured, so the
    // property to hold is that it grows — a fixed width would clip the one part
    // anybody is reading.
    const narrow = Number(/width="(\d+)"/.exec(D.badgeSvg('avg daily players', 4))[1]);
    const wide = Number(/width="(\d+)"/.exec(D.badgeSvg('avg daily players', 1234.5))[1]);
    expect(wide, 'a longer number did not widen the badge').toBeGreaterThan(narrow);
  });

  it('produces valid markup with no NaN, whatever it is handed', () => {
    for (const v of [undefined, null, NaN, '', 'lots']) {
      const svg = D.badgeSvg('avg daily players', v);
      expect(svg).toContain('</svg>');
      expect(svg, `NaN leaked into the badge for ${String(v)}`).not.toMatch(/NaN|Infinity/);
    }
  });

  it('does not let a label break out of the markup', () => {
    // The label is ours today, but an SVG is committed to a repository and read
    // by a browser; an unescaped angle bracket is a broken image at best.
    const svg = D.badgeSvg('<script>x</script>', 3);
    expect(svg).not.toContain('<script>');
  });
});
