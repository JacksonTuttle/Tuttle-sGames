/**
 * physics.js — Daily Racer car simulation as pure functions over a mutable
 * race-state object (rs). React-free and unit-testable, mirroring the Daily
 * Golf physics module.
 *
 * rs shape: {
 *   car: { x, z, heading, speed },
 *   phase: 'prestart' | 'countdown' | 'racing' | 'finished',
 *   throttle: bool, steer: -1..1,
 *   track, nearestIdx, cpNext, offRoad,
 *   startedAt, finishedAt, timeMs,
 * }
 *
 * Units: game units & seconds. Top speed ~92 u/s → tracks run 20-45s.
 */
import { TRACK_WIDTH, SHOULDER, WALL_GAP } from './tracks';
import { offRoadFraction } from '../../../../utils/offRoad';

export const MAX_SPEED    = 92;
export const REVERSE_MAX  = 22;     // backing up is slow, like it should be
export const ACCEL        = 0.9;    // throttle approach rate (per second, exponential)
export const BRAKE        = 3.2;    // hard decel when pulling back at speed
export const COAST_DRAG   = 0.6;    // no-throttle decel factor per second
export const STEER_RATE   = 2.1;    // rad/s at full steer, full grip
export const CP_RADIUS    = TRACK_WIDTH + 6;

// Barrier walls line both edges of the road — hitting one costs real speed.
// The wall mesh's face sits at width/2 + wallGap from centerline (see
// WallMeshes in DailyRacerScene.jsx, both now per-point); the car body is 2
// units wide (1 unit half-width), so the car's CENTER can only reach
// width/2 + wallGap - CAR_HALF_WIDTH or its outer edge would visually poke
// through the wall. Tracks can vary width/wallGap per segment (see
// tracks.js) — tight, wall-hugging sections vs. wide sections with a big
// grass margin before the wall — so this is computed per-point, not fixed.
export const CAR_HALF_WIDTH = 1.0;
export const WALL_LIMIT = TRACK_WIDTH / 2 + WALL_GAP - CAR_HALF_WIDTH - 0.05;  // default/reference
export function wallLimitAt(track, idx) {
  const width = track.widths?.[idx] ?? TRACK_WIDTH;
  const gap   = track.wallGaps?.[idx] ?? WALL_GAP;
  return width / 2 + gap - CAR_HALF_WIDTH - 0.05;
}
/**
 * The lateral at which the car's OUTER WHEELS reach the painted edge — the
 * near edge of the margin wallLimitAt marks the far edge of, in the same frame
 * (the car's centre), for the same reason it is per-point.
 *
 * IN THE CENTRE'S FRAME, NOT THE ROAD'S. The first version returned width/2,
 * where the paint ends, and every test placing a car on the grass read 0: on a
 * default segment the wall limit sits at width/2 + 1 - 1 - 0.05, which is
 * INSIDE width/2, because the body meets the wall before the centre meets the
 * paint. Measured from the centre, the wheels are on the grass from
 * width/2 - CAR_HALF_WIDTH, and the margin to the wall is the gap less the
 * clearance — 0.95 units on a default segment, a real strip on a wide one.
 * That is the physical truth of these tracks: the rumble is mostly a
 * wide-section sound, and a hard-walled section goes from paint to thump in
 * half a car width.
 */
export function roadHalfAt(track, idx) {
  return (track.widths?.[idx] ?? TRACK_WIDTH) / 2 - CAR_HALF_WIDTH;
}
/** How far onto the grass a car at this lateral is, 0..1 — the one call both
 *  games' steps make, so the road edge is defined in exactly one place. */
export function offRoadAt(track, idx, lateral) {
  return offRoadFraction(lateral, roadHalfAt(track, idx), wallLimitAt(track, idx));
}
export const WALL_HIT_KEEP = 0.4;   // a slow hit keeps 40% of your speed (bounce)
export const WALL_SCRAPE  = 1.4;    // extra drag per second while grinding

// Wall hits are about ACCUMULATED DAMAGE, not impact speed: every hit —
// however fast or slow, whatever the angle — just bounces the car (keeping
// WALL_HIT_KEEP of its speed, plus WALL_SCRAPE drag while grinding). But
// the car only takes so much: the 6th wall hit of a run breaks it — a dead
// stop and an instant DNF. Five free hits, then you're done.
export const MAX_WALL_HITS_BEFORE_CRASH = 6;

// Ghost trajectory sampling — sparse enough to keep the recorded path small
// (a ~30s lap is ~300 samples), dense enough to interpolate smoothly.
export const GHOST_SAMPLE_MS = 100;

export function createRaceState(track) {
  const h0 = track.headings[0];
  return {
    car: { x: track.points[0].x, z: track.points[0].z, heading: h0, speed: 0 },
    phase: 'prestart',
    throttle: 0,       // joystick Y: 1 = full gas, -1 = brake/reverse
    steer: 0,          // joystick X: -1 = left, 1 = right
    track,
    nearestIdx: 0,
    cpNext: 0,          // index into track.checkpoints
    finishAlongPrev: null,   // signed distance past the finish line last frame — for crossing detection
    touchingWall: false,
    offRoad: 0,           // 0 on the road, 1 at the wall line — see utils/offRoad.js
    wallHits: 0,
    crashCount: 0,
    lastCrash: null,    // { x, z, heading } of the most recent high-speed impact
    startedAt: null,
    finishedAt: null,
    timeMs: null,
    sectorTimes: [],    // cumulative ms at each checkpoint + finish (F1-style splits)
    trajectory: [],     // sampled {t,x,z,h} for ghost-car replay
    lastSampleAt: -Infinity,
  };
}

/** Converts cumulative sector-crossing timestamps into per-sector durations. */
export function sectorDurations(cumulative) {
  return cumulative.map((t, i) => (i === 0 ? t : t - cumulative[i - 1]));
}

/** Distance from (x,z) to the closest point on the centerline near idx —
 *  searches a window around the last known index so it's O(1) per frame. */
export function nearestOnTrack(track, x, z, fromIdx) {
  const pts = track.points;
  let best = Infinity, bestIdx = fromIdx;
  const lo = Math.max(0, fromIdx - 6);
  const hi = Math.min(pts.length - 1, fromIdx + 14);
  for (let i = lo; i <= hi; i++) {
    const d = Math.hypot(pts[i].x - x, pts[i].z - z);
    if (d < best) { best = d; bestIdx = i; }
  }
  return { dist: best, idx: bestIdx };
}

/**
 * Advances the car by dt seconds. Only moves while phase === 'racing' — which
 * is what makes jump-starts impossible: pressing before the lights go out
 * does nothing because the phase hasn't flipped yet.
 */
export function stepCar(rs, dt) {
  if (rs.phase !== 'racing') return;
  const car = rs.car;
  const th = Math.max(-1, Math.min(1, rs.throttle || 0));

  // Joystick Y: forward gas, or brake-then-reverse when pulled back
  if (th > 0.05) {
    const cap = MAX_SPEED * th;
    car.speed += (cap - car.speed) * Math.min(1, ACCEL * dt);
  } else if (th < -0.05) {
    if (car.speed > 1) {
      car.speed *= Math.max(0, 1 - BRAKE * dt);           // braking
    } else {
      const cap = -REVERSE_MAX * -th;                      // slow reverse
      car.speed += (cap - car.speed) * Math.min(1, ACCEL * 1.4 * dt);
    }
  } else {
    car.speed *= Math.max(0, 1 - COAST_DRAG * dt);
  }
  if (rs.touchingWall) car.speed *= Math.max(0, 1 - WALL_SCRAPE * dt);
  if (Math.abs(car.speed) < 0.05 && Math.abs(th) < 0.05) car.speed = 0;

  // Steering — slightly reduced grip at very high speed for that RL drift feel
  const absSpeed = Math.abs(car.speed);
  const grip = 1 - 0.35 * Math.min(1, absSpeed / MAX_SPEED);
  car.heading += rs.steer * STEER_RATE * grip * dt * Math.min(1, absSpeed / 12);

  // Move (speed is signed — negative backs up)
  car.x += Math.sin(car.heading) * car.speed * dt;
  car.z += -Math.cos(car.heading) * car.speed * dt;

  // Track relationship — barrier walls keep the car on the road. Crossing the
  // limit clamps you back to the wall line and scrubs most of your speed.
  const { idx } = nearestOnTrack(rs.track, car.x, car.z, rs.nearestIdx);
  rs.nearestIdx = idx;
  const np = rs.track.points[idx];
  const nh = rs.track.headings[idx];
  const px = Math.cos(nh), pz = Math.sin(nh);
  const lateral = (car.x - np.x) * px + (car.z - np.z) * pz;
  const wallLimit = wallLimitAt(rs.track, idx);
  // Named in this file's state comment from the start and never assigned
  // until the grass got a sound. A fraction, not a flag: two wheels on the
  // grass and pinned to the wall are different events. See utils/offRoad.js.
  rs.offRoad = offRoadAt(rs.track, idx, lateral);
  if (Math.abs(lateral) > wallLimit) {
    const clamped = Math.sign(lateral) * wallLimit;
    car.x = np.x + px * clamped;
    car.z = np.z + pz * clamped;
    if (!rs.touchingWall) {
      // Speed doesn't matter — every hit bounces, but the 6th one breaks
      // the car: dead stop, immediate DNF.
      rs.wallHits += 1;
      const isCrash = rs.wallHits >= MAX_WALL_HITS_BEFORE_CRASH;
      if (isCrash) {
        rs.crashCount += 1;
        rs.lastCrash = { x: car.x, z: car.z, heading: car.heading };
        rs.phase = 'crashed';
        rs.finishedAt = performance.now();
        rs.timeMs = null;
        car.speed = 0;
      } else {
        car.speed *= WALL_HIT_KEEP;
      }
    }
    rs.touchingWall = true;
  } else if (Math.abs(lateral) < wallLimit - 0.6) {
    rs.touchingWall = false;
  }

  // Checkpoints (ordered — prevents corner cutting). Each crossing (plus the
  // finish) stamps a cumulative sector time, so the run ends up with one split
  // per sector: start→CP1, CP1→CP2, CP2→finish. Skipped entirely if the wall
  // collision above just crashed the car this same tick — a crash can't
  // also count as crossing the finish line.
  if (rs.phase !== 'racing') return;
  const cps = rs.track.checkpoints;
  let justFinished = false;
  if (rs.cpNext < cps.length) {
    const cp = rs.track.points[cps[rs.cpNext]];
    if (Math.hypot(cp.x - car.x, cp.z - car.z) < CP_RADIUS) {
      rs.cpNext += 1;
      rs.sectorTimes.push(Math.round(performance.now() - rs.startedAt));
    }
  } else {
    // All checkpoints collected — the clock only stops once the car has
    // actually crossed the finish line's plane (not just gotten near the
    // point), so a fast approach can't stop the timer early. "along" is the
    // car's signed position past the line along the track's own forward
    // direction there; crossing means it flips from behind (<=0) to ahead
    // (>0) between two frames, while still roughly on the road (so cutting
    // across the extended line far off to the side doesn't count).
    const fin = rs.track.points[rs.track.finishIdx];
    const finH = rs.track.headings[rs.track.finishIdx];
    const fdx = Math.sin(finH), fdz = -Math.cos(finH);   // forward direction at the line
    const pdx = Math.cos(finH), pdz = Math.sin(finH);    // perpendicular (lateral) direction
    const dx = car.x - fin.x, dz = car.z - fin.z;
    const along = dx * fdx + dz * fdz;
    const lateral = dx * pdx + dz * pdz;
    const finWidth = rs.track.widths?.[rs.track.finishIdx] ?? TRACK_WIDTH;
    if (rs.finishAlongPrev == null) rs.finishAlongPrev = along;
    if (rs.finishAlongPrev <= 0 && along > 0 && Math.abs(lateral) < finWidth / 2 + 4) {
      rs.phase = 'finished';
      rs.finishedAt = performance.now();
      rs.timeMs = Math.max(1, Math.round(rs.finishedAt - rs.startedAt));
      rs.sectorTimes.push(rs.timeMs);
      car.speed = 0;
      justFinished = true;
    }
    rs.finishAlongPrev = along;
  }

  // Ghost trajectory sample — throttled to GHOST_SAMPLE_MS, plus always one
  // final sample right at the finish line so playback ends exactly on it.
  const nowT = performance.now() - rs.startedAt;
  if (justFinished || nowT - rs.lastSampleAt >= GHOST_SAMPLE_MS) {
    rs.trajectory.push({
      t: Math.round(nowT),
      x: Math.round(car.x * 100) / 100,
      z: Math.round(car.z * 100) / 100,
      h: Math.round(car.heading * 1000) / 1000,
    });
    rs.lastSampleAt = nowT;
  }
}

/** Formats milliseconds as m:ss.mmm (Trackmania style). */
export function formatRaceTime(ms) {
  if (ms == null) return '—';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const t = Math.floor(ms % 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(t).padStart(3, '0')}`;
}
