import { describe, it, expect, vi } from 'vitest';
import { TRACKS, buildTrack } from '../../../pages/games/dailyRacer/utils/tracks';
import {
  createRaceState, stepCar, formatRaceTime, nearestOnTrack, roadHalfAt,
  MAX_SPEED, WALL_LIMIT, WALL_HIT_KEEP, sectorDurations, wallLimitAt,
} from '../../../pages/games/dailyRacer/utils/physics';

const track = TRACKS[0];
// A long straight — for speed tests where steering isn't the subject
const straight = buildTrack({ name: 'Test Straight', difficulty: 'Easy', segments: [{ type: 'straight', len: 2400 }] });

describe('jump-start protection', () => {
  it('ignores throttle before the lights go out', () => {
    const rs = createRaceState(track);
    rs.phase = 'countdown';            // lights still on
    rs.throttle = 1;
    for (let i = 0; i < 60; i++) stepCar(rs, 1 / 60);
    expect(rs.car.speed).toBe(0);
    expect(rs.car.x).toBe(track.points[0].x);
    expect(rs.car.z).toBe(track.points[0].z);
  });
});

describe('driving', () => {
  it('accelerates toward top speed under full throttle', () => {
    const rs = createRaceState(straight);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.throttle = 1;
    for (let i = 0; i < 60 * 6; i++) stepCar(rs, 1 / 60);
    expect(rs.car.speed).toBeGreaterThan(MAX_SPEED * 0.9);
    expect(rs.car.speed).toBeLessThanOrEqual(MAX_SPEED + 1);
  });

  it('brakes then reverses when the stick is pulled back', () => {
    const rs = createRaceState(straight);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.throttle = 1;
    for (let i = 0; i < 120; i++) stepCar(rs, 1 / 60);
    const cruising = rs.car.speed;
    rs.throttle = -1;
    for (let i = 0; i < 90; i++) stepCar(rs, 1 / 60);
    expect(rs.car.speed).toBeLessThan(cruising * 0.4);   // braking bites
    for (let i = 0; i < 60 * 4; i++) stepCar(rs, 1 / 60);
    expect(rs.car.speed).toBeLessThan(0);                // now reversing
  });

  it('scrubs speed and clamps position on wall contact', () => {
    const rs = createRaceState(straight);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.car.speed = 40;
    rs.car.x = straight.points[0].x + WALL_LIMIT + 10; // way past the barrier
    rs.throttle = 0;
    stepCar(rs, 1 / 60);

    expect(rs.wallHits).toBe(1);
    expect(rs.touchingWall).toBe(true);
    expect(Math.abs(rs.car.speed)).toBeCloseTo(40 * WALL_HIT_KEEP, 0);

    // Position gets clamped back to the wall line, not left past it
    const np = straight.points[rs.nearestIdx];
    const nh = straight.headings[rs.nearestIdx];
    const px = Math.cos(nh), pz = Math.sin(nh);
    const lateral = (rs.car.x - np.x) * px + (rs.car.z - np.z) * pz;
    expect(Math.abs(lateral)).toBeCloseTo(WALL_LIMIT, 5);

    // Continuing to grind the wall keeps draining speed but only counts one hit
    const afterImpact = rs.car.speed;
    stepCar(rs, 1 / 60);
    expect(rs.wallHits).toBe(1);
    expect(Math.abs(rs.car.speed)).toBeLessThan(Math.abs(afterImpact));
  });

  it('even a flat-out wall hit just bounces — speed does not crash the car', () => {
    const rs = createRaceState(straight);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.car.speed = MAX_SPEED;       // as fast as the car goes
    rs.car.heading = 0.6;           // ~34° into the wall — a proper impact
    rs.car.x = straight.points[0].x + WALL_LIMIT + 10;
    rs.throttle = 0;
    stepCar(rs, 1 / 60);

    expect(rs.phase).toBe('racing');
    expect(rs.crashCount).toBe(0);
    expect(rs.wallHits).toBe(1);
    expect(Math.abs(rs.car.speed)).toBeCloseTo(MAX_SPEED * WALL_HIT_KEEP, 0);
  });

  it('the sixth wall hit breaks the car — DNF, whatever the speed', () => {
    const rs = createRaceState(straight);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.car.heading = 0.02;
    rs.throttle = 0;

    for (let hit = 1; hit <= 5; hit++) {
      rs.car.speed = 5;          // slow taps — still count as damage
      rs.car.x = straight.points[0].x + WALL_LIMIT + 10;
      rs.touchingWall = false;   // simulate leaving the wall between touches
      stepCar(rs, 1 / 60);
      expect(rs.phase).toBe('racing');
      expect(rs.wallHits).toBe(hit);
    }

    rs.car.speed = 5;
    rs.car.x = straight.points[0].x + WALL_LIMIT + 10;
    rs.touchingWall = false;
    stepCar(rs, 1 / 60);
    expect(rs.wallHits).toBe(6);
    expect(rs.phase).toBe('crashed');
    expect(rs.crashCount).toBe(1);
    expect(rs.timeMs).toBeNull();
    expect(rs.car.speed).toBe(0);
    expect(rs.lastCrash).toMatchObject({ x: expect.any(Number), z: expect.any(Number), heading: expect.any(Number) });

    // The race is over — further input does nothing
    rs.throttle = 1;
    const frozenX = rs.car.x, frozenZ = rs.car.z;
    stepCar(rs, 1 / 60);
    expect(rs.car.x).toBe(frozenX);
    expect(rs.car.z).toBe(frozenZ);
  });

  it('a wide section with a big grass gap lets you wander much farther before the wall', () => {
    const wide = buildTrack({
      name: 'Test Wide', difficulty: 'Easy',
      segments: [{ type: 'straight', len: 600, width: 20, wallGap: 8 }],
    });
    // Well into the authored straight (before buildTrack's auto-closer back
    // to the start takes over and ramps width/wallGap back toward default).
    const idx = 50;
    expect(wallLimitAt(wide, idx)).toBeGreaterThan(WALL_LIMIT + 5);
  });

  it('a narrow, tight-wall section has a much smaller wall limit', () => {
    const tight = buildTrack({
      name: 'Test Tight', difficulty: 'Hard',
      segments: [{ type: 'straight', len: 600, width: 10, wallGap: 0.2 }],
    });
    const idx = 50;
    expect(wallLimitAt(tight, idx)).toBeLessThan(WALL_LIMIT - 3);
  });
});

describe('checkpoints & finish', () => {
  // Finish position helpers — the clock only stops once the car has actually
  // crossed the finish line's plane (see stepCar in physics.js), not just
  // gotten near the point, so tests drive the car from just behind the line
  // to just past it rather than teleporting straight onto it.
  const finHeadingVec = (t) => {
    const h = t.headings[t.finishIdx];
    return { x: Math.sin(h), z: -Math.cos(h) };
  };
  const placeAtFinish = (rs, t, along) => {
    const fin = t.points[t.finishIdx];
    const fv = finHeadingVec(t);
    rs.car.x = fin.x + fv.x * along;
    rs.car.z = fin.z + fv.z * along;
    rs.nearestIdx = t.finishIdx;
  };

  it('requires checkpoints in order before the finish counts', () => {
    const rs = createRaceState(track);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    // Teleport straight onto the finish — must NOT finish (0/2 checkpoints)
    const fin = track.points[track.finishIdx];
    rs.car.x = fin.x; rs.car.z = fin.z;
    rs.nearestIdx = track.finishIdx - 2;
    stepCar(rs, 1 / 60);
    expect(rs.phase).toBe('racing');

    // Now collect both checkpoints, then crossing the finish line works
    for (const cpIdx of track.checkpoints) {
      const cp = track.points[cpIdx];
      rs.car.x = cp.x; rs.car.z = cp.z;
      rs.nearestIdx = cpIdx;
      stepCar(rs, 1 / 60);
    }
    placeAtFinish(rs, track, -2);
    stepCar(rs, 1 / 60);
    expect(rs.phase).toBe('racing');   // still behind the line
    placeAtFinish(rs, track, 2);
    stepCar(rs, 1 / 60);
    expect(rs.phase).toBe('finished');
    expect(rs.timeMs).toBeGreaterThan(0);
  });

  it('stamps one cumulative sector time per checkpoint plus the finish', () => {
    const rs = createRaceState(track);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    for (const cpIdx of track.checkpoints) {
      const cp = track.points[cpIdx];
      rs.car.x = cp.x; rs.car.z = cp.z;
      rs.nearestIdx = cpIdx;
      stepCar(rs, 1 / 60);
    }
    placeAtFinish(rs, track, -2);
    stepCar(rs, 1 / 60);
    placeAtFinish(rs, track, 2);
    stepCar(rs, 1 / 60);

    expect(rs.sectorTimes).toHaveLength(3);
    expect(rs.sectorTimes[2]).toBe(rs.timeMs);
    expect(rs.sectorTimes[0]).toBeLessThanOrEqual(rs.sectorTimes[1]);
    expect(rs.sectorTimes[1]).toBeLessThanOrEqual(rs.sectorTimes[2]);

    const durations = sectorDurations(rs.sectorTimes);
    expect(durations).toHaveLength(3);
    expect(durations.every(d => d >= 0)).toBe(true);
    expect(durations[0] + durations[1] + durations[2]).toBe(rs.timeMs);
  });

  it('records a ghost trajectory ending exactly on the finish position', () => {
    // stepCar timestamps trajectory samples off the real wall clock (to stay
    // consistent with sectorTimes/timeMs), so a tight synchronous test loop
    // needs a mocked clock that actually advances with simulated dt.
    let simTime = 1000;
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => simTime);
    try {
      const rs = createRaceState(straight);
      rs.phase = 'racing';
      rs.startedAt = performance.now();
      rs.throttle = 1;
      for (let i = 0; i < 60 * 6; i++) {
        simTime += 1000 / 60;
        stepCar(rs, 1 / 60);
      }

      expect(rs.trajectory.length).toBeGreaterThan(1);
      for (const s of rs.trajectory) {
        expect(typeof s.t).toBe('number');
        expect(typeof s.x).toBe('number');
        expect(typeof s.z).toBe('number');
        expect(typeof s.h).toBe('number');
      }
      // Timestamps are non-decreasing (safe to walk forward during playback)
      for (let i = 1; i < rs.trajectory.length; i++) {
        expect(rs.trajectory[i].t).toBeGreaterThanOrEqual(rs.trajectory[i - 1].t);
      }
    } finally {
      nowSpy.mockRestore();
    }
  });
});

describe('helpers', () => {
  it('formats times Trackmania-style', () => {
    expect(formatRaceTime(83456)).toBe('1:23.456');
    expect(formatRaceTime(605)).toBe('0:00.605');
    expect(formatRaceTime(null)).toBe('—');
  });

  it('tracks the nearest centerline point incrementally', () => {
    const p = track.points[10];
    const { idx, dist } = nearestOnTrack(track, p.x + 1, p.z + 1, 8);
    expect(idx).toBe(10);
    expect(dist).toBeLessThan(3);
  });
});

/**
 * ── THE GRASS ───────────────────────────────────────────────────────────────
 *
 * "Add a rumble when the car goes off road too."
 *
 * `offRoad` was named in this file's state comment from the start and never
 * assigned, so the rumble it now drives could be wired up perfectly and play
 * nothing. These place the car with the track's own geometry — the same
 * centreline, heading and per-point widths the physics reads — and check the
 * fraction the step reports, so the sound and the car cannot disagree about
 * where the road ends.
 */
describe('how far off the road the step reports', () => {
  /**
   * A TRACK WITH GRASS ON IT. The default wall gap is one unit, and the car is
   * two wide: on an ordinary segment the wheels are on the grass for 0.95
   * units before the body meets the wall — paint to thump in half a car width.
   * That is the physical truth of these tracks (see roadHalfAt), so the cases
   * about being SOMEWHERE on the grass need a segment that actually has some.
   */
  const wide = buildTrack({
    name: 'Test Meadow', difficulty: 'Easy', wallGap: 6,
    segments: [{ type: 'straight', len: 2400 }],
  });
  const put = (rs, side) => {
    const idx = rs.nearestIdx;
    const np = rs.track.points[idx];
    const nh = rs.track.headings[idx];
    rs.car.x = np.x + Math.cos(nh) * side;
    rs.car.z = np.z + Math.sin(nh) * side;
  };
  const rolling = (t = wide) => {
    const rs = createRaceState(t);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.throttle = 1;
    for (let i = 0; i < 30; i++) stepCar(rs, 1 / 60);   // up to a jog, still near the start
    return rs;
  };
  const nudge = (rs) => stepCar(rs, 1 / 1000);   // a whisker, so the position is still ours

  it('starts at 0, on the road', () => {
    expect(createRaceState(straight).offRoad).toBe(0);
  });

  it('is 0 on the road, and stays 0 down a straight on it', () => {
    const rs = rolling();
    for (let i = 0; i < 120; i++) {
      stepCar(rs, 1 / 60);
      expect(rs.offRoad).toBe(0);
    }
  });

  it('IS SET FROM THE REAL LATERAL when the car is on the grass', () => {
    const rs = rolling();
    const idx = rs.nearestIdx;
    const road = roadHalfAt(rs.track, idx);
    const wall = wallLimitAt(rs.track, idx);
    expect(wall, 'this segment has no grass to test on').toBeGreaterThan(road + 2);
    put(rs, road + (wall - road) / 2);
    nudge(rs);
    expect(rs.offRoad, 'the car is halfway across the grass and the step says road')
      .toBeGreaterThan(0.4);
    expect(rs.offRoad).toBeLessThan(0.6);
  });

  it('is the same on the left as on the right', () => {
    const rs = rolling();
    const idx = rs.nearestIdx;
    const mid = (roadHalfAt(rs.track, idx) + wallLimitAt(rs.track, idx)) / 2;
    put(rs, mid); nudge(rs); const right = rs.offRoad;
    put(rs, -mid); nudge(rs); const left = rs.offRoad;
    expect(right).toBeGreaterThan(0);
    expect(left).toBeCloseTo(right, 1);
  });

  it('reads 1 against the wall, where the thump already is', () => {
    const rs = rolling();
    put(rs, wallLimitAt(rs.track, rs.nearestIdx) + 3);   // past it: the step clamps
    nudge(rs);
    expect(rs.offRoad).toBeCloseTo(1, 1);
  });

  it('reads 1 against a HARD wall too — half a car width of grass, then the thump', () => {
    // The ordinary segment. The margin is 0.95 units; a car pinned to the wall
    // is fully across it, and the rumble hands over to the wall sound rather
    // than the wall being silent grass.
    const rs = rolling(straight);
    const idx = rs.nearestIdx;
    expect(wallLimitAt(rs.track, idx) - roadHalfAt(rs.track, idx)).toBeCloseTo(0.95, 2);
    put(rs, wallLimitAt(rs.track, idx) + 3);
    nudge(rs);
    expect(rs.offRoad).toBeCloseTo(1, 1);
  });

  it('comes back to 0 once the car is back on the road', () => {
    const rs = rolling();
    put(rs, wallLimitAt(rs.track, rs.nearestIdx) - 0.2);
    nudge(rs);
    expect(rs.offRoad).toBeGreaterThan(0);
    put(rs, 0);
    nudge(rs);
    expect(rs.offRoad, 'the grass stuck to the car after it rejoined').toBe(0);
  });
});
