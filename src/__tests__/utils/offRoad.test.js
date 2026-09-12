/**
 * offRoad.test.js — the grass makes a sound, the road does not.
 *
 * "Add a rumble when the car goes off road too."
 *
 * The margin between the painted road edge and the barrier wall varies per
 * track segment. This pins the fraction the physics reports and the loudness
 * the audio plays for it; engineSound.test.js checks the node follows them,
 * and the physics tests check the fraction is set from the real lateral.
 */
import { describe, it, expect } from 'vitest';
import { offRoadFraction, rumbleFor, RUMBLE_MIN_SPEED } from '../../utils/offRoad';

describe('how far off the road', () => {
  it('is 0 anywhere on the road, on either side of the centreline', () => {
    expect(offRoadFraction(0, 5, 8)).toBe(0);
    expect(offRoadFraction(4.9, 5, 8)).toBe(0);
    expect(offRoadFraction(-4.9, 5, 8)).toBe(0);
    expect(offRoadFraction(5, 5, 8)).toBe(0);
  });

  it('is 1 at the wall line', () => {
    expect(offRoadFraction(8, 5, 8)).toBe(1);
    expect(offRoadFraction(-8, 5, 8)).toBe(1);
    expect(offRoadFraction(9, 5, 8)).toBe(1);
  });

  it('grows across the grass, the same on both sides', () => {
    expect(offRoadFraction(6.5, 5, 8)).toBeCloseTo(0.5, 9);
    expect(offRoadFraction(-6.5, 5, 8)).toBeCloseTo(0.5, 9);
    expect(offRoadFraction(5.75, 5, 8)).toBeLessThan(offRoadFraction(7.25, 5, 8));
  });

  it('IS 0 WHERE THERE IS NO GRASS — a wall on the road edge', () => {
    // A tight segment can put the wall at the road edge. Dividing by that
    // zero-width margin would make every frame on the segment NaN, and NaN
    // through the audio graph is a node that never plays again.
    expect(offRoadFraction(5, 5, 5)).toBe(0);
    expect(offRoadFraction(9, 5, 5)).toBe(0);
    expect(offRoadFraction(9, 6, 5)).toBe(0);
  });

  it('is 0 for rubbish input rather than NaN', () => {
    for (const bad of [NaN, undefined, null, 'wide']) {
      expect(offRoadFraction(bad, 5, 8)).toBe(0);
      expect(offRoadFraction(6, bad, 8)).toBeGreaterThanOrEqual(0);
      expect(Number.isNaN(offRoadFraction(6, 5, bad))).toBe(false);
    }
  });
});

describe('how loud the grass is', () => {
  it('is silent on the road, however fast', () => {
    expect(rumbleFor(0, 1)).toBe(0);
  });

  it('IS SILENT PARKED ON THE GRASS', () => {
    // A car sitting on a wide section at the lights, or stopped after a spin.
    // Rumble is the tyres going over the ground; it needs the going.
    expect(rumbleFor(1, 0)).toBe(0);
    expect(rumbleFor(1, RUMBLE_MIN_SPEED / 2)).toBe(0);
  });

  it('RUMBLES ON THE GRASS AT SPEED', () => {
    expect(rumbleFor(0.5, 0.8)).toBeGreaterThan(0);
    expect(rumbleFor(1, 1)).toBeCloseTo(1, 9);
  });

  it('is audible at the low speed you are doing when you have just left the road', () => {
    // Just braked, or just hit something — exactly when it is worth hearing.
    // A rumble that scaled straight with speed would be inaudible here.
    expect(rumbleFor(1, 0.1)).toBeGreaterThan(0.3);
  });

  it('gets louder the further out and the faster', () => {
    expect(rumbleFor(0.3, 0.5)).toBeLessThan(rumbleFor(0.8, 0.5));
    expect(rumbleFor(0.5, 0.3)).toBeLessThan(rumbleFor(0.5, 0.9));
  });

  it('keeps the parked threshold small enough to be about parking', () => {
    // Fixed bound: a threshold that drifted up to a quarter of top speed would
    // mute the rumble across the whole of a slow corner exit on the grass.
    expect(RUMBLE_MIN_SPEED).toBeGreaterThan(0);
    expect(RUMBLE_MIN_SPEED).toBeLessThan(0.15);
  });

  it('never leaves 0..1', () => {
    for (const o of [-1, 0, 0.5, 1, 3, NaN]) {
      for (const f of [-1, 0, 0.5, 1, 3, NaN]) {
        const r = rumbleFor(o, f);
        expect(r, `rumbleFor(${o}, ${f})`).toBeGreaterThanOrEqual(0);
        expect(r).toBeLessThanOrEqual(1);
      }
    }
  });
});
