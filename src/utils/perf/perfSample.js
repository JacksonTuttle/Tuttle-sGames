/**
 * perfSample.js — the arithmetic behind "is the app actually fast for them".
 *
 * ── WHY THE DECISIONS ARE IN THEIR OWN FILE ─────────────────────────────────
 *
 * Same arrangement as photoCheck.js and codes.js: the browser API half of this
 * (PerformanceObserver, visibilitychange, a Firestore write) is untestable in
 * jsdom and uninteresting; the part that can be got wrong is the bounding and
 * the merging, and both are pure functions of data. They live here, next to
 * their tests, and perfMonitor.js does the wiring.
 *
 * ── WHY MEASURE REAL PHONES AT ALL, GIVEN THE BUILD-TIME BUDGET ─────────────
 *
 * perf-budget.mjs says what a launch COSTS: bytes on the critical path. That is
 * the thing a change controls and the right thing to gate on, and it is not the
 * same question as whether the app is fast for the people playing it. A build
 * can be under budget and still take eight seconds on a five-year-old phone on
 * one bar, and nothing in this repo would ever know — the same blind spot the
 * error log was built to close, for a different kind of fault.
 *
 * So: measured where it actually happens, on the actual devices.
 */

/** Nothing slower than this is a measurement; it is a phone that went to sleep
 *  mid-load, or a tab restored from the background hours later. Recording it
 *  would drag every average into meaninglessness and hide the real numbers. */
export const MAX_PLAUSIBLE_MS = 120000;

/** The metrics kept, and the ceiling each is allowed to report. */
export const METRICS = {
  // Largest Contentful Paint — when the main thing on screen appeared. The
  // closest single number to "how long until it looked ready".
  lcp: { label: 'Largest paint', unit: 'ms', good: 2500, poor: 4000 },
  // Time to First Byte: how much of the wait is the network before a single
  // byte of app has arrived. Separates "our bundle is heavy" from "their
  // connection is bad", which are different problems with different fixes.
  ttfb: { label: 'First byte', unit: 'ms', good: 800, poor: 1800 },
  // The slowest tap-to-repaint in the session. NOT Google's INP, which is a
  // percentile over all interactions — this is the worst one, named honestly,
  // because on a session with nine taps a percentile is theatre.
  slowestTap: { label: 'Slowest tap', unit: 'ms', good: 200, poor: 500 },
  // Cumulative Layout Shift, ×1000 so it can be stored and compared as an
  // integer like everything else here. 0.1 → 100.
  clsx1000: { label: 'Layout shift', unit: '', good: 100, poor: 250 },
};

export const METRIC_KEYS = Object.keys(METRICS);

/**
 * Is this a number worth recording?
 *
 * REJECTS RATHER THAN CLAMPS. A clamped 120000 is indistinguishable from a real
 * 120000 once it is in the collection, so a backgrounded tab would masquerade as
 * the worst launch ever recorded and send somebody looking for a fault that
 * never happened. A rejected sample is simply absent, which is honest.
 */
export function isPlausible(value) {
  return typeof value === 'number'
    && Number.isFinite(value)
    && value >= 0
    && value <= MAX_PLAUSIBLE_MS;
}

/** Only the metrics that came back with a believable number. */
export function cleanSample(raw) {
  const out = {};
  for (const key of METRIC_KEYS) {
    const v = raw?.[key];
    if (isPlausible(v)) out[key] = Math.round(v);
  }
  return out;
}

/**
 * ── ONE DOCUMENT PER PLAYER PER DAY ─────────────────────────────────────────
 *
 * The id is `{uid}_{YYYY-MM-DD}`, and the rules enforce that it matches the
 * sender. That is the bound, and it is a bound rather than a check for the same
 * reason every payout in this app is bounded: a session can end many times a
 * day, a page can be reloaded in a loop, and a collection that grows once per
 * page view is a bill and a junk pile waiting for the day somebody leaves a tab
 * refreshing.
 *
 * At one document per player per day, the entire history of a family of a dozen
 * is a few thousand documents a year.
 */
export const sampleIdFor = (uid, dateStr) => `${uid}_${dateStr}`;

/**
 * Merge a new session's numbers into the day's document.
 *
 * ── THE WORST OF THE DAY, PLUS A COUNT, AND WHY NOT AN AVERAGE ──────────────
 *
 * An average over a day hides exactly the case worth finding. Four fast loads
 * and one eight-second one average to something unremarkable, and the eight
 * seconds is the whole report — it is the launch where somebody put the phone
 * down. So each metric keeps its WORST reading, and `n` says how many sessions
 * it is drawn from, which is what stops one bad morning being read as a trend.
 *
 * A running sum is kept alongside so the panel can show a typical figure too.
 * The worst says whether there is a problem; the typical says whether it is the
 * normal experience or an outlier, and the two answers together are what
 * decides whether anything needs doing.
 */
export function mergeSample(existing, sample) {
  const prev = existing && typeof existing === 'object' ? existing : {};
  const out = { n: (Number(prev.n) || 0) + 1 };
  for (const key of METRIC_KEYS) {
    const value = sample[key];
    const hadMax = Number(prev[`${key}Max`]);
    const hadSum = Number(prev[`${key}Sum`]);
    const hadN = Number(prev[`${key}N`]);
    if (!isPlausible(value)) {
      // CARRY THE OLD FIGURES THROUGH UNCHANGED. A metric that did not report
      // this time — Safari has no layout-shift observer, a session with no taps
      // has no slowest tap — must not blank what earlier sessions measured.
      if (Number.isFinite(hadMax)) out[`${key}Max`] = hadMax;
      if (Number.isFinite(hadSum)) out[`${key}Sum`] = hadSum;
      if (Number.isFinite(hadN)) out[`${key}N`] = hadN;
      continue;
    }
    out[`${key}Max`] = Math.max(Number.isFinite(hadMax) ? hadMax : 0, value);
    out[`${key}Sum`] = (Number.isFinite(hadSum) ? hadSum : 0) + value;
    // Counted PER METRIC, not once for the document. Layout shift is reported
    // by Chromium and not by Safari, so dividing its sum by the document's `n`
    // would divide five readings by twelve sessions and report a third of the
    // real figure — a number that looks fine and is wrong.
    out[`${key}N`] = (Number.isFinite(hadN) ? hadN : 0) + 1;
  }
  return out;
}

/** The typical and worst figures for one metric, or null if never measured. */
export function readMetric(day, key) {
  const max = Number(day?.[`${key}Max`]);
  const sum = Number(day?.[`${key}Sum`]);
  const n = Number(day?.[`${key}N`]);
  if (!Number.isFinite(max) || !Number.isFinite(n) || n <= 0) return null;
  return { worst: max, typical: Math.round(sum / n), n };
}

/**
 * Good / needs-work / poor, using the thresholds above.
 *
 * A colour rather than a score. A single number for "performance" invites
 * arguing with the number; three bands invite looking at the one that is red.
 */
export function bandFor(key, value) {
  const m = METRICS[key];
  if (!m || !Number.isFinite(value)) return 'unknown';
  if (value <= m.good) return 'good';
  if (value <= m.poor) return 'fair';
  return 'poor';
}
