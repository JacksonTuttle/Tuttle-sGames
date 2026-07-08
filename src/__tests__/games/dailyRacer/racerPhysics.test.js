import { describe, it, expect } from 'vitest';
import { TRACKS, buildTrack } from '../../../pages/games/dailyRacer/utils/tracks';
import {
  createRaceState, stepCar, formatRaceTime, nearestOnTrack,
  MAX_SPEED, GRASS_MAX,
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

  it('gets slowed and capped on the grass', () => {
    const rs = createRaceState(track);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.offRoad = true;
    // Park the car far off the road so it stays off-road while accelerating
    rs.car.x += 200;
    rs.throttle = 1;
    for (let i = 0; i < 60 * 6; i++) stepCar(rs, 1 / 60);
    expect(Math.abs(rs.car.speed)).toBeLessThanOrEqual(GRASS_MAX + 2);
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
