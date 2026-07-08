import { describe, it, expect } from 'vitest';
import { TRACKS, buildTrack } from '../../../pages/games/dailyRacer/utils/tracks';
import {
  createRaceState, stepCar, formatRaceTime, nearestOnTrack,
  MAX_SPEED, WALL_LIMIT, WALL_HIT_KEEP, sectorDurations,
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
});

describe('checkpoints & finish', () => {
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

    // Now collect both checkpoints, then the finish works
    for (const cpIdx of track.checkpoints) {
      const cp = track.points[cpIdx];
      rs.car.x = cp.x; rs.car.z = cp.z;
      rs.nearestIdx = cpIdx;
      stepCar(rs, 1 / 60);
    }
    rs.car.x = fin.x; rs.car.z = fin.z;
    rs.nearestIdx = track.finishIdx - 2;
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
    const fin = track.points[track.finishIdx];
    rs.car.x = fin.x; rs.car.z = fin.z;
    rs.nearestIdx = track.finishIdx - 2;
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
