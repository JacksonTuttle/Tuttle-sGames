/**
 * dailyUsers.js — how many people actually played, as a number that survives.
 *
 * ── WHY THIS HAS TO BE SAMPLED RATHER THAN QUERIED ──────────────────────────
 *
 * The only record of a player being here is `users/{uid}.lastSeen`, a heartbeat
 * usePresence overwrites every fifteen seconds while the app is open. It
 * answers "who is here now" perfectly and "how many played on Tuesday" not at
 * all — Tuesday's value was overwritten on Wednesday, and there is no history
 * anywhere to reconstruct it from.
 *
 * So a daily job reads every heartbeat, counts the ones inside the last
 * twenty-four hours, and APPENDS that number to a file in the repository. That
 * makes the count durable in the one place this project is sure to keep: the
 * git history. It also means the series starts empty and fills a day at a time,
 * which is worth saying out loud rather than discovering.
 *
 * The alternative — a per-day marker written by the client — is more precise
 * and costs a rules change, a write on every session, and a way for a forged
 * client to inflate the numbers. For a count that exists to satisfy curiosity,
 * sampling is the right trade.
 *
 * ── WHAT THE NUMBER MEANS, EXACTLY ──────────────────────────────────────────
 *
 * "Seen within the 24 hours before the sample." Run once a day, that is DAU:
 * somebody who played three times on Tuesday is one, and somebody who played 25
 * hours ago is none. What it is NOT is a count of sessions, and it cannot see
 * anybody who played on a day the job did not run — a missed day is a HOLE, not
 * a zero, which is why gaps are recorded as missing entries rather than as 0.
 *
 * THIS FILE HAS NO IMPORTS ON PURPOSE. It is loaded by scripts/dailyUsers.mjs
 * on a runner with no bundler, the same arrangement (and the same reason) as
 * errorTriage.js.
 */

/** A day, as the UTC date string the series is keyed by. */
export function dayKey(ms) {
  const d = new Date(Number(ms) || 0);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

export const DAY_MS = 86_400_000;

/**
 * How many of these heartbeats fall inside the window ending at `now`.
 *
 * Takes epoch milliseconds rather than Firestore timestamps so it can be tested
 * without a Firestore, and so the script is the only thing that has to know
 * what shape a timestamp arrives in.
 *
 * A heartbeat in the FUTURE is counted. Clocks disagree — serverTimestamp is
 * the server's, and a sample taken a moment later can legitimately race it —
 * and dropping those would quietly undercount the most recent players, which
 * are exactly the ones a daily number is about.
 */
export function activeWithin(heartbeats, now, windowMs = DAY_MS) {
  const cutoff = Number(now) - windowMs;
  return (heartbeats || []).filter((ms) => {
    const t = Number(ms);
    return Number.isFinite(t) && t > 0 && t >= cutoff;
  }).length;
}

/**
 * Put today's count into the series, replacing any entry already there.
 *
 * REPLACING RATHER THAN APPENDING is what makes the job safe to run twice. A
 * manual dispatch on a day the schedule already covered should correct the
 * number, not add a second Tuesday — and a series with two Tuesdays in it makes
 * every average quietly wrong in a way nothing would flag.
 *
 * The result is sorted by date, so a backfill or an out-of-order run still
 * leaves the file readable and the "last 7" slice meaningful.
 */
export function recordDay(series, day, count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const kept = (series || []).filter(e => e && e.date && e.date !== day);
  return [...kept, { date: day, users: n }]
    .sort((a, z) => (a.date < z.date ? -1 : a.date > z.date ? 1 : 0));
}

/**
 * The average over the last `days` ENTRIES, and how many there were.
 *
 * Averaged over entries rather than over calendar days on purpose. Dividing by
 * 7 when only three days have ever been recorded reports a seven-day average of
 * less than half the truth, and it does it most severely in the first week —
 * when somebody is most likely to be looking. `days` is how many entries are
 * returned, `over` says how many there really were, and the caller prints both
 * so a short series is visibly short rather than silently wrong.
 */
export function averageOver(series, days) {
  const recent = (series || []).slice(-Math.max(1, Math.floor(days)));
  if (!recent.length) return { average: 0, over: 0 };
  const total = recent.reduce((sum, e) => sum + (Number(e.users) || 0), 0);
  return { average: Math.round((total / recent.length) * 10) / 10, over: recent.length };
}

/** The busiest day on record, or null for an empty series. */
export function busiestDay(series) {
  if (!series || !series.length) return null;
  return series.reduce((best, e) =>
    ((Number(e.users) || 0) > (Number(best.users) || 0) ? e : best), series[0]);
}

/**
 * A sparkline as an SVG, because GitHub renders a committed SVG in a README and
 * will not run anything to draw one.
 *
 * DRAWN AS BARS, NOT A LINE. A line between two points a week apart implies the
 * days in between, and the days in between may be holes — the job not having
 * run is not the same as nobody having played, and a line cannot tell that
 * story. Bars only claim what was actually measured.
 *
 * `viewBox` and no width/height, so it scales to whatever width the README
 * gives it instead of pinning a pixel size that is wrong on a phone.
 */
export function sparklineSvg(series, { width = 600, height = 80, days = 30 } = {}) {
  const recent = (series || []).slice(-days);
  const top = Math.max(1, ...recent.map(e => Number(e.users) || 0));
  const gap = 2;
  const slot = recent.length ? width / recent.length : width;
  const bars = recent.map((e, i) => {
    const v = Math.max(0, Number(e.users) || 0);
    // A floor of 1px so a genuine zero is still a visible mark on the axis —
    // an empty slot reads as "no data", which is a different fact.
    const h = Math.max(1, Math.round((v / top) * (height - 14)));
    const x = Math.round(i * slot);
    const w = Math.max(1, Math.round(slot - gap));
    return `<rect x="${x}" y="${height - h}" width="${w}" height="${h}" rx="1" fill="#4f8a5b">`
      + `<title>${e.date}: ${v}</title></rect>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" `
    + `role="img" aria-label="Daily players over the last ${recent.length} days, `
    + `peaking at ${top}">${bars}</svg>\n`;
}

/**
 * A badge for the top of the README, drawn rather than fetched.
 *
 * ── WHY IT IS NOT A SHIELDS.IO URL ──────────────────────────────────────────
 *
 * The usual way to get a number into a badge is shields.io reading a JSON file
 * over HTTP. This repository is PRIVATE, so there is no URL for it to read —
 * the badge would render as "invalid" for ever, and it would do it only for
 * people looking at the README rather than in any test.
 *
 * So the SVG is generated here and committed next to the data it describes. It
 * also means the badge works with no network at all, which is the same argument
 * the login screen's hand-drawn Google mark is built on.
 *
 * ── THE WIDTHS ARE ESTIMATED, AND THAT IS FINE ──────────────────────────────
 *
 * Without a font metric the text width is a guess: ~6.2px per character at 11px
 * Verdana, which is close enough that the padding absorbs the error. It is
 * generous rather than tight on purpose — a slightly wide badge looks
 * deliberate, and a narrow one clips the number, which is the one part anybody
 * is reading.
 */
export function badgeSvg(label, value, { color = '#4f8a5b' } = {}) {
  /**
   * ── EVERYTHING THAT REACHES THE MARKUP GOES THROUGH HERE ──────────────────
   *
   * Two bugs a test found, both of which would only have shown up as a badge
   * that renders as nothing:
   *
   *   · A NUMBER THAT IS NOT ONE. `String(NaN)` is "NaN", which would sit in
   *     the README reading "avg daily players | NaN" — worse than no badge,
   *     because it looks like a measurement. An em dash says "no answer".
   *   · THE ARIA-LABEL WAS UNESCAPED. The visible text was cleaned and the
   *     accessible name was not, so a bracket in a label closed the attribute
   *     and broke the whole element.
   */
  const text = (s) => {
    if (typeof s === 'number' && !Number.isFinite(s)) return '—';
    return String(s ?? '').replace(/[<>&"']/g, '');
  };
  const w = (s) => Math.ceil(text(s).length * 6.2) + 20;
  const lw = w(label);
  const vw = w(value);
  const total = lw + vw;
  // `textLength` pins each label to the box that was measured for it, so a
  // width estimate that is a little off shifts the padding rather than pushing
  // the text out of its half.
  const t = (s, x, boxW) =>
    `<text x="${x}" y="15" fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" `
    + `font-size="11" textLength="${Math.max(1, boxW - 20)}" `
    + `lengthAdjust="spacingAndGlyphs">${text(s)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="20" `
    + `role="img" aria-label="${text(label)}: ${text(value)}">`
    + `<rect width="${total}" height="20" rx="3" fill="#555"/>`
    + `<rect x="${lw}" width="${vw}" height="20" rx="3" fill="${color}"/>`
    + `<rect x="${lw}" width="4" height="20" fill="${color}"/>`
    + t(label, 10, lw) + t(value, lw + 10, vw)
    + '</svg>\n';
}

/**
 * The headline number for the badge: players a day, averaged over everything
 * recorded.
 *
 * ALL OF IT rather than the last seven days, because this is the number that
 * gets read at a glance and "average daily players" should not silently mean
 * "average over a window you cannot see from here". The seven- and thirty-day
 * figures are in the table underneath, where they are labelled.
 */
export const headlineAverage = (series) => averageOver(series, (series || []).length || 1);

/** Markers the README block is written between, so the rest is never touched. */
export const BLOCK_START = '<!-- daily-users:start -->';
export const BLOCK_END = '<!-- daily-users:end -->';

/**
 * Replace the block between the markers, leaving every other byte alone.
 *
 * RETURNS THE README UNCHANGED WHEN THE MARKERS ARE MISSING, rather than
 * appending. A job that appended would add a second copy of the table on every
 * run the moment somebody edited the markers out, and it would do it daily,
 * unattended, in commits nobody reads.
 */
export function writeBlock(readme, body) {
  const start = readme.indexOf(BLOCK_START);
  const end = readme.indexOf(BLOCK_END);
  if (start < 0 || end < 0 || end < start) return readme;
  return readme.slice(0, start + BLOCK_START.length)
    + '\n' + body.trim() + '\n'
    + readme.slice(end);
}

/** The lines that go between the markers. */
export function renderBlock(series, { today = null } = {}) {
  if (!series || !series.length) {
    return 'No days recorded yet — the counter starts with the first run.';
  }
  const last = series[series.length - 1];
  const week = averageOver(series, 7);
  const month = averageOver(series, 30);
  const best = busiestDay(series);
  const label = today && last.date !== today ? `${last.date} (last recorded)` : last.date;

  /**
   * ── A ROW THAT WOULD SAY WHAT THE ROW ABOVE IT SAYS IS LEFT OUT ────────────
   *
   * Found by running this for real rather than by reading it. On the first day
   * the table came out as:
   *
   *     | Players on 2026-08-28 | 14 |
   *     | Average, last 1 day   | 14 |
   *     | Average, last 1 day   | 14 |
   *     | Busiest day           | 14 on 2026-08-28 |
   *
   * — the same number four times, with one row printed twice, which reads as a
   * broken table rather than a young one. The averages only differ once the
   * series is long enough for them to differ, and the busiest day is only
   * interesting once it is not also today.
   */
  const rows = [`| Players on ${label} | **${last.users}** |`];
  const days = (n) => `${n} day${n === 1 ? '' : 's'}`;
  if (week.over > 1) rows.push(`| Average, last ${days(week.over)} | **${week.average}** |`);
  if (month.over > week.over) rows.push(`| Average, last ${days(month.over)} | **${month.average}** |`);
  if (series.length > 1) rows.push(`| Busiest day | **${best.users}** on ${best.date} |`);

  return [
    '<img src="docs/stats/dau.svg" alt="Daily players over the last 30 days" width="100%">',
    '',
    '| | |',
    '|---|---|',
    ...rows,
    '',
    '<sub>Counted by sampling the presence heartbeat once a day: anybody seen in',
    'the previous 24 hours, each person once. A day the job did not run is a gap',
    'in the chart rather than a zero.</sub>',
  ].join('\n');
}
