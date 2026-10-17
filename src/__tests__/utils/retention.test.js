/**
 * retention.test.js — what the prune deletes, and the refusals that stop it
 * deleting everything.
 *
 * ── THE REQUEST ─────────────────────────────────────────────────────────────
 *
 * "For all standings and like record keeping, only keep up to the last 30
 * days, so we do not have to back up everything all the time."
 *
 * ── WHY THIS FILE IS MOSTLY ABOUT REFUSALS ──────────────────────────────────
 *
 * Everything else in this project can be undone by shipping again. A delete
 * cannot: the only way back is restoring a backup, which costs the whole
 * day's play for everybody. So the interesting cases are not "does it delete
 * old rows" — it is a `<` — they are the ones where a plausible accident
 * would otherwise delete all of them: a runner with a wrong clock, a
 * keepDays that arrived empty and became NaN, a timezone mistake producing
 * tomorrow.
 *
 * Each of those is a one-character difference from a working script and ends
 * with a leaderboard that is empty and a family asking what happened.
 */
import { describe, it, expect } from 'vitest';
import {
  KEEP_DAYS, PRUNED, cutoffDay, refuseCutoff, prunable,
} from '../../../scripts/lib/retention.mjs';

const AT = (iso) => new Date(iso);

describe('the cutoff', () => {
  it('IS THIRTY DAYS BACK, as asked', () => {
    expect(KEEP_DAYS).toBe(30);
    expect(cutoffDay(AT('2026-10-31T12:00:00Z'), 30)).toBe('2026-10-01');
  });

  it('counts in whole UTC days, whatever time of day it runs', () => {
    // The scheduled run is at 04:40 and a dispatch could be any time. If the
    // cutoff moved with the clock, two runs on the same day would disagree
    // about which day is the oldest kept.
    expect(cutoffDay(AT('2026-10-31T00:00:01Z'), 30))
      .toBe(cutoffDay(AT('2026-10-31T23:59:59Z'), 30));
  });

  it('crosses a month and a leap day without arithmetic of its own', () => {
    expect(cutoffDay(AT('2028-03-05T04:40:00Z'), 30)).toBe('2028-02-04');
    expect(cutoffDay(AT('2026-01-10T04:40:00Z'), 30)).toBe('2025-12-11');
  });
});

describe('the refusals — each one is a way the whole database goes', () => {
  const NOW = AT('2026-10-31T04:40:00Z');

  it('ACCEPTS THE CUTOFF IT COMPUTED ITSELF', () => {
    // The control. Every case below is a refusal, and all of them would pass
    // against a guard that refused everything.
    expect(refuseCutoff(cutoffDay(NOW, 30), NOW, 30)).toBeNull();
  });

  it('REFUSES A CUTOFF THAT IS NOT IN THE PAST', () => {
    /**
     * A timezone mistake or a clock an hour ahead produces today or tomorrow,
     * and `day < cutoff` then matches EVERY row in the collection.
     *
     * Sabotage: drop the `cutoff >= today` branch and this fails.
     */
    expect(refuseCutoff('2026-10-31', NOW, 30)).toMatch(/not in the past/);
    expect(refuseCutoff('2026-11-05', NOW, 30)).toMatch(/not in the past/);
  });

  it('REFUSES A CUTOFF THAT IS NOT THE ONE THESE DAYS PRODUCE', () => {
    /**
     * The subtle one: a date that is a real day, is genuinely in the past,
     * and is still wrong — a year typed as 2025, or arithmetic that went
     * through a broken Date. It passes every other check and deletes a year.
     *
     * Sabotage: drop the recompute branch and this fails while the two above
     * still pass.
     */
    expect(refuseCutoff('2025-10-01', NOW, 30)).toMatch(/does not match/);
    expect(refuseCutoff('2026-10-30', NOW, 30)).toMatch(/does not match/);
  });

  it('REFUSES A keepDays THAT IS NOT A SENSIBLE NUMBER', () => {
    // An environment variable that arrived empty becomes NaN, and NaN days
    // back is an Invalid Date. A floor of a week means even a mistyped value
    // cannot take the window below something the app still reads.
    expect(refuseCutoff(cutoffDay(NOW, NaN), NOW, NaN)).toMatch(/whole number/);
    expect(refuseCutoff('2026-10-30', NOW, 1)).toMatch(/whole number/);
    expect(refuseCutoff('2026-10-30', NOW, 30.5)).toMatch(/whole number/);
  });

  it('refuses anything that is not a day string at all', () => {
    for (const bad of [null, undefined, '', 'yesterday', '2026-10', 20261001]) {
      expect(refuseCutoff(bad, NOW, 30), String(bad)).toMatch(/not a YYYY-MM-DD/);
    }
  });
});

describe('which rows go', () => {
  const CUT = '2026-10-01';

  it('TAKES WHAT IS OLDER AND KEEPS THE BOUNDARY DAY ITSELF', () => {
    // Strictly before. The cutoff day is the oldest day KEPT — 30 days means
    // thirty days of boards, not twenty-nine.
    const rows = [
      { id: 'a', date: '2026-09-30' },
      { id: 'b', date: '2026-10-01' },
      { id: 'c', date: '2026-10-02' },
    ];
    expect(prunable(rows, CUT, 'date').map(r => r.id)).toEqual(['a']);
  });

  it('KEEPS A ROW WITH NO DAY ON IT, rather than reading that as old', () => {
    /**
     * An unreadable record is not evidence that it is old. A missing or
     * malformed field would sort before any date string under a naive
     * comparison, so the one row nobody can explain is exactly the one a
     * careless version deletes first.
     *
     * Sabotage: drop the shape check in prunable and these come back.
     */
    const rows = [
      { id: 'none' },
      { id: 'null', date: null },
      { id: 'empty', date: '' },
      { id: 'number', date: 20260930 },
      { id: 'junk', date: 'not-a-day' },
      { id: 'old', date: '2026-09-01' },
    ];
    expect(prunable(rows, CUT, 'date').map(r => r.id)).toEqual(['old']);
  });

  it('reads the field it is told to, because the weekly board uses its own', () => {
    const rows = [{ id: 'w', week: '2026-09-07', date: '2026-10-20' }];
    expect(prunable(rows, CUT, 'week').map(r => r.id)).toEqual(['w']);
    expect(prunable(rows, CUT, 'date')).toEqual([]);
  });

  it('survives being handed nothing', () => {
    expect(prunable(null, CUT, 'date')).toEqual([]);
    expect(prunable([], CUT, 'date')).toEqual([]);
  });
});

describe('what is in scope', () => {
  it('IS AN ALLOW-LIST OF THE FOUR DAILY BOARDS', () => {
    expect(PRUNED.map(p => p.collection).sort()).toEqual([
      'dailyGolfScores', 'dailyRacerTimes', 'dailyWordHuntScores', 'weeklyGolfScores',
    ]);
  });

  it('NAMES NOTHING THAT HOLDS AN ACCOUNT OR A LEDGER', () => {
    /**
     * The one assertion here that is worth more than it looks. These are the
     * collections where a wrongly-added entry is unrecoverable rather than
     * merely annoying: a player's whole account, their turtle, the ledger the
     * coin tracker audits balances against, and the all-time bests whose
     * collection name is one letter from a pruned one.
     *
     * A future hand adding a line to PRUNED has to delete a line here too,
     * which is the point: it makes it a decision rather than a typo.
     */
    const names = PRUNED.map(p => p.collection);
    for (const forbidden of [
      'users', 'turtles', 'bases', 'coinLog', 'dailyRacerBests', 'funStreaks',
      'clientErrors', 'dmThreads', 'friendships', 'listings',
    ]) {
      expect(names, `${forbidden} must never be pruned`).not.toContain(forbidden);
    }
  });

  it('prunes on a single field, so no composite index is needed', () => {
    // This repo cannot deploy an index; a query that needed one would fail at
    // runtime, be swallowed, and the prune would silently never run.
    for (const p of PRUNED) {
      expect(typeof p.field).toBe('string');
      expect(['date', 'week']).toContain(p.field);
    }
  });
});
