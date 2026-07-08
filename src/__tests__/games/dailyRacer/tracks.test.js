/**
 * tracks.test.js — validates every track in the Daily Racer pool: sane
 * geometry, no NaN, checkpoints ordered and on-route, raceable lengths.
 */
import { describe, it, expect } from 'vitest';
import { TRACKS, buildTrack, TRACK_WIDTH } from '../../../pages/games/dailyRacer/utils/tracks';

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
    expect(t.length).toBeGreaterThanOrEqual(1000);
    expect(t.length).toBeLessThanOrEqual(2600);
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

  it('keeps the start and finish well separated', () => {
    const a = t.points[0], b = t.points[t.finishIdx];
    // finish must be far enough that the finish-radius can't trigger at the start
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(TRACK_WIDTH * 3);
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
