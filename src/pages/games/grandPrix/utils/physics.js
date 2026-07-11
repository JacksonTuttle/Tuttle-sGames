/**
 * physics.js — Grand Prix multi-car racing. Reuses Daily Racer's per-car
 * movement/wall-collision math directly (that module stays untouched — it's
 * a live, already-tuned solo engine) and adds what a multi-car, multi-lap
 * race needs on top: lap counting instead of a single finish, car-to-car
 * "bump" collisions, and a pure-pursuit AI driver.
 *
 * There is no crash/DNF in Grand Prix — wall hits just slow the car (see
 * stepGpCar), so 'crashed' never occurs and every car races to the end.
 *
 * rs shape: {
 *   car: { x, z, heading, speed },
 *   phase: 'prestart' | 'racing' | 'finished',
 *   throttle: -1..1, steer: -1..1,
 *   track, totalLaps, lapsCompleted, lapTimes, lapStartedAt,
 *   nearestIdx, cpNext, finishAlongPrev, touchingWall, wallHits,
 *   startedAt, finishedAt, timeMs,
 * }
 */
import {
  MAX_SPEED, REVERSE_MAX, ACCEL, BRAKE, COAST_DRAG, STEER_RATE, CP_RADIUS,
  wallLimitAt,
  WALL_HIT_KEEP, WALL_SCRAPE,
} from '../../dailyRacer/utils/physics';
import { TRACK_WIDTH } from '../../dailyRacer/utils/tracks';

export { MAX_SPEED, wallLimitAt };

/** Loop-aware version of Daily Racer's nearestOnTrack. Daily Racer's search
 *  window never wraps past the last centerline point because a time-trial
 *  run ENDS at the finish line — but Grand Prix cars keep going for the next
 *  lap. Without wrapping, the tracked index stays pinned at the end of the
 *  loop after lap 1, the wall clamp measures the car against the wrong part
 *  of the track (an invisible "ghost wall" right past the start/finish), and
 *  AI cars stall against it because their lookahead target ends up behind
 *  them. Searching modulo the point count makes the loop seamless. */
export function nearestOnTrackLooped(track, x, z, fromIdx) {
  const pts = track.points;
  const n = pts.length;
  let best = Infinity, bestIdx = fromIdx;
  for (let off = -6; off <= 14; off++) {
    const i = ((fromIdx + off) % n + n) % n;
    const d = Math.hypot(pts[i].x - x, pts[i].z - z);
    if (d < best) { best = d; bestIdx = i; }
  }
  return { dist: best, idx: bestIdx };
}

// Cars bump each other like bumper cars, not brick walls — a hit knocks both
// cars around (lose some speed, get spun a bit off-line) rather than one
// just passing through the other or stopping dead.
export const CAR_COLLIDE_RADIUS = 1.6;
export const BUMP_SPEED_SCRUB   = 0.8;   // fraction of speed kept after any bump
export const BUMP_HEADING_KICK  = 0.35;  // max heading nudge (radians) from a hard hit

export function createGpCarState(track, totalLaps) {
  const h0 = track.headings[0];
  return {
    car: { x: track.points[0].x, z: track.points[0].z, heading: h0, speed: 0 },
    phase: 'prestart',
    throttle: 0,
    steer: 0,
    track,
    totalLaps,
    lapsCompleted: 0,
    lapTimes: [],
    lapStartedAt: null,
    nearestIdx: 0,
    cpNext: 0,
    finishAlongPrev: null,
    touchingWall: false,
    wallHits: 0,
    wallContactSec: 0,
    startedAt: null,
    finishedAt: null,
    timeMs: null,
  };
}

/** Laps completed plus fractional progress around the current lap — used to
 *  rank cars that haven't finished (higher is further ahead). */
export function raceProgress(rs) {
  const pts = rs.track.points;
  const frac = pts.length > 1 ? rs.nearestIdx / (pts.length - 1) : 0;
  return rs.lapsCompleted + frac;
}

/** Advances one car by dt seconds. Mirrors Daily Racer's stepCar, but loops
 *  the lap instead of ending the run on the first finish-line crossing. */
export function stepGpCar(rs, dt) {
  if (rs.phase !== 'racing') return;
  const car = rs.car;
  const th = Math.max(-1, Math.min(1, rs.throttle || 0));

  if (th > 0.05) {
    const cap = MAX_SPEED * th;
    car.speed += (cap - car.speed) * Math.min(1, ACCEL * dt);
  } else if (th < -0.05) {
    if (car.speed > 1) {
      car.speed *= Math.max(0, 1 - BRAKE * dt);
    } else {
      const cap = -REVERSE_MAX * -th;
      car.speed += (cap - car.speed) * Math.min(1, ACCEL * 1.4 * dt);
    }
  } else {
    car.speed *= Math.max(0, 1 - COAST_DRAG * dt);
  }
  if (rs.touchingWall) car.speed *= Math.max(0, 1 - WALL_SCRAPE * dt);
  if (Math.abs(car.speed) < 0.05 && Math.abs(th) < 0.05) car.speed = 0;

  const absSpeed = Math.abs(car.speed);
  const grip = 1 - 0.35 * Math.min(1, absSpeed / MAX_SPEED);
  car.heading += rs.steer * STEER_RATE * grip * dt * Math.min(1, absSpeed / 12);

  car.x += Math.sin(car.heading) * car.speed * dt;
  car.z += -Math.cos(car.heading) * car.speed * dt;

  const { idx } = nearestOnTrackLooped(rs.track, car.x, car.z, rs.nearestIdx);
  rs.nearestIdx = idx;
  const np = rs.track.points[idx];
  const nh = rs.track.headings[idx];
  const px = Math.cos(nh), pz = Math.sin(nh);
  const lateral = (car.x - np.x) * px + (car.z - np.z) * pz;
  const wallLimit = wallLimitAt(rs.track, idx);
  // Unlike Daily Racer, Grand Prix has NO crash/DNF: every wall hit — any
  // speed, any angle, human or AI — just slows the car and the race goes
  // on. Instead of bouncing (mirroring the heading threw cars right across
  // the track, and could leave a slow car rotated nose-into-wall with no
  // steering authority to recover — the "AI just stops racing" bug), the
  // into-wall heading component is removed so the car SLIDES along the
  // wall, with a slight inward tilt so it drifts back onto the road on its
  // own. Runs every contact frame, not just the first touch, so a car can
  // never end up pointed into the barrier.
  if (Math.abs(lateral) > wallLimit) {
    const clamped = Math.sign(lateral) * wallLimit;
    car.x = np.x + px * clamped;
    car.z = np.z + pz * clamped;
    if (!rs.touchingWall) {
      rs.wallHits += 1;
      car.speed *= WALL_HIT_KEEP;
    }
    let rel = car.heading - nh;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    const alongSign = Math.abs(rel) <= Math.PI / 2 ? 1 : -1;
    const along = alongSign === 1 ? nh : nh + Math.PI;
    const speedSign = car.speed >= 0 ? 1 : -1;
    // The inward tilt grows the longer contact lasts — a quick graze barely
    // deflects, but a car pinned on the outside of a curving wall (where the
    // wall keeps bending back INTO its slide path — this made AI cars grind
    // a whole corner) gets peeled off harder every frame until it's free.
    rs.wallContactSec = (rs.wallContactSec || 0) + dt;
    const tilt = 0.12 + Math.min(0.45, rs.wallContactSec * 0.9);
    car.heading = along - Math.sign(lateral) * speedSign * alongSign * tilt;
    rs.touchingWall = true;
  } else if (Math.abs(lateral) < wallLimit - 0.6) {
    rs.touchingWall = false;
    rs.wallContactSec = 0;
  }

  const cps = rs.track.checkpoints;
  if (rs.cpNext < cps.length) {
    const cp = rs.track.points[cps[rs.cpNext]];
    if (Math.hypot(cp.x - car.x, cp.z - car.z) < CP_RADIUS) {
      rs.cpNext += 1;
    }
  } else {
    const fin = rs.track.points[rs.track.finishIdx];
    const finH = rs.track.headings[rs.track.finishIdx];
    const fdx = Math.sin(finH), fdz = -Math.cos(finH);
    const pdx = Math.cos(finH), pdz = Math.sin(finH);
    const dx = car.x - fin.x, dz = car.z - fin.z;
    const along = dx * fdx + dz * fdz;
    const lateral2 = dx * pdx + dz * pdz;
    const finWidth = rs.track.widths?.[rs.track.finishIdx] ?? TRACK_WIDTH;
    if (rs.finishAlongPrev == null) rs.finishAlongPrev = along;
    if (rs.finishAlongPrev <= 0 && along > 0 && Math.abs(lateral2) < finWidth / 2 + 4) {
      const now = performance.now();
      const lapMs = Math.round(now - (rs.lapStartedAt ?? rs.startedAt));
      rs.lapTimes.push(lapMs);
      rs.lapStartedAt = now;
      rs.lapsCompleted += 1;
      rs.cpNext = 0;
      if (rs.lapsCompleted >= rs.totalLaps) {
        rs.phase = 'finished';
        rs.finishedAt = now;
        rs.timeMs = Math.max(1, Math.round(now - rs.startedAt));
        car.speed = 0;
      }
    }
    rs.finishAlongPrev = along;
  }
}

/** Pairwise "bump" resolution for every car in the race (O(n²), fine for a
 *  handful of cars). Overlapping cars are pushed apart along the line
 *  between their centers and each gets a speed scrub + a small heading kick
 *  away from the point of impact, so a hit can knock you off your line or
 *  into a wall — the whole point of "bump into each other to win". Cars of
 *  any phase (including already-finished ones) still act as solid obstacles. */
export function resolveCarCollisions(cars) {
  const minDist = CAR_COLLIDE_RADIUS * 2;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i].car, b = cars[j].car;
      let dx = b.x - a.x, dz = b.z - a.z;
      let dist = Math.hypot(dx, dz);
      if (dist >= minDist) continue;
      if (dist < 0.001) { dx = 0.001; dz = 0; dist = 0.001; }
      const nx = dx / dist, nz = dz / dist;
      const overlap = minDist - dist;
      a.x -= nx * overlap / 2; a.z -= nz * overlap / 2;
      b.x += nx * overlap / 2; b.z += nz * overlap / 2;

      const impactSpeed = Math.max(Math.abs(a.speed), Math.abs(b.speed));
      const kick = Math.min(1, impactSpeed / MAX_SPEED) * BUMP_HEADING_KICK;
      const aSide = Math.cos(a.heading) * nx + Math.sin(a.heading) * nz;
      const bSide = Math.cos(b.heading) * -nx + Math.sin(b.heading) * -nz;
      a.heading -= kick * Math.sign(aSide || 1);
      b.heading -= kick * Math.sign(bSide || 1);
      a.speed *= BUMP_SPEED_SCRUB;
      b.speed *= BUMP_SPEED_SCRUB;
    }
  }
}

const AI_PROFILES = {
  easy:   { lookahead: 8,  maxThrottleTurn: 0.55, brakeAngleThresh: 0.25 },
  medium: { lookahead: 12, maxThrottleTurn: 0.75, brakeAngleThresh: 0.35 },
  hard:   { lookahead: 18, maxThrottleTurn: 0.92, brakeAngleThresh: 0.50 },
};

/** Pure-pursuit AI driver: steer toward a lookahead point on the track
 *  centerline, throttle down proportional to how sharply the track curves
 *  between here and there. `difficulty` tunes how far ahead it looks and
 *  how hard it's willing to brake for a corner (easy = short lookahead,
 *  brakes early and hard; hard = long lookahead, barely lifts). */
export function computeGpAIInput(rs, difficulty = 'medium') {
  const profile = AI_PROFILES[difficulty] || AI_PROFILES.medium;
  const track = rs.track;
  const pts = track.points;
  const n = pts.length;
  // Lookahead wraps around the loop (multi-lap racing) — clamping at the
  // last point instead would leave the target BEHIND the car right after
  // the start/finish line, stalling the AI there between laps.
  const lookIdx = (rs.nearestIdx + profile.lookahead) % n;
  const target = pts[lookIdx];
  const car = rs.car;

  const toTargetHeading = Math.atan2(target.x - car.x, -(target.z - car.z));
  let diff = toTargetHeading - car.heading;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const steer = Math.max(-1, Math.min(1, diff * 2));

  // Wall recovery: while grinding a wall, forget corner braking — steer hard
  // at the lookahead point and floor it so the escalating peel-off tilt in
  // stepGpCar has speed to work with. Without this, an AI pinned mid-corner
  // crawled along the barrier for the whole turn.
  if (rs.touchingWall) {
    return { throttle: 1, steer: Math.max(-1, Math.min(1, diff * 3)) };
  }

  const curveIdx = (rs.nearestIdx + Math.round(profile.lookahead / 2)) % n;
  const hNear = track.headings[rs.nearestIdx] ?? car.heading;
  const hFar = track.headings[curveIdx] ?? hNear;
  let curveDiff = hFar - hNear;
  while (curveDiff > Math.PI) curveDiff -= Math.PI * 2;
  while (curveDiff < -Math.PI) curveDiff += Math.PI * 2;
  const curveSeverity = Math.min(1, Math.abs(curveDiff) / profile.brakeAngleThresh);
  const throttle = 1 - curveSeverity * (1 - profile.maxThrottleTurn);

  return { throttle, steer };
}
