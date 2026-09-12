/**
 * gpOffRoad.test.js — Grand Prix reports the grass too.
 *
 * "Add a rumble when the car goes off road too."
 *
 * The rumble reads `rs.offRoad` from whichever game is running. Daily Racer's
 * physics tests pin the fraction across a wide margin; this pins that Grand
 * Prix's separate step sets it at all — it borrows the road geometry but has
 * its own wall handling, and a step that skipped the assignment would leave
 * every Grand Prix race silent on the grass with nothing to say why.
 *
 * On the catalogue track, so the looped nearest-point search is the real one.
 * Its margins are the default half-unit — paint to thump in half a car width —
 * which is enough to see the fraction move and to see it hit 1 at the wall.
 */
import { describe, it, expect } from 'vitest';
import { createGpCarState, stepGpCar, wallLimitAt } from
  '../../../pages/games/grandPrix/utils/physics';
import { roadHalfAt } from '../../../pages/games/dailyRacer/utils/physics';
import { TRACKS } from '../../../pages/games/dailyRacer/utils/tracks';

const track = TRACKS[0];

const put = (rs, side) => {
  const idx = rs.nearestIdx;
  const np = rs.track.points[idx];
  const nh = rs.track.headings[idx];
  rs.car.x = np.x + Math.cos(nh) * side;
  rs.car.z = np.z + Math.sin(nh) * side;
};
const rolling = () => {
  const rs = createGpCarState(track, 3);
  rs.phase = 'racing';
  rs.startedAt = performance.now();
  rs.throttle = 1;
  for (let i = 0; i < 30; i++) stepGpCar(rs, 1 / 60);
  return rs;
};
const nudge = (rs) => stepGpCar(rs, 1 / 1000);

describe('Grand Prix and the grass', () => {
  it('starts at 0', () => {
    expect(createGpCarState(track, 3).offRoad).toBe(0);
  });

  it('is 0 on the road', () => {
    const rs = rolling();
    put(rs, 0);
    nudge(rs);
    expect(rs.offRoad).toBe(0);
  });

  it('IS SET BY THE STEP once the wheels are on the grass', () => {
    const rs = rolling();
    const idx = rs.nearestIdx;
    const road = roadHalfAt(rs.track, idx);
    const wall = wallLimitAt(rs.track, idx);
    put(rs, road + (wall - road) * 0.5);
    nudge(rs);
    expect(rs.offRoad, 'Grand Prix never reports the grass').toBeGreaterThan(0);
    expect(rs.offRoad).toBeLessThan(1);
  });

  it('reads 1 against the wall', () => {
    const rs = rolling();
    put(rs, wallLimitAt(rs.track, rs.nearestIdx) + 3);
    nudge(rs);
    expect(rs.offRoad).toBeCloseTo(1, 1);
  });
});
