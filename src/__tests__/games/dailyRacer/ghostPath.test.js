/**
 * ghostPath.test.js — the ghost car's replay lookup.
 *
 * The first test here is the one that matters: it is the crash the app
 * reported about itself on build 2.70.1.0 from /daily-racer,
 * "Cannot read properties of undefined (reading 't')", thrown inside a
 * react-three-fiber frame callback. GhostCar keeps its search position in a
 * ref that outlives the trajectory it indexes, and the trajectory is replaced
 * every time somebody sets a faster lap — which, because samples are taken on
 * a fixed 100ms clock, means replaced with a SHORTER array. The next practice
 * run then read trajectory[298] and trajectory[299] of a 280-entry array.
 *
 * So the scenario is played the way the component plays it: run a lap to the
 * end feeding each frame's index into the next, swap in a shorter ghost, and
 * start over from a fresh run's tiny elapsed.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { ghostPoseAt } from '../../../pages/games/dailyRacer/utils/ghostPath';

/** A straight-line lap of `n` samples, 100ms apart, moving 10 units per sample. */
function lap(n) {
  return Array.from({ length: n }, (_, i) => ({ t: i * 100, x: i * 10, z: 0, h: 0 }));
}

describe('a ghost swapped for a faster one mid-session', () => {
  it('does not read past the end of the new, shorter trajectory', () => {
    const slow = lap(300);           // the ghost the player raced against
    let idx = 0;
    // Play the slow ghost to the very end, exactly as useFrame does: each
    // frame's returned index becomes the next frame's starting hint.
    for (let elapsed = 0; elapsed <= 29900; elapsed += 100) {
      idx = ghostPoseAt(slow, elapsed, idx).idx;
    }
    expect(idx).toBeGreaterThan(280); // the stale index the crash needed

    // Somebody sets a faster lap. Fewer samples, same 100ms clock. The player
    // starts another practice run, so elapsed drops back to ~0 — and the
    // component still holds the index from the lap above.
    const fast = lap(280);
    const pose = ghostPoseAt(fast, 250, idx);

    expect(pose).not.toBeNull();
    // Rewound and interpolated from the new array's start, not read off its end.
    expect(pose.x).toBeCloseTo(25, 6);
    expect(pose.idx).toBe(2);
  });

  it('keeps working on every frame of the run that follows the swap', () => {
    const fast = lap(280);
    let idx = 299; // straight out of the previous, longer ghost
    for (let elapsed = 0; elapsed <= 28000; elapsed += 100) {
      const pose = ghostPoseAt(fast, elapsed, idx);
      expect(Number.isFinite(pose.x)).toBe(true);
      idx = pose.idx;
      expect(idx).toBeLessThanOrEqual(fast.length - 2);
    }
  });
});

describe('ghostPoseAt', () => {
  it('interpolates between the two samples either side of the moment', () => {
    const t = [
      { t: 0, x: 0, z: 0, h: 0 },
      { t: 100, x: 10, z: 20, h: 1 },
      { t: 200, x: 30, z: 20, h: 1 },
    ];
    const pose = ghostPoseAt(t, 50, 0);
    expect(pose.x).toBeCloseTo(5, 6);
    expect(pose.z).toBeCloseTo(10, 6);
    expect(pose.h).toBeCloseTo(0.5, 6);
  });

  it('turns the short way round when the lap crosses ±π', () => {
    const t = [
      { t: 0, x: 0, z: 0, h: Math.PI - 0.1 },
      { t: 100, x: 0, z: 0, h: -Math.PI + 0.1 },
    ];
    // Halfway between 3.04 and -3.04 the ghost should be pointing at ±π,
    // having turned 0.2 radians — not 6.08 the other way, which used to make
    // the car spin on the spot.
    const pose = ghostPoseAt(t, 50, 0);
    expect(Math.abs(pose.h)).toBeCloseTo(Math.PI, 6);
  });

  it('parks on the final sample once the recorded lap is over', () => {
    const t = lap(5);
    const pose = ghostPoseAt(t, 99999, 0);
    expect(pose.x).toBe(40);
  });

  it('rewinds when a new run starts before the index it is handed', () => {
    const t = lap(50);
    const pose = ghostPoseAt(t, 0, 30);
    expect(pose.x).toBe(0);
    expect(pose.idx).toBe(0);
  });

  it('has nothing to replay without at least two samples', () => {
    expect(ghostPoseAt(null, 0, 0)).toBeNull();
    expect(ghostPoseAt([], 0, 0)).toBeNull();
    expect(ghostPoseAt(lap(1), 0, 0)).toBeNull();
    // startedAt is null until the lights go out, so elapsed can be NaN for a
    // frame; NaN comparisons are all false and would have fallen through to
    // the interpolation with a garbage index.
    expect(ghostPoseAt(lap(10), NaN, 0)).toBeNull();
  });
});

describe('the scene delegates the lookup', () => {
  it('does not index ghost samples inside the frame loop', () => {
    // Relative to the repo root, the way fileSize/repoIntegrity read source.
    const src = fs.readFileSync('src/pages/games/dailyRacer/DailyRacerScene.jsx', 'utf8');
    // The crash was an out-of-range read in the render loop. Keeping the
    // indexing in one tested place is the fix; doing it inline again is how
    // it comes back.
    expect(src).toMatch(/ghostPoseAt\(/);
    expect(src).not.toMatch(/trajectory\[/);
  });
});
