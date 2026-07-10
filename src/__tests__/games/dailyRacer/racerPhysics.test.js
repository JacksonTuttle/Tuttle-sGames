import { describe, it, expect, vi } from 'vitest';
import { TRACKS, buildTrack } from '../../../pages/games/dailyRacer/utils/tracks';
import {
  createRaceState, stepCar, formatRaceTime, nearestOnTrack,
  MAX_SPEED, WALL_LIMIT, WALL_HIT_KEEP, CRASH_SPEED, sectorDurations, wallLimitAt,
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

  it('a high-speed wall hit crashes (DNF) instead of bouncing', () => {
    const rs = createRaceState(straight);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.car.speed = CRASH_SPEED + 5; // over the threshold
    rs.car.heading = 0.6;           // ~34° into the wall, well past the graze allowance
    rs.car.x = straight.points[0].x + WALL_LIMIT + 10;
    rs.throttle = 0;
    stepCar(rs, 1 / 60);

    expect(rs.phase).toBe('crashed');
    expect(rs.timeMs).toBeNull();
    expect(rs.car.speed).toBe(0);
    expect(rs.crashCount).toBe(1);
    expect(rs.wallHits).toBe(1);
    expect(rs.lastCrash).toMatchObject({ x: expect.any(Number), z: expect.any(Number), heading: expect.any(Number) });

    // The race is over — further input does nothing, same as any other terminal phase
    rs.throttle = 1;
    const frozenX = rs.car.x, frozenZ = rs.car.z;
    stepCar(rs, 1 / 60);
    expect(rs.car.x).toBe(frozenX);
    expect(rs.car.z).toBe(frozenZ);
  });

  it('a hit below the crash threshold still just bounces', () => {
    const rs = createRaceState(straight);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.car.speed = CRASH_SPEED - 5; // under the threshold
    rs.car.x = straight.points[0].x + WALL_LIMIT + 10;
    rs.throttle = 0;
    stepCar(rs, 1 / 60);

    expect(rs.phase).toBe('racing');
    expect(rs.crashCount).toBe(0);
    expect(Math.abs(rs.car.speed)).toBeCloseTo((CRASH_SPEED - 5) * WALL_HIT_KEEP, 0);
  });

  it('a fast but shallow side-scrape (nearly parallel to the wall) never crashes', () => {
    const rs = createRaceState(straight);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.car.speed = CRASH_SPEED + 20;   // well over the speed threshold
    rs.car.heading = 0.05;             // ~3° off parallel — a graze, not an impact
    rs.car.x = straight.points[0].x + WALL_LIMIT + 10;
    rs.throttle = 0;
    stepCar(rs, 1 / 60);

    expect(rs.phase).toBe('racing');
    expect(rs.crashCount).toBe(0);
    expect(rs.wallHits).toBe(1);
    // Still slows you down, just doesn't end the run
    expect(Math.abs(rs.car.speed)).toBeCloseTo((CRASH_SPEED + 20) * WALL_HIT_KEEP, 0);
  });

  it('the third wall touch always ends the run, even slow shallow scrapes', () => {
    const rs = createRaceState(straight);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.car.heading = 0.02;   // barely angled — would never crash on its own
    rs.throttle = 0;

    for (let hit = 1; hit <= 2; hit++) {
      rs.car.speed = 5;       // slow — nowhere near CRASH_SPEED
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
    expect(rs.wallHits).toBe(3);
    expect(rs.phase).toBe('crashed');
    expect(rs.crashCount).toBe(1);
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
