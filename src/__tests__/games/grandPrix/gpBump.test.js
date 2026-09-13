/**
 * gpBump.test.js — the real resolver records a bump on both cars, once.
 *
 * "Add a crash sound when you hit another car."
 *
 * carBump.test.js pins the record; this pins that resolveCarCollisions writes
 * it — for the attacker, the victim and the too-close-to-call pair alike — and
 * writes nothing for cars that never touched. A resolver that skipped the call
 * on one of its three branches would leave that kind of hit silent, and a
 * head-on is the kind people notice.
 */
import { describe, it, expect } from 'vitest';
import {
  createGpCarState, resolveCarCollisions, MAX_SPEED,
} from '../../../pages/games/grandPrix/utils/physics';
import { TRACKS } from '../../../pages/games/dailyRacer/utils/tracks';
import { BUMP_REPEAT_MS } from '../../../utils/carBump';

const track = TRACKS[0];

/** Two cars at the start line, `gap` units apart along the track's x. */
function pair(gap, aSpeed = 40, bSpeed = 40) {
  const a = createGpCarState(track, 3);
  const b = createGpCarState(track, 3);
  a.phase = 'racing'; b.phase = 'racing';
  a.car.speed = aSpeed; b.car.speed = bSpeed;
  b.car.x = a.car.x + gap;
  b.car.z = a.car.z;
  return [a, b];
}

describe('a bump between two cars', () => {
  it('starts uncounted', () => {
    expect(createGpCarState(track, 3).bumps).toBe(0);
  });

  it('IS RECORDED ON BOTH CARS when they overlap', () => {
    const [a, b] = pair(0.5);
    resolveCarCollisions([a, b], 1000);
    expect(a.bumps, 'the resolver moved the cars and recorded nothing').toBe(1);
    expect(b.bumps).toBe(1);
  });

  it('is NOT recorded for cars that never touched', () => {
    const [a, b] = pair(50);
    resolveCarCollisions([a, b], 1000);
    expect(a.bumps).toBe(0);
    expect(b.bumps).toBe(0);
  });

  it('is counted once across the frames the contact lasts', () => {
    const [a, b] = pair(0.5);
    for (let f = 0; f < 10; f++) {
      // Re-overlap each frame, the way a rub in a pass keeps the doors touching.
      b.car.x = a.car.x + 0.5; b.car.z = a.car.z;
      resolveCarCollisions([a, b], 1000 + f * 16);
    }
    expect(a.bumps, 'a rub that lasted ten frames was counted ten times').toBe(1);
  });

  it('counts a second hit after the gate', () => {
    const [a, b] = pair(0.5);
    resolveCarCollisions([a, b], 1000);
    b.car.x = a.car.x + 0.5; b.car.z = a.car.z;
    resolveCarCollisions([a, b], 1000 + BUMP_REPEAT_MS + 1);
    expect(a.bumps).toBe(2);
  });

  it('keeps the impact speed, as a fraction of top speed', () => {
    const [a, b] = pair(0.5, MAX_SPEED * 0.8, MAX_SPEED * 0.2);
    resolveCarCollisions([a, b], 1000);
    // The resolver scores the impact as the faster of the two.
    expect(a.lastBumpSpeed).toBeCloseTo(0.8, 6);
    expect(b.lastBumpSpeed).toBeCloseTo(0.8, 6);
  });

  it('records the hit whichever branch resolves it', () => {
    // Too close to call (equal speeds, nose to tail): the symmetric branch.
    const [a, b] = pair(0.5, 40, 40);
    resolveCarCollisions([a, b], 1000);
    expect(a.bumps + b.bumps).toBe(2);
    // A clear attacker: one car much faster into the other.
    const [c, d] = pair(0.5, 80, 0);
    resolveCarCollisions([c, d], 1000);
    expect(c.bumps + d.bumps).toBe(2);
  });
});
