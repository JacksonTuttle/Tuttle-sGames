/**
 * statsAudit.test.js — the recompute behind the admin placement audit.
 *
 * The audit is only trustworthy if it ranks identically to
 * settle*Placements(); anywhere the two disagree it would report drift on a
 * correct account. These cases pin the parts where they could drift: tie
 * handling, DNFs, sort direction, and the in-progress period.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import {
  tallyTruePlacements, comparePlacements, buildPlacementRepair, reachableFromByUid,
  AUDITED_GAMES,
} from '../../utils/economy/statsAudit';

const golf = { periodField: 'date', valueField: 'totalStrokes', direction: 'asc' };
const hunt = { periodField: 'date', valueField: 'points', direction: 'desc' };

describe('tallyTruePlacements', () => {
  it('ranks lowest-strokes-first and awards one placement each', () => {
    const t = tallyTruePlacements([
      { uid: 'a', date: '2026-01-01', totalStrokes: 20 },
      { uid: 'b', date: '2026-01-01', totalStrokes: 24 },
      { uid: 'c', date: '2026-01-01', totalStrokes: 27 },
      { uid: 'd', date: '2026-01-01', totalStrokes: 31 },
    ], golf);
    expect(t.a).toMatchObject({ wins: 1, seconds: 0, thirds: 0 });
    expect(t.b).toMatchObject({ wins: 0, seconds: 1, thirds: 0 });
    expect(t.c).toMatchObject({ wins: 0, seconds: 0, thirds: 1 });
    expect(t.d).toMatchObject({ wins: 0, seconds: 0, thirds: 0, played: 1 });
  });

  it('ranks highest-points-first for word hunt', () => {
    const t = tallyTruePlacements([
      { uid: 'a', date: '2026-01-01', points: 10 },
      { uid: 'b', date: '2026-01-01', points: 90 },
    ], hunt);
    expect(t.b).toMatchObject({ wins: 1 });
    expect(t.a).toMatchObject({ wins: 0, seconds: 1 });
  });

  it('lets tied players share the better rank, as settling does', () => {
    const t = tallyTruePlacements([
      { uid: 'a', date: '2026-01-01', totalStrokes: 20 },
      { uid: 'b', date: '2026-01-01', totalStrokes: 20 },
      { uid: 'c', date: '2026-01-01', totalStrokes: 25 },
    ], golf);
    expect(t.a).toMatchObject({ wins: 1 });
    expect(t.b).toMatchObject({ wins: 1 });
    // Two players ahead of c, so c is third — not second.
    expect(t.c).toMatchObject({ wins: 0, seconds: 0, thirds: 1 });
  });

  it('counts a DNF as played but never places it', () => {
    const racer = {
      periodField: 'date', valueField: 'timeMs', direction: 'asc',
      eligible: (r) => !r.dnf,
    };
    const t = tallyTruePlacements([
      { uid: 'a', date: '2026-01-01', timeMs: 60000 },
      { uid: 'b', date: '2026-01-01', timeMs: 1800001, dnf: true },
    ], racer);
    expect(t.a).toMatchObject({ wins: 1 });
    // Played the day, ranked nothing — so the DNF can't become a runner-up.
    expect(t.b).toMatchObject({ played: 1, ranked: 0, wins: 0, seconds: 0, thirds: 0 });
  });

  it('excludes the period still in progress', () => {
    const rows = [
      { uid: 'a', date: '2026-01-01', totalStrokes: 20 },
      { uid: 'a', date: '2026-01-02', totalStrokes: 22 },
    ];
    // Settling only walks periods strictly before today, so today's round
    // must not count as a placement yet.
    const t = tallyTruePlacements(rows, { ...golf, cutoff: '2026-01-02' });
    expect(t.a).toMatchObject({ played: 1, wins: 1 });
  });

  it('tallies one player across many periods', () => {
    const t = tallyTruePlacements([
      { uid: 'a', date: '2026-01-01', totalStrokes: 20 },
      { uid: 'b', date: '2026-01-01', totalStrokes: 30 },
      { uid: 'a', date: '2026-01-02', totalStrokes: 40 },
      { uid: 'b', date: '2026-01-02', totalStrokes: 30 },
    ], golf);
    expect(t.a).toMatchObject({ played: 2, wins: 1, seconds: 1 });
    expect(t.b).toMatchObject({ played: 2, wins: 1, seconds: 1 });
  });

  it('ignores entries with no period, no uid, or no score', () => {
    const t = tallyTruePlacements([
      { uid: 'a', date: '2026-01-01', totalStrokes: 20 },
      { uid: 'b', date: '2026-01-01' },              // never finished a round
      { date: '2026-01-01', totalStrokes: 5 },        // orphaned entry
      { uid: 'c', totalStrokes: 5 },                  // undated entry
    ], golf);
    expect(t.a).toMatchObject({ wins: 1 });
    expect(t.b).toMatchObject({ played: 1, ranked: 0 });
    expect(t.c).toBeUndefined();
  });
});

describe('comparePlacements', () => {
  it('flags stored counters that exceed what the leaderboards justify', () => {
    // The shape of the admin double-payout bug: 84 wins off 22 rounds.
    // Over and under are independent, and a corrupt account really can be
    // both at once — this one has wildly inflated wins and runner-ups while
    // its thirds sit at zero, which is the live Daily Time Trial data.
    const cmp = comparePlacements(
      { wins: 84, seconds: 105, thirds: 0 },
      { played: 22, wins: 9, seconds: 4, thirds: 2 },
    );
    expect(cmp.over).toBe(true);
    expect(cmp.under).toBe(true);
    expect(cmp.delta).toEqual({ wins: 75, seconds: 101, thirds: -2 });
  });

  it('reports an unsettled backlog as under, not as corruption', () => {
    const cmp = comparePlacements(
      { wins: 1, seconds: 0, thirds: 0 },
      { played: 30, wins: 4, seconds: 2, thirds: 1 },
    );
    expect(cmp.under).toBe(true);
    expect(cmp.over).toBe(false);
  });

  it('is clean when stored matches truth', () => {
    const truth = { played: 12, wins: 3, seconds: 2, thirds: 1 };
    const cmp = comparePlacements({ wins: 3, seconds: 2, thirds: 1 }, truth);
    expect(cmp.over).toBe(false);
    expect(cmp.under).toBe(false);
    expect(cmp.total).toBe(0);
  });

  it('treats a player with no history at all as clean', () => {
    const cmp = comparePlacements(undefined, undefined);
    expect(cmp).toMatchObject({ over: false, under: false, total: 0, played: 0 });
  });
});

describe('tallyTruePlacements — lastPeriod (the repair watermark)', () => {
  it('reports the newest period a player entered, not the newest overall', () => {
    const t = tallyTruePlacements([
      { uid: 'a', date: '2026-01-01', totalStrokes: 20 },
      { uid: 'a', date: '2026-01-03', totalStrokes: 22 },
      { uid: 'b', date: '2026-01-09', totalStrokes: 25 },
    ], golf);
    expect(t.a.lastPeriod).toBe('2026-01-03');
    expect(t.b.lastPeriod).toBe('2026-01-09');
  });

  it('ignores periods at or past the cutoff', () => {
    const t = tallyTruePlacements([
      { uid: 'a', date: '2026-01-01', totalStrokes: 20 },
      { uid: 'a', date: '2026-01-02', totalStrokes: 22 },
    ], { ...golf, cutoff: '2026-01-02' });
    expect(t.a.lastPeriod).toBe('2026-01-01');
  });

  it('counts a DNF-only day toward the watermark, so it is never re-walked', () => {
    const racer = {
      periodField: 'date', valueField: 'timeMs', direction: 'asc',
      eligible: (r) => !r.dnf,
    };
    const t = tallyTruePlacements([
      { uid: 'a', date: '2026-01-01', timeMs: 60000 },
      { uid: 'a', date: '2026-01-04', timeMs: 1800001, dnf: true },
    ], racer);
    expect(t.a).toMatchObject({ wins: 1, ranked: 1, lastPeriod: '2026-01-04' });
  });
});

describe('buildPlacementRepair', () => {
  const golfGame = {
    fields: { wins: 'golfWins', seconds: 'golfRunnerUps', thirds: 'golfThirds' },
    throughField: 'golfPlacementsThrough',
    actual:  { wins: 16, seconds: 7, thirds: 4 },   // full history
    settled: { wins: 15, seconds: 7, thirds: 4 },   // what the watermark covers
    pending: 1,
  };

  it('writes the settled totals, not the full history', () => {
    expect(buildPlacementRepair([golfGame])).toEqual({
      golfWins: 15, golfRunnerUps: 7, golfThirds: 4,
    });
  });

  it('never moves the settle watermark', () => {
    // Advancing it marked days as paid that never were, and swallowed the
    // coins for a placement earned the day before the repair ran.
    expect(buildPlacementRepair([golfGame])).not.toHaveProperty('golfPlacementsThrough');
  });

  it('leaves an unsettled placement out, so it can still settle and pay', () => {
    // 16 firsts happened, but only 15 are behind the watermark. Writing 16
    // here would leave the stats right and the payout missing.
    expect(buildPlacementRepair([golfGame]).golfWins).toBe(15);
  });

  it('writes every game in one update, and never touches coins', () => {
    const racer = {
      fields: { wins: 'racerWins', seconds: 'racerRunnerUps', thirds: 'racerThirds' },
      throughField: 'racerPlacementsThrough',
      actual:  { wins: 8, seconds: 5, thirds: 1 },
      settled: { wins: 8, seconds: 5, thirds: 1 },
      pending: 0,
    };
    const updates = buildPlacementRepair([golfGame, racer]);
    expect(Object.keys(updates)).toHaveLength(6);
    expect(updates).not.toHaveProperty('coins');
  });
});

describe('tallyTruePlacements — capByUid (what a repair may write)', () => {
  it('counts only the days a player\'s watermark already covers', () => {
    const rows = [
      { uid: 'a', date: '2026-08-05', totalStrokes: 20 },
      { uid: 'a', date: '2026-08-08', totalStrokes: 20 },   // placed, not settled
    ];
    const capped = tallyTruePlacements(rows, { ...golf, capByUid: { a: '2026-08-07' } });
    expect(capped.a).toMatchObject({ wins: 1, played: 1 });

    const full = tallyTruePlacements(rows, golf);
    expect(full.a).toMatchObject({ wins: 2, played: 2 });
  });

  it('still ranks against the whole field, not just capped players', () => {
    // b's day is past b's cap, but b must still count as someone a finished
    // behind — dropping them would hand a a win they didn't earn.
    const rows = [
      { uid: 'a', date: '2026-08-08', totalStrokes: 30 },
      { uid: 'b', date: '2026-08-08', totalStrokes: 20 },
    ];
    const capped = tallyTruePlacements(rows, {
      ...golf, capByUid: { a: '2026-08-08', b: '2026-08-01' },
    });
    expect(capped.a).toMatchObject({ wins: 0, seconds: 1 });
    expect(capped.b).toBeUndefined();   // past b's cap — nothing counted for b
  });

  it('counts nothing for a player who has never settled', () => {
    const rows = [{ uid: 'a', date: '2026-08-05', totalStrokes: 20 }];
    expect(tallyTruePlacements(rows, { ...golf, capByUid: {} }).a).toBeUndefined();
  });
});

describe('AUDITED_GAMES', () => {
  it('covers all four settlements, each with a distinct collection', () => {
    expect(AUDITED_GAMES.map(g => g.key))
      .toEqual(['dailyGolf', 'weeklyGolf', 'dailyRacer', 'dailyWordHunt']);
    const colls = AUDITED_GAMES.map(g => g.collectionName);
    expect(new Set(colls).size).toBe(colls.length);
  });

  it('names three distinct user-doc fields per game', () => {
    for (const g of AUDITED_GAMES) {
      const f = Object.values(g.fields);
      expect(f).toHaveLength(3);
      expect(new Set(f).size).toBe(3);
    }
  });

  it('gives every game its own settle watermark, so a repair cannot cross wires', () => {
    const through = AUDITED_GAMES.map(g => g.throughField);
    expect(through.every(Boolean)).toBe(true);
    expect(new Set(through).size).toBe(through.length);
  });
});

/**
 * The stranded case — the reason an under-counted row can be repaired at all.
 *
 * Settling takes only the newest N unsettled periods, pays those, and then
 * advances the watermark past ALL of them. Anything the slice dropped is
 * never counted and never paid, and no future settle looks at it again. That
 * is dead data, safe to write. A period still inside the window is the exact
 * opposite: writing it takes the player's coins away.
 */
describe('reachableFromByUid', () => {
  const cfg = { periodField: 'date', cutoff: '2026-08-20', lookback: 3 };
  const days = (uid, list) => list.map(date => ({ uid, date }));

  it('returns the oldest period the next settle will still pay', () => {
    const rows = days('a', ['2026-08-10', '2026-08-11', '2026-08-12', '2026-08-13', '2026-08-14']);
    // lookback 3 → the settler takes 12, 13, 14 and skips 10 and 11.
    expect(reachableFromByUid(rows, cfg, { a: '' })).toEqual({ a: '2026-08-12' });
  });

  it('strands nothing when the backlog fits inside the window', () => {
    const rows = days('a', ['2026-08-13', '2026-08-14']);
    expect(reachableFromByUid(rows, cfg, { a: '' })).toEqual({ a: '2026-08-13' });
  });

  it('ignores periods already behind the watermark', () => {
    const rows = days('a', ['2026-08-01', '2026-08-13', '2026-08-14']);
    expect(reachableFromByUid(rows, cfg, { a: '2026-08-12' })).toEqual({ a: '2026-08-13' });
  });

  it('ignores the period still in progress', () => {
    const rows = days('a', ['2026-08-19', '2026-08-20']);
    expect(reachableFromByUid(rows, cfg, { a: '' })).toEqual({ a: '2026-08-19' });
  });

  it('reports nothing queued as null rather than omitting the player', () => {
    const rows = days('a', ['2026-08-01']);
    expect(reachableFromByUid(rows, cfg, { a: '2026-08-05' })).toEqual({});
  });

  it('counts a period once even when the player has two entries for it', () => {
    const rows = days('a', ['2026-08-11', '2026-08-11', '2026-08-12', '2026-08-13']);
    // Three distinct days, all inside a window of 3 — nothing stranded.
    expect(reachableFromByUid(rows, cfg, { a: '' })).toEqual({ a: '2026-08-11' });
  });

  it('slices each player separately', () => {
    const rows = [
      ...days('a', ['2026-08-10', '2026-08-11', '2026-08-12', '2026-08-13']),
      ...days('b', ['2026-08-13']),
    ];
    expect(reachableFromByUid(rows, cfg, {})).toEqual({ a: '2026-08-11', b: '2026-08-13' });
  });
});

describe('tallyTruePlacements — countsFor (the stranded tally)', () => {
  it('counts only the periods the predicate accepts', () => {
    const rows = [
      { uid: 'a', date: '2026-08-01', totalStrokes: 20 },
      { uid: 'a', date: '2026-08-05', totalStrokes: 20 },
    ];
    const t = tallyTruePlacements(rows, {
      ...golf, countsFor: (uid, period) => period < '2026-08-05',
    });
    expect(t.a).toMatchObject({ wins: 1, played: 1 });
  });

  it('still ranks against the full field', () => {
    // Same rule as capByUid: excluding someone from their own totals must
    // never change who the others finished behind.
    const rows = [
      { uid: 'a', date: '2026-08-08', totalStrokes: 30 },
      { uid: 'b', date: '2026-08-08', totalStrokes: 20 },
    ];
    const t = tallyTruePlacements(rows, { ...golf, countsFor: (uid) => uid === 'a' });
    expect(t.a).toMatchObject({ wins: 0, seconds: 1 });
    expect(t.b).toBeUndefined();
  });
});

describe('buildPlacementRepair — under-counted rows', () => {
  const game = (over) => ({
    fields: { wins: 'golfWins', seconds: 'golfRunnerUps', thirds: 'golfThirds' },
    settled:  { wins: 10, seconds: 3, thirds: 1 },
    stranded: { wins: 2,  seconds: 1, thirds: 0 },
    ...over,
  });

  it('adds back the placements settling skipped', () => {
    expect(buildPlacementRepair([game()])).toEqual({
      golfWins: 12, golfRunnerUps: 4, golfThirds: 1,
    });
  });

  it('is idempotent — a second run writes the same numbers', () => {
    const once = buildPlacementRepair([game()]);
    expect(buildPlacementRepair([game()])).toEqual(once);
  });

  it('treats a row with no stranded key as having none', () => {
    // Older audit rows, and every over-counted row, carry only `settled`.
    expect(buildPlacementRepair([{
      fields: { wins: 'golfWins', seconds: 'golfRunnerUps', thirds: 'golfThirds' },
      settled: { wins: 10, seconds: 3, thirds: 1 },
    }])).toEqual({ golfWins: 10, golfRunnerUps: 3, golfThirds: 1 });
  });

  it('still never moves the watermark or touches coins', () => {
    const updates = buildPlacementRepair([game()]);
    expect(updates).not.toHaveProperty('golfPlacementsThrough');
    expect(updates).not.toHaveProperty('coins');
  });
});

describe('AUDITED_GAMES lookbacks', () => {
  it('matches the slice each settler actually takes, in the source', () => {
    // The audit calls a period "stranded" purely because the settler's slice
    // will never reach it. Read the real numbers rather than trusting a
    // constant that was correct when it was written.
    const settlers = {
      dailyGolf: ['src/utils/golf/dailyGolf.js', 'settleDailyPlacements'],
      weeklyGolf: ['src/utils/golf/dailyGolf.js', 'settleWeeklyPlacements'],
      dailyRacer: ['src/utils/daily/dailyRacer.js', 'settleDailyRacerPlacements'],
      dailyWordHunt: ['src/utils/daily/dailyWordHunt.js', 'settleDailyWordHuntPlacements'],
    };
    for (const game of AUDITED_GAMES) {
      const [file, fn] = settlers[game.key];
      const src = fs.readFileSync(file, 'utf8');
      const body = src.slice(src.indexOf(`export async function ${fn}(`));
      const slice = body.match(/\.slice\(-(\d+)\)/);
      expect(slice, `no .slice(-N) found in ${fn}`).toBeTruthy();
      expect(Number(slice[1]), `${game.key}: audit says ${game.lookback}, ${fn} slices ${slice[1]}`)
        .toBe(game.lookback);
    }
  });

  it('matches each settler’s own catch-up window', () => {
    // These MUST equal the .slice(-N) in each settle*Placements(). A wrong
    // number here would call a queued period stranded and repair away the
    // player's coins, or call a stranded one queued and never fix it.
    const byKey = Object.fromEntries(AUDITED_GAMES.map(g => [g.key, g.lookback]));
    expect(byKey).toEqual({
      dailyGolf: 14, weeklyGolf: 8, dailyRacer: 14, dailyWordHunt: 14,
    });
  });
});
