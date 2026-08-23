/**
 * tracks.test.js — validates every track in the Daily Racer pool: sane
 * geometry, no NaN, checkpoints ordered and on-route, raceable lengths.
 */
import { describe, it, expect } from 'vitest';
import { TRACKS, buildTrack } from '../../../pages/games/dailyRacer/utils/tracks';

describe('track pool', () => {
  it('has a healthy pool with unique names', () => {
    expect(TRACKS.length).toBeGreaterThanOrEqual(12);
    const names = TRACKS.map(t => t.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe.each(TRACKS.map(t => [t.name, t]))('%s', (_name, t) => {
  it('compiles clean geometry', () => {
    expect(t.points.length).toBeGreaterThan(50);
    for (const p of t.points) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.z)).toBe(true);
    }
  });

  it('is a raceable length (20-50s at race pace)', () => {
    expect(t.length).toBeGreaterThanOrEqual(1600);
    expect(t.length).toBeLessThanOrEqual(3600);
  });

  it('spaces its centerline evenly enough for the nearest-point search', () => {
    for (let i = 1; i < t.points.length; i++) {
      const d = Math.hypot(t.points[i].x - t.points[i - 1].x, t.points[i].z - t.points[i - 1].z);
      expect(d).toBeLessThan(12);   // the physics search window assumes tight spacing
    }
  });

  it('orders its checkpoints along the route before the finish', () => {
    expect(t.checkpoints.length).toBe(2);
    expect(t.checkpoints[0]).toBeGreaterThan(4);
    expect(t.checkpoints[1]).toBeGreaterThan(t.checkpoints[0]);
    expect(t.checkpoints[1]).toBeLessThan(t.finishIdx);
  });

  it('closes into a loop — the finish line is exactly the start line', () => {
    const a = t.points[0], b = t.points[t.finishIdx];
    // The finish check only ever evaluates after both checkpoints are
    // crossed (see stepCar in physics.js), so coinciding with the start is
    // safe — it can't false-trigger a finish at the starting line.
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.01);
    expect(Math.abs(t.headings[0] - t.headings[t.finishIdx])).toBeLessThan(0.01);
  });

  it('NEVER RUNS THROUGH ITSELF — no wall stands inside another part of the road', () => {
    expect(worstClearance(t)).toBeGreaterThanOrEqual(0);
  });
});

/**
 * ── THE "RANDOM WALLS IN THE MIDDLE OF THE TRACK" TEST ──────────────────────
 *
 * A track is a centreline plus a road width plus a wall gap. Nothing in
 * buildTrack stops the authored lap from CROSSING ITSELF: three tracks
 * shipped that way, and what a player saw was a wall standing across the
 * middle of a straight, out of nowhere, with the road carrying on behind it.
 * Verglas Veer crossed at 6% and 39% of the lap, dead square, so the wall of
 * the later section sat right through the opening straight.
 *
 * buildTrack DOES guard the closing connector against the body — but only the
 * connector, and only as far as its own last-resort fallback, which is allowed
 * to graze when nothing else clears. Neither half covers the lap crossing
 * itself, which is where all three real cases were.
 *
 * MEASURED, NOT EYEBALLED. The check is: for any two points on the route that
 * are far apart ALONG the route, is the gap between them at least the two
 * half-widths plus the two wall gaps? If it is not, one section's furniture is
 * inside the other section's driving surface.
 *
 * "Far apart along the route" is loop-aware — these are closed circuits, so
 * the start and the finish are neighbours, not a 2000-unit-long overlap. That
 * detail is the whole reason the first version of this scan reported every
 * track as broken.
 *
 * The threshold is 0 rather than something generous on purpose: measured
 * across the pool, the three broken tracks sat at −13 to −14 and every healthy
 * one at +0.1 or better. Nothing lives in between, so 0 separates them without
 * a made-up margin — and the tracks nearest the line (Driftwood Drop, Bramble
 * Bight) are fine to drive, they simply run close to themselves.
 */
const APART = 25;   // route points, ~150 units — past any legitimate hairpin

export function worstClearance(t) {
  const p = t.points, w = t.widths, g = t.wallGaps, N = p.length;
  let worst = Infinity;
  for (let i = 0; i < N; i += 1) {
    for (let j = i + 1; j < N; j += 1) {
      const along = Math.min(j - i, N - (j - i));
      if (along < APART) continue;
      const gap = Math.hypot(p[i].x - p[j].x, p[i].z - p[j].z);
      const needs = w[i] / 2 + w[j] / 2 + g[i] + g[j];
      if (gap - needs < worst) worst = gap - needs;
    }
  }
  return worst;
}

describe('the self-intersection scan itself', () => {
  // A completeness claim needs an inverted test, or it is a claim that the
  // scan runs — not that it detects anything.
  it('CATCHES A LAP THAT DOUBLES BACK THROUGH ITSELF', () => {
    const crossing = buildTrack({
      name: 'Figure Eight', difficulty: 'Hard',
      segments: [
        { type: 'straight', len: 240 },
        { type: 'turn', dir: 1, r: 40, deg: 80 },
        { type: 'straight', len: 150 },
        { type: 'turn', dir: 1, r: 45, deg: 165 },
        { type: 'straight', len: 260 },
      ],
    });
    expect(worstClearance(crossing)).toBeLessThan(0);
  });

  it('passes a plain circuit, which comes nowhere near itself', () => {
    // Three sides and a bit, left for the connector to close — a recipe that
    // lands EXACTLY back on the start line instead leaves the connector with
    // nothing to do but loop its own runways over the start, which is a
    // degenerate case rather than a self-crossing lap.
    const box = buildTrack({
      name: 'Box', difficulty: 'Easy',
      segments: [
        { type: 'straight', len: 420 }, { type: 'turn', dir: 1, r: 110, deg: 90 },
        { type: 'straight', len: 320 }, { type: 'turn', dir: 1, r: 110, deg: 90 },
        { type: 'straight', len: 420 }, { type: 'turn', dir: 1, r: 110, deg: 90 },
        { type: 'straight', len: 140 },
      ],
    });
    expect(worstClearance(box)).toBeGreaterThan(0);
  });
});

describe('buildTrack', () => {
  it('compiles a simple recipe deterministically', () => {
    const def = {
      name: 'Test', difficulty: 'Easy',
      segments: [
        { type: 'straight', len: 120 },
        { type: 'turn', dir: 1, r: 50, deg: 90 },
        { type: 'straight', len: 120 },
      ],
    };
    const a = buildTrack(def);
    const b = buildTrack(def);
    expect(a.points).toEqual(b.points);
    expect(a.length).toBeGreaterThan(300);
  });
});
