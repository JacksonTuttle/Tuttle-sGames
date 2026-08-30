/**
 * perfSample.test.js — the arithmetic behind "is the app actually fast for
 * them".
 *
 * ── WHAT IS ACTUALLY AT RISK ────────────────────────────────────────────────
 *
 * Not that a number gets stored. The risks are all in the shape of the summary,
 * and every one of them produces a panel that looks perfectly reasonable and is
 * wrong — which is worse than a panel that is obviously broken, because
 * somebody acts on it.
 *
 * A backgrounded tab reported as the worst launch ever recorded. A metric one
 * browser does not support quietly blanking what the others measured. An
 * average divided by the wrong count. None of these throw, none of them look
 * odd, and all of them send you looking for a fault that never happened — or,
 * worse, tell you everything is fine.
 */
import { describe, it, expect } from 'vitest';
import {
  MAX_PLAUSIBLE_MS, METRIC_KEYS, isPlausible, cleanSample, mergeSample,
  readMetric, bandFor, sampleIdFor,
} from '../../utils/perf/perfSample';

const full = (over = {}) => ({ lcp: 1800, ttfb: 300, slowestTap: 90, clsx1000: 40, ...over });

describe('what counts as a measurement', () => {
  it('REJECTS A BACKGROUNDED TAB rather than clamping it', () => {
    /**
     * A phone that slept mid-load reports minutes. Clamping it to the ceiling
     * would make it indistinguishable from a real reading AT the ceiling, so
     * the worst-launch figure — the one number this panel exists to surface —
     * would be a tab somebody left open, every time. A rejected sample is
     * simply absent, which is honest.
     */
    expect(isPlausible(MAX_PLAUSIBLE_MS + 1)).toBe(false);
    expect(cleanSample(full({ lcp: 600000 })).lcp,
      'a sleeping tab was recorded as the worst launch ever').toBeUndefined();
    expect(cleanSample(full({ lcp: 600000 })).ttfb, 'one bad metric threw away the others')
      .toBe(300);
  });

  it('rejects what is not a number at all, without throwing', () => {
    for (const bad of [null, undefined, NaN, Infinity, -1, '1800', {}, []]) {
      expect(isPlausible(bad), `${String(bad)} was treated as a measurement`).toBe(false);
    }
    expect(cleanSample(null)).toEqual({});
    expect(cleanSample(undefined)).toEqual({});
  });

  it('keeps a genuine zero, which is a real reading and not a missing one', () => {
    // No layout shift at all is the best possible result, and `0 || fallback`
    // is the classic way to throw it away.
    expect(cleanSample(full({ clsx1000: 0 })).clsx1000).toBe(0);
  });

  it('rounds, because these are stored as integers and the rules require it', () => {
    expect(cleanSample(full({ lcp: 1800.6, clsx1000: 40.4 })))
      .toMatchObject({ lcp: 1801, clsx1000: 40 });
  });
});

describe('merging a session into the day', () => {
  it('KEEPS THE WORST, because an average hides the launch that mattered', () => {
    // Four fast loads and one eight-second one average to something
    // unremarkable, and the eight seconds is the whole report.
    let day = mergeSample(null, cleanSample(full({ lcp: 1000 })));
    day = mergeSample(day, cleanSample(full({ lcp: 8000 })));
    day = mergeSample(day, cleanSample(full({ lcp: 1200 })));
    expect(readMetric(day, 'lcp').worst, 'the slow launch vanished into an average')
      .toBe(8000);
  });

  it('and a typical figure alongside it, which is the other half of the answer', () => {
    // The worst alone is just as misleading the other way: one bad moment on a
    // train reads as a broken app. The question is not "how fast is it" but
    // "is the slow case rare or is it what everybody gets".
    let day = mergeSample(null, cleanSample(full({ lcp: 1000 })));
    day = mergeSample(day, cleanSample(full({ lcp: 3000 })));
    expect(readMetric(day, 'lcp')).toEqual({ worst: 3000, typical: 2000, n: 2 });
  });

  it('counts sessions, so one bad morning cannot read as a trend', () => {
    let day = mergeSample(null, cleanSample(full()));
    day = mergeSample(day, cleanSample(full()));
    expect(day.n).toBe(2);
  });

  it('A METRIC THAT DID NOT REPORT MUST NOT BLANK WHAT DID', () => {
    /**
     * Safari has no layout-shift observer and a session with no taps has no
     * slowest tap, so a perfectly ordinary session arrives with two of the four
     * metrics missing. Writing those through as absent would erase what every
     * earlier session that day measured — and the panel would quietly show
     * nothing rather than showing the problem.
     */
    let day = mergeSample(null, cleanSample(full({ clsx1000: 250 })));
    day = mergeSample(day, cleanSample({ lcp: 1500 }));   // a Safari session
    expect(readMetric(day, 'clsx1000')?.worst,
      "a browser without the observer erased another browser's readings").toBe(250);
    // And the Safari session's own LCP still merged: 1800 from the first
    // session is the worse of the two, which is what the day should report.
    expect(readMetric(day, 'lcp')).toEqual({ worst: 1800, typical: 1650, n: 2 });
  });

  it('COUNTS EACH METRIC SEPARATELY, or every average is wrong', () => {
    // The subtlest of these and the one that produces the most plausible wrong
    // number. Layout shift is reported by Chromium and not by Safari: dividing
    // its sum by the DOCUMENT's session count would divide two readings by
    // three sessions and report two thirds of the real figure.
    let day = mergeSample(null, cleanSample(full({ clsx1000: 300 })));
    day = mergeSample(day, cleanSample({ lcp: 1500 }));            // no cls
    day = mergeSample(day, cleanSample(full({ clsx1000: 100 })));
    expect(day.n, 'three sessions were recorded').toBe(3);
    expect(readMetric(day, 'clsx1000'),
      'the layout-shift average was divided by sessions that never measured it')
      .toEqual({ worst: 300, typical: 200, n: 2 });
  });

  it('survives a first write with nothing to merge into', () => {
    for (const nothing of [null, undefined, {}, 'not a document', []]) {
      const day = mergeSample(nothing, cleanSample(full()));
      expect(day.n).toBe(1);
      expect(readMetric(day, 'lcp').worst).toBe(1800);
    }
  });

  it('reports nothing rather than NaN for a metric never measured', () => {
    // `sum / 0` is NaN, and NaN rendered into a panel reads as a bug in the app
    // rather than as an absence of data.
    const day = mergeSample(null, cleanSample({ lcp: 1500 }));
    for (const key of METRIC_KEYS.filter(k => k !== 'lcp')) {
      expect(readMetric(day, key), `${key} came back as something`).toBe(null);
    }
    expect(readMetric({}, 'lcp')).toBe(null);
    expect(readMetric(null, 'lcp')).toBe(null);
  });
});

describe('the document id, which is the bound', () => {
  it('IS ONE PER PLAYER PER DAY', () => {
    // Not a rate limit — the honest behaviour is to write on every session, so
    // limiting the rate would drop real measurements. The id is what stops a
    // tab left reloading from filling the collection: it overwrites instead.
    expect(sampleIdFor('abc', '2026-08-30')).toBe('abc_2026-08-30');
    expect(sampleIdFor('abc', '2026-08-30')).toBe(sampleIdFor('abc', '2026-08-30'));
    expect(sampleIdFor('abc', '2026-08-30')).not.toBe(sampleIdFor('abc', '2026-08-31'));
  });
});

describe('the bands', () => {
  it('colours a figure rather than scoring it', () => {
    // A single "performance score" invites arguing with the number. Three bands
    // invite looking at the one that is red.
    expect(bandFor('lcp', 1200)).toBe('good');
    expect(bandFor('lcp', 3000)).toBe('fair');
    expect(bandFor('lcp', 9000)).toBe('poor');
  });

  it('says unknown rather than good for something it cannot judge', () => {
    // The fail-closed habit: an absent measurement must not render green.
    expect(bandFor('lcp', undefined)).toBe('unknown');
    expect(bandFor('lcp', NaN)).toBe('unknown');
    expect(bandFor('nonsense', 10)).toBe('unknown');
  });
});
