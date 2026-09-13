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
 *   nearestIdx, cpNext, finishAlongPrev, touchingWall, wallHits, offRoad,
 *   startedAt, finishedAt, timeMs,
 * }
 */
import {
  MAX_SPEED, REVERSE_MAX, ACCEL, BRAKE, COAST_DRAG, STEER_RATE, CP_RADIUS,
  wallLimitAt, offRoadAt,
  WALL_SCRAPE,
} from '../../dailyRacer/utils/physics';
import { TRACK_WIDTH } from '../../dailyRacer/utils/tracks';
import { noteContact } from '../../../../utils/carBump';
/**
 * THE CATCH-UP TABLE LIVES IN ITS OWN FILE. It is pure arithmetic, it is the
 * thing in here most often retuned, and it carries the two long notes that
 * explain the numbers and the alternative that was measured and rejected.
 * Re-exported so no importer — or test — has to move for a refactor of this
 * file, the same rule dayKey.js follows for the day boundary.
 */
import {
  CATCHUP_LAST_BOOST, CATCHUP_BOOST_BY_PLACE, catchupBoostFor,
} from './catchup';
export { CATCHUP_LAST_BOOST, CATCHUP_BOOST_BY_PLACE, catchupBoostFor };

/** The floor from catchup.js's note, as something a test can ask. It lives
 *  here because DRAFT_BOOST does. */
export const catchupOutrunsTheTow = () => CATCHUP_LAST_BOOST >= DRAFT_BOOST;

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
export const BUMP_SPEED_SCRUB   = 0.8;   // fraction of speed kept after any bump — the VICTIM
export const BUMP_HEADING_KICK  = 0.35;  // max heading nudge (radians) from a hard hit
export const BUMP_ATTACKER_SPEED_DROP = 25; // flat speed the ATTACKER also loses — a hit isn't free, just far cheaper than what the victim pays

// Grand Prix has no crash/DNF (see stepGpCar) — a wall hit instead caps your
// speed at this flat value on first contact. It's a cap, not a multiplier: a
// car already going slower than this feels nothing, only a hard hit at speed
// gets knocked down to it.
export const WALL_HIT_SPEED_CAP = 45;

// Slipstream: tuck in close behind another car on a STRAIGHT and the tow
// raises your top speed, letting you reel them in and set up a pass.
export const DRAFT_RANGE   = 32;    // how far behind the tow reaches (units)
export const DRAFT_LATERAL = 4;     // how directly behind you must be (units)
export const DRAFT_BOOST   = 0.15;  // +15% top speed while in the tow
export const DRAFT_LINGER_MS = 1200; // the tow carries this long after pulling out — enough to complete a pass
export const DRAFT_PASS_LOCKOUT_MS = 500; // once you're passed via a tow, no fresh tow for this long
const DRAFT_MIN_SPEED = 30;         // no tow at parade pace
const DRAFT_MAX_CURVE = 0.12;       // rad of road bend over ~24 units — beyond this it's a corner

/* How much air a clean driver leaves the car in front, and how far back it
   gives up the tow to commit to a pass. Both in track units; a car body is
   about 3.2 across, so 6 is real daylight rather than a paint-swap.

   SWEPT RATHER THAN CHOSEN, over 118 races from the back of the grid, counting
   distinct contacts where this car ran into something ahead of it:

       as shipped, no following rule    98 wins   3.53 rear-end contacts a race
       gap 6, release 12                97        1.00
       gap 6, release  9                97        1.20
       gap 4, release  9                97        2.31
       gap 8, release 16                40        1.36

   Two thirds of the contact gone for one win in 118. The 8/16 row is the
   cautious-looking one and it is the trap: back the car off far enough and it
   spends the race queueing instead of racing, which is the opposite of the
   complaint this was answering. */
const CLEAN_SAFE_GAP = 6;
const CLEAN_TOW_RELEASE = 12;

/**
 * ── HOW LONG BEFORE IT REACHES THEM IT COMMITS TO THE PASS ──────────────────
 *
 * One second of closing, and it is the whole fix for "it keeps hitting players
 * when passing".
 *
 * CLEAN_TOW_RELEASE alone is a DISTANCE, and a distance is the wrong unit for
 * this. Twelve units is ample warning when you are catching somebody at five
 * units a second and none at all when you are catching them at forty-five: in
 * the second case the car was still square behind them with a quarter of a
 * second to go, so it moved sideways and arrived at the same time it arrived
 * alongside. Measured against a car holding a fixed line, 35 overtakes across
 * seven positions on the road and five circuits:
 *
 *     pull-out at 12 units (as shipped)   26 contacts / 35 passes   97 wins
 *     ... plus 0.7s of closing            15                        98
 *     ... plus 1.0s of closing             5                        99
 *     ... plus 1.4s of closing             5                        99
 *
 * Note the wins column. This is not a trade — it wins MORE, because a pass set
 * up early is a pass completed rather than a shunt that costs both cars speed.
 *
 * It also splits the two cases by itself, which is why it is a time and not a
 * bigger distance. Against a car of similar pace the closing rate is small, the
 * floor applies, and it keeps the slipstream right up to twelve units where the
 * tow is worth having. Against something much slower — a player, most of the
 * time — the closing rate is large and it pulls out from forty units back.
 *
 * The remaining five contacts are unmoved by leaving more room alongside (7.5,
 * 9, 10.5 and 12 units all give five), so they are structural rather than a
 * clearance problem, and widening the line for them would cost room elsewhere.
 */
const CLEAN_PULLOUT_SEC = 1.0;


/** Every speed modifier for this frame, for every car on track.
 *
 *  ── WHY THE TWO BOOSTS SHARE ONE FUNCTION AND ONE NAME ─────────────────────
 *
 *  This was `updateDraftBoosts` and it did only the tow. Adding the catch-up
 *  boost as a second exported function would have meant a second call, in a
 *  fixed order, in three separate per-frame loops — the live race, the vs-AI
 *  race and the walkthrough's practice race — and the fourth screen to run a
 *  race would have called one and not the other. That is not a hypothetical
 *  failure mode in this file: the tow itself is invisible, so a screen missing
 *  the call would look completely normal and simply race wrong.
 *
 *  One pass, one name, one thing to remember. The name says what it does now
 *  rather than what it used to.
 *
 *  Sets `draftBoost` (0 or 1): 1 when a car is close behind another on a
 *  straight — and for a short LINGER after leaving the tow, so pulling out to
 *  overtake keeps the boost through the pass instead of cutting it the instant
 *  you move off the leader's line.
 *
 *  Sets `catchupBoost` (a fraction): what the car's place in the running order
 *  is worth — see catchupBoostFor.
 *
 *  Also detects a COMPLETED pass: if a car was actively drafting `other` and
 *  `other` is no longer ahead of it this frame, that draft just finished an
 *  overtake — `other` (the car that got passed) is locked out of getting a
 *  fresh tow for DRAFT_PASS_LOCKOUT_MS, so the boost can't immediately let
 *  them draft the car that just passed them and ping-pong the lead back and
 *  forth. Only passes actually driven by the tow trigger this — outbraking,
 *  cornering, or bumping someone doesn't touch anyone's lockout.
 *
 *  Call once per frame with every car on track (interpolated remote cars
 *  count — the tow doesn't care who's simulating the car ahead), before
 *  stepping the cars you simulate. */
export function updateRaceBoosts(rsList, { catchup = true } = {}) {
  const now = performance.now();
  for (const rs of rsList) {
    const prevTarget = rs._draftTarget;
    rs._draftTarget = null;
    if (prevTarget) {
      const fx0 = Math.sin(rs.car.heading), fz0 = -Math.cos(rs.car.heading);
      const dx0 = prevTarget.car.x - rs.car.x, dz0 = prevTarget.car.z - rs.car.z;
      if ((dx0 * fx0 + dz0 * fz0) <= 0) {
        prevTarget.slipstreamLockedUntil = now + DRAFT_PASS_LOCKOUT_MS;
      }
    }

    if (now < (rs.slipstreamLockedUntil || 0)) { rs.draftBoost = 0; continue; }

    /* THE LINGER IS A CLOCK, and ending it by distance was measured and
       rejected. It looks wrong — a car that drops back keeps the tow for a
       second and a bit, over a hundred units of open road with nobody near it,
       reported as "if they are out of it they still get it". But cutting it
       once the towed car is out of range costs the Verstappen difficulty its
       whole margin, because a clean-racing AI runs at a deliberate distance and
       leans on the linger far harder than a tailgating one. 118 races from the
       back of the grid, verstappen wins / hard wins:

           no distance cut (shipped)   passes, >20 clear
           cut at 1.0x DRAFT_RANGE     34 / 32
           cut at 1.5x                 27 / 43
           cut at 2.0x                 30 / 50
           cut at 3.0x                 30 / 58
           cut at 4.0x                 44 / 60

       Every threshold loses. The report is answered by the dead band below
       instead, which explains both halves of it on its own: tucked right up
       behind paid nothing while backing off paid full, which from the driver's
       seat is exactly "get in and lose it, get out and keep it". */
    rs.draftBoost = now < (rs.draftLingerUntil || 0) ? 1 : 0;
    if (rs.phase !== 'racing') { rs.draftBoost = 0; continue; }
    const car = rs.car;
    if (Math.abs(car.speed) < DRAFT_MIN_SPEED) continue;
    // Straights only: how much does the road bend just ahead of this car?
    const track = rs.track;
    const n = track.points.length;
    const iAhead = ((rs.nearestIdx || 0) + 4) % n;
    let dh = (track.headings[iAhead] ?? 0) - (track.headings[rs.nearestIdx || 0] ?? 0);
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    if (Math.abs(dh) > DRAFT_MAX_CURVE) continue;

    const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
    for (const other of rsList) {
      if (other === rs) continue;
      const dx = other.car.x - car.x, dz = other.car.z - car.z;
      const ahead = dx * fx + dz * fz;
      if (ahead <= 0 || ahead > DRAFT_RANGE) continue;
      const lat = dx * Math.cos(car.heading) + dz * Math.sin(car.heading);
      if (Math.abs(lat) > DRAFT_LATERAL) continue;
      /**
       * ── ALONGSIDE IS NOT A TOW, AND NOSE-TO-TAIL IS ────────────────────────
       *
       * This used to be `ahead < 4`, a flat distance meant to rule out a car
       * running beside you rather than in front. It ruled out the best tow in
       * the game instead: two cars touching sit CAR_COLLIDE_RADIUS * 2 = 3.2
       * units apart, and the collision resolver parks them at exactly that. So
       * tucking right up behind somebody — the thing a player does precisely to
       * get a tow, and what the boost is FOR — landed in a 0.8-unit dead band
       * and paid nothing, while backing off to five units paid full. Reported
       * as "when someone gets into slipstream, they no longer get the boost".
       *
       * The real distinction was never distance, it was direction. Nose-to-tail
       * the gap is almost all `ahead` and almost no `lat`; side by side it is
       * the other way round. Comparing the two says which it is, at any range,
       * with no magic number to fall into.
       */
      if (ahead <= Math.abs(lat)) continue;
      rs.draftBoost = 1;
      rs.draftLingerUntil = now + DRAFT_LINGER_MS;
      rs._draftTarget = other;
      break;
    }
  }

  /**
   * ── AND THE RUNNING ORDER ────────────────────────────────────────────────
   *
   * Ranked among the cars STILL RACING, not among everybody on track. Once the
   * leader crosses the line they keep driving as an obstacle (see stepGpCar),
   * and counting them would leave the new leader of the actual race collecting
   * a second-place boost while nobody is ahead of them any more. You are racing
   * the people you can still beat.
   *
   * By raceProgress, which is laps plus position around the lap — the same
   * ordering the finishing results use, so the boost a player is getting always
   * matches the position the HUD is showing them. Deriving it from anything
   * else would produce a car on +10% that the screen says is second, and a
   * mechanic that contradicts the display reads as a bug.
   */
  for (const rs of rsList) rs.catchupBoost = 0;
  // DEFAULTS TO ON, so a caller that has not heard of the setting — the
  // walkthrough's practice race, and every test written before it existed —
  // races the way the game does. Off is the deliberate choice, not the
  // accidental one.
  const contenders = catchup ? rsList.filter((rs) => rs.phase === 'racing') : [];
  if (contenders.length >= 2) {
    const order = [...contenders].sort((a, b) => raceProgress(b) - raceProgress(a));
    for (let i = 0; i < order.length; i++) {
      order[i].catchupBoost = catchupBoostFor(i + 1, order.length);
    }
  }
}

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
    raceTimeSec: 0,     // simulated seconds since lights-out (drives AI reaction delays)
    nearestIdx: 0,
    cpNext: 0,
    finishAlongPrev: null,
    touchingWall: false,
    offRoad: 0, bumps: 0, lastBumpAt: 0, lastBumpSpeed: 0,   // grass, and car-to-car contact — utils/offRoad.js, utils/carBump.js
    wallHits: 0,
    wallContactSec: 0,
    draftBoost: 0,
    catchupBoost: 0,
    draftLingerUntil: 0,
    slipstreamLockedUntil: 0,
    _draftTarget: null,
    startedAt: null,
    finishedAt: null,
    timeMs: null,
  };
}

/**
 * Take over a car that has been a GHOST, and give its lap bookkeeping the state
 * it would have had if this client had been driving it all along.
 *
 * ── WHY A CLIENT SUDDENLY OWNS A CAR IT WAS WATCHING ────────────────────────
 *
 * The host simulates every AI car; everyone else renders those cars from the
 * host's published samples. If the host's phone locks, backgrounds, or drops
 * its tunnel for long enough, the migration sweep hands host duties to another
 * player, who starts stepping four AI cars that until that moment were ghosts.
 *
 * A ghost is never stepped, so nothing ever advanced its `cpNext`: it sits at
 * 0 no matter how far round the circuit the car has been driven. The finish
 * line is only counted once every checkpoint has been collected, so the newly
 * adopted car crosses the line uncredited, then has to go all the way round
 * again to pick up the checkpoints it "missed". It loses EXACTLY ONE LAP, at a
 * moment nobody can connect to anything — reported as "at random times, during
 * hosting a grand prix, the ai will randomly be behind a lap?? Like out of no
 * where."
 *
 * The car's POSITION is trusted (it is why nearestIdx is maintained for ghosts
 * at all), so the checkpoints behind it are checkpoints it genuinely drove
 * through — crediting them is restoring a fact, not inventing one.
 *
 * On the original host at lights-out this is a no-op: a fresh car is at index 0
 * with no checkpoint behind it, which is the value it already holds.
 */
export function adoptLapState(rs) {
  const cps = rs.track?.checkpoints || [];
  let passed = 0;
  while (passed < cps.length && cps[passed] <= rs.nearestIdx) passed++;
  rs.cpNext = passed;
  // Left null on purpose rather than computed here. stepGpCar primes it from
  // the car's own position the first frame it looks, which is the same answer
  // with one less place for the finish-plane maths to be written down twice.
  rs.finishAlongPrev = null;
  return rs;
}

/** Laps completed plus fractional progress around the current lap — used to
 *  rank cars that haven't finished (higher is further ahead). */
/**
 * How far round the race a car is, as laps-plus-fraction. The number every
 * standing, gap and result is sorted by.
 *
 * ── THE TWO MECHANISMS THAT DID NOT AGREE ───────────────────────────────────
 *
 * `lapsCompleted` flips when the car crosses the finish PLANE. The fraction
 * comes from a nearest-point SEARCH over the centreline. Those are two
 * different tests and they do not flip on the same frame — and because the
 * finish line is the LAST point of the list on all 118 tracks, the fraction is
 * ~1.0 on one side of the flip and ~0.0 on the other.
 *
 * So for a frame or two at every single lap boundary the sum was a whole lap
 * wrong, in one direction or the other:
 *
 *   - the plane fires first: laps N+1, fraction still ~1.0  →  a lap AHEAD
 *   - the search wraps first: laps still N, fraction ~0.0    →  a lap BEHIND
 *
 * Measured before this guard: 130 single-frame jumps over 130,000 frames of
 * driving, the worst a clean 1.000 of a lap.
 *
 * WHY IT ONLY SHOWED ON SOMEBODY ELSE'S SCREEN: locally the bad value lasts one
 * frame and the next corrects it. But positions BROADCAST at ~10Hz, so a sample
 * taken on one of those frames is the newest thing every other player holds for
 * up to a tenth of a second — long enough to draw, long enough to re-sort.
 * Reported as "on someone else's screen it will say I am like 10 seconds behind
 * but then I would jump to first place": both directions of the same error.
 *
 * `cpNext` is the coarse answer to the same question, driven by the plane
 * rather than the search — it resets on the crossing and climbs through the
 * lap — so where the two disagree, the search is the one that has slipped.
 */
export function raceProgress(rs) {
  /**
   * THE TWO ENDS, THE SAME MISTAKE. The grid is laid out BEHIND the finish
   * line — the last point of the list — so a car that has not started read as
   * ~1.0, a whole lap done. And a finished car keeps driving on purpose (see
   * stepGpCar) so it does not block the line, so its raw progress kept
   * climbing past the laps it had actually completed. Neither is ambiguous.
   */
  // ONE LINE COVERS BOTH: a car on the grid has lapsCompleted 0, so this
  // returns 0, and a finished car returns exactly the laps it completed. A
  // separate `phase === 'prestart'` branch was written first and was dead —
  // sabotaging it changed nothing, which is how it was caught.
  if (rs.phase !== 'racing') return rs.lapsCompleted;

  const pts = rs.track.points;
  let frac = pts.length > 1 ? rs.nearestIdx / (pts.length - 1) : 0;
  const cps = rs.track.checkpoints;
  if (cps?.length) {
    /**
     * ONLY WITHIN A WHISKER OF THE LINE. The first version used `frac > 0.5`,
     * and cpNext === 0 is true for a WHOLE LAP if a car misses a checkpoint —
     * so any car that clipped one and then passed halfway had its progress
     * flattened to zero for the rest of the lap. A guard for a two-frame
     * mismatch has no business firing in the middle of a lap.
     *
     * The mismatch only exists while the search and the plane disagree, and
     * they are a couple of car lengths apart, so the window is the last and
     * first few per cent of the list and nothing else.
     */
    // Lap counted at the plane, search still back at the end of the list.
    if (rs.cpNext === 0 && frac > 0.9) frac = 0;
    // Search already wrapped to the start, plane has not fired yet.
    else if (rs.cpNext >= cps.length && frac < 0.1) frac = 1;
  }
  return rs.lapsCompleted + frac;
}

/** Advances one car by dt seconds. Mirrors Daily Racer's stepCar, but loops
 *  the lap instead of ending the run on the first finish-line crossing.
 *
 *  Cars that have already FINISHED keep stepping too (movement + wall
 *  contact only, lap/checkpoint tracking skipped below) — the caller is
 *  expected to hand a finished car AI input every frame instead of leaving
 *  it under human/idle control, so it keeps driving the track rather than
 *  parking dead at the finish line and blocking everyone still racing. */
export function stepGpCar(rs, dt) {
  if (rs.phase !== 'racing' && rs.phase !== 'finished') return;
  rs.raceTimeSec = (rs.raceTimeSec || 0) + dt;
  const car = rs.car;
  const th = Math.max(-1, Math.min(1, rs.throttle || 0));

  if (th > 0.05) {
    // A slipstream tow and a catch-up boost (see updateRaceBoosts) both
    // raise the speed cap
    //
    // ADDITIVE, NOT MULTIPLICATIVE. A car last on the road and in a tow gets
    // 1 + 0.15 + 0.10 = 115, not 92 x 1.15 x 1.10 = 116. The difference is one
    // unit and nobody would feel it; the reason to pick addition anyway is that
    // it is the version a player can do in their head from the two numbers the
    // walkthrough gives them, and a mechanic nobody can predict is a mechanic
    // that reads as the game cheating.
    const cap = MAX_SPEED * th
      * (1 + DRAFT_BOOST * (rs.draftBoost || 0) + (rs.catchupBoost || 0));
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
  rs.offRoad = offRoadAt(rs.track, idx, lateral);   // the grass — see Daily Racer's stepCar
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
      if (car.speed > WALL_HIT_SPEED_CAP) car.speed = WALL_HIT_SPEED_CAP;
      else if (car.speed < -WALL_HIT_SPEED_CAP) car.speed = -WALL_HIT_SPEED_CAP;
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

  // Lap/checkpoint tracking only matters while still racing — a finished car
  // just keeps driving (see the doc comment above) without re-triggering any
  // of this.
  if (rs.phase !== 'racing') return;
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
      }
    }
    rs.finishAlongPrev = along;
  }
}

/** Called once, right when the race is being called over, for any car that
 *  hasn't crossed the line yet but should get an official result anyway
 *  (AI cars never DNF — see the results logic in GrandPrixRace.jsx /
 *  GrandPrixAIGame.jsx). Rather than leaving it ranked by raw progress with
 *  no time, this "fast forwards" it to a finish: extrapolates the pace it
 *  had actually been running (elapsed time / laps-plus-progress so far) out
 *  across its remaining distance, and marks it finished with that estimated
 *  time. A car with barely any progress yet (e.g. still on lap 1) would
 *  otherwise blow up that division, so the progress used as the pace
 *  denominator is floored at a small value instead of the true (near-zero)
 *  figure. */
export function fastForwardToFinish(rs) {
  if (rs.phase === 'finished') return;
  const now = performance.now();
  const elapsedMs = Math.max(1, now - (rs.startedAt ?? now));
  const progress = raceProgress(rs);
  const paceMsPerLap = elapsedMs / Math.max(0.15, progress);
  const remainingLaps = Math.max(0, rs.totalLaps - progress);
  rs.timeMs = Math.max(1, Math.round(elapsedMs + paceMsPerLap * remainingLaps));
  rs.lapsCompleted = rs.totalLaps;
  rs.finishedAt = now;
  rs.phase = 'finished';
}

/** Flat speed loss, decaying toward (never past) zero — used for the
 *  attacker's share of a bump, which unlike the victim's isn't a fraction of
 *  whatever speed they happened to be carrying. */
function dropSpeedFlat(speed, amount) {
  if (speed > 0) return Math.max(0, speed - amount);
  if (speed < 0) return Math.min(0, speed + amount);
  return speed;
}

// In online play, each racer's own client resolves collisions locally
// against the OTHER car's network-delayed position (see the jitter buffer
// in GrandPrixRace.jsx) — so the two closing speeds fed into the attacker
// call below are never quite the same numbers on both screens. When the
// gap between them is wide (a clear rear-end or T-bone) that noise doesn't
// matter, the outcome is obvious either way. But during an actual side-by-
// side PASS — the single most common time cars touch — the two cars are
// nearly the same speed by definition, so a small, network-driven wobble
// can flip who "wins" the coin flip on each screen: one player sees a clean
// pass, the other sees themselves get shoved backward out of it. Below this
// margin the contact is too close to call, so both cars get the same, much
// gentler treatment instead of a lopsided one — that keeps the two screens
// looking basically the same even when they don't agree on the exact numbers.
export const BUMP_ATTACKER_MARGIN = 10; // closing-speed edge required to call a clear attacker

/** Pairwise "bump" resolution for every car in the race (O(n²), fine for a
 *  handful of cars). Overlapping cars are pushed apart along the line
 *  between their centers.
 *
 *  Bumps are ASYMMETRIC when one car clearly drove into the other: whichever
 *  car has more of its own velocity pointed AT the other one (by more than
 *  BUMP_ATTACKER_MARGIN) is the attacker. The other car (the one that got
 *  hit) is the one that gets shoved out of the way, spun off-line, and has
 *  its speed scrubbed by a PERCENTAGE (BUMP_SPEED_SCRUB) — the harder they
 *  were going, the more they lose. The attacker keeps its line and heading
 *  (no push, no spin) but still pays a flat BUMP_ATTACKER_SPEED_DROP off its
 *  own speed — ramming someone costs you something too, just far less than
 *  what the victim pays, so it's still worth doing but not a free weapon.
 *
 *  When it's too close to call (see BUMP_ATTACKER_MARGIN above), both cars
 *  get an even, symmetric version of the same treatment instead. Cars of any
 *  phase (including already-finished ones) still act as solid obstacles. */
export function resolveCarCollisions(cars, now = performance.now()) {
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

      // Whoever is closing in on the other faster (along the line between
      // them) drove into this contact — they're the attacker, if the edge
      // is clear enough to call (see BUMP_ATTACKER_MARGIN above).
      const vax = Math.sin(a.heading) * a.speed, vaz = -Math.cos(a.heading) * a.speed;
      const vbx = Math.sin(b.heading) * b.speed, vbz = -Math.cos(b.heading) * b.speed;
      const aClosing = vax * nx + vaz * nz;        // A's speed toward B
      const bClosing = -(vbx * nx + vbz * nz);     // B's speed toward A
      const edge = aClosing - bClosing;

      const impactSpeed = Math.max(Math.abs(a.speed), Math.abs(b.speed));
      const kick = Math.min(1, impactSpeed / MAX_SPEED) * BUMP_HEADING_KICK;
      // Counted here, above the three branches, so no kind of hit is silent.
      noteContact(cars[i], cars[j], impactSpeed / MAX_SPEED, now);

      if (Math.abs(edge) < BUMP_ATTACKER_MARGIN) {
        a.x -= nx * overlap / 2; a.z -= nz * overlap / 2;
        b.x += nx * overlap / 2; b.z += nz * overlap / 2;
        const aSide = Math.cos(a.heading) * nx + Math.sin(a.heading) * nz;
        const bSide = Math.cos(b.heading) * -nx + Math.sin(b.heading) * -nz;
        a.heading -= (kick / 2) * Math.sign(aSide || 1);
        b.heading -= (kick / 2) * Math.sign(bSide || 1);
        a.speed *= BUMP_SPEED_SCRUB;
        b.speed *= BUMP_SPEED_SCRUB;
        continue;
      }

      if (edge > 0) {
        // B is the victim: pushed the full overlap, speed scrubbed, spun off.
        b.x += nx * overlap; b.z += nz * overlap;
        const bSide = Math.cos(b.heading) * -nx + Math.sin(b.heading) * -nz;
        b.heading -= kick * Math.sign(bSide || 1);
        b.speed *= BUMP_SPEED_SCRUB;
        a.speed = dropSpeedFlat(a.speed, BUMP_ATTACKER_SPEED_DROP);
      } else {
        a.x -= nx * overlap; a.z -= nz * overlap;
        const aSide = Math.cos(a.heading) * nx + Math.sin(a.heading) * nz;
        a.heading -= kick * Math.sign(aSide || 1);
        a.speed *= BUMP_SPEED_SCRUB;
        b.speed = dropSpeedFlat(b.speed, BUMP_ATTACKER_SPEED_DROP);
      }
    }
  }
}

// topSpeedFrac caps the AI's straight-line top speed as a fraction of
// MAX_SPEED (the fastest a human can drive): hard drives flat out — the same
// ceiling a human has — medium is held back a bit, easy more so.
//
// ── WHERE "VERSTAPPEN" GETS ITS TIME, AND WHERE IT DOES NOT ─────────────────
//
// `hard` was ALREADY at topSpeedFrac 1.0 and reactionSec 0 before this level
// existed, so there was nothing left to take from the straights: a faster AI
// had to be a BETTER DRIVER, not a faster car. That is the constraint this
// whole profile is built around, and it is not merely a matter of taste —
// MAX_SPEED is the ceiling a human has, and an opponent that exceeded it
// would not be hard, it would be broken. Every one of these numbers is a
// driving skill a person could in principle match:
//
//   apexBias      takes a RACING LINE instead of the centreline — wide in,
//                 clip the apex, drift out. Same road, longer radius, higher
//                 corner speed, and it is essentially the whole of the gain.
//
// ── maxThrottleTurn 0.92, AND IT SHIPPED AT 1.0 ────────────────────────────
//
// Reported by the owner, playing it: "a lot of crashes happen". They were
// right, and the cause was the one number in this profile that looked like the
// point of it.
//
// maxThrottleTurn is how much throttle the AI will still carry through the
// bend, and setting it to 1.0 does not mean "brave" — read the expression it
// feeds, `topSpeedFrac * (1 - curveSeverity * (1 - maxThrottleTurn))`, and at
// 1.0 the whole correction multiplies out to nothing. The car NEVER lifts for
// a corner, at any severity, on any track. It was flat out from lights to flag
// with the late-braking bound as its only defence, so every bit of tracking
// error arrived at the barrier. This repo has learned the same thing once
// before, in the Daily Racer walkthrough, which shipped a scene claiming full
// throttle was not the fastest way round; that claim was false about the car
// and this one was false about the driver.
//
// Measured over one flying lap on all 118 tracks, and a four-car race on 40:
//
//     1.00 (shipped)   10 solo wall hits   +0.83s a lap   6.85 walls a race
//     0.95              9                  +0.52s         6.35
//     0.92              0                  +0.42s         6.40
//     hard (0.90)       2                  --             5.90
//
// brakeAngleThresh went 0.85 -> 1.2 in the same pass, which is what buys back
// most of the pace the lift costs: it widens what counts as a corner worth
// lifting for, so the car eases only for the bends that need it instead of for
// every kink. 1.6 was tried and put a wall contact back.
//
// It is a CLIFF, not a dial — 0.93 puts four wall hits back and 0.94 puts nine
// back — so 0.92 is a chosen edge rather than a round number, and moving it up
// even a hundredth undoes this.
//
// The cost is real and worth stating: the level is less dominant than it was,
// +0.35s a lap over hard instead of +0.83s. That is the right trade, because
// an opponent advertised as driving perfectly and visibly grinding the
// barriers is not a hard opponent, it is a broken one — which is exactly how
// it was reported.
//
// apexBias stays at 1.0. Narrowing the racing line was the other obvious lever
// and it made contact WORSE in traffic (6.97 at 0.8, 7.10 at 0.6): a narrower
// line puts four cars on the same piece of road, and they bump each other into
// the barriers instead.
//   drafts        it will sit in a tow instead of pulling out of it early.
//                 The same +15% any player gets, taken deliberately.
//
// ── THE THING THAT SOUNDED RIGHT AND MEASURED WRONG ────────────────────────
//
// This profile also carried a `cornerMargin`, and it is worth recording why it
// is not here any more. Every level brakes for a corner whose speed limit is
// radius × STEER_RATE × 0.7 — a 30% margin below the grip the tyres actually
// have — so "Verstappen brakes later, at 0.82" is the obvious next lever and it
// reads perfectly well in a comment. Benched over all 118 tracks it was a loss:
//
//     margin 0.70   +0.83s a lap vs hard    10 wall hits    0 tracks slower
//     margin 0.74   +1.01s a lap            55 wall hits    5 tracks slower
//     margin 0.82   +1.04s a lap           146 wall hits   13 tracks slower
//
// The extra tenth of entry speed buys a wall, and a wall caps you at
// WALL_HIT_SPEED_CAP (45) — less than half of MAX_SPEED. So on real circuits
// the later braking made the "perfect" AI SLOWER than `hard` on more than a
// dozen of them, which is the opposite of the feature. The margin stays at the
// 0.7 everybody else uses, and the racing line does the work.
//
// The two remaining fields are defaulted at the point of use rather than
// repeated on easy/medium/hard, so adding this level did not touch a single
// number belonging to the three that already existed — which is what makes
// "the existing difficulties are unchanged" a fact rather than a hope, and the
// bench confirmed their lap times are identical to the millisecond.
const AI_PROFILES = {
  easy:   { lookahead: 8,  maxThrottleTurn: 0.60, brakeAngleThresh: 0.25, reactionSec: 1.0,  topSpeedFrac: 0.72 },
  medium: { lookahead: 12, maxThrottleTurn: 0.78, brakeAngleThresh: 0.35, reactionSec: 0.45, topSpeedFrac: 0.86 },
  hard:   { lookahead: 18, maxThrottleTurn: 0.90, brakeAngleThresh: 0.50, reactionSec: 0,    topSpeedFrac: 1.0 },
  verstappen: {
    lookahead: 24, maxThrottleTurn: 0.92, brakeAngleThresh: 1.2, reactionSec: 0,
    topSpeedFrac: 1.0, apexBias: 1.0, drafts: true, cleanRacing: true,
  },
};

/** AI driver. Steering is Stanley-style centerline tracking — align with the
 *  road's direction at the nearest point plus a cross-track correction — so
 *  the AI physically CANNOT cut a corner: it follows the road's arc instead
 *  of aiming straight at a point around the bend (the old pure-pursuit
 *  approach chorded corners and drove head-first into the inside wall).
 *  The lookahead is still used for two things: braking (slow down when the
 *  road curves sharply ahead) and wall recovery (aim back at the racing
 *  line). `difficulty` tunes how far ahead it looks and how hard it's
 *  willing to stay on the throttle through a corner.
 *
 *  Pass every car on track as `others` and the AI also OVERTAKES: with a
 *  car in its path ahead it offsets its target line to whichever side is
 *  open instead of driving into the back of them. */
export function computeGpAIInput(rs, difficulty = 'medium', others = []) {
  const profile = AI_PROFILES[difficulty] || AI_PROFILES.medium;

  // Start reaction: hard launches the instant the lights go out, medium
  // hesitates a beat, easy is caught napping — human racers with a sharp
  // launch gain real ground off the line.
  if ((rs.raceTimeSec || 0) < profile.reactionSec) {
    return { throttle: 0, steer: 0 };
  }

  const track = rs.track;
  const pts = track.points;
  const n = pts.length;
  const car = rs.car;
  // Lookahead wraps around the loop (multi-lap racing) — clamping at the
  // last point instead would leave the target BEHIND the car right after
  // the start/finish line, stalling the AI there between laps.
  const lookIdx = (rs.nearestIdx + profile.lookahead) % n;
  const target = pts[lookIdx];

  const toTargetHeading = Math.atan2(target.x - car.x, -(target.z - car.z));
  let diff = toTargetHeading - car.heading;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  // Wall recovery: while grinding a wall, forget corner braking — steer hard
  // at the lookahead point and floor it so the escalating peel-off tilt in
  // stepGpCar has speed to work with. Without this, an AI pinned mid-corner
  // crawled along the barrier for the whole turn.
  if (rs.touchingWall) {
    return { throttle: 1, steer: Math.max(-1, Math.min(1, diff * 3)) };
  }

  // Steering = feedforward + feedback. The feedforward term applies exactly
  // the steer a corner's curvature demands at the current speed (pure
  // feedback alone only steers in proportion to error ALREADY accumulated —
  // at speed the car drifted way off-line before the correction grew strong
  // enough, and met the outside wall first). Stanley-style feedback then
  // trims heading/lateral residuals, so the AI hugs the centerline through
  // corners instead of chording into a wall.
  const nh = track.headings[rs.nearestIdx] ?? car.heading;
  const iAhead = (rs.nearestIdx + 3) % n;
  let dhAhead = (track.headings[iAhead] ?? nh) - nh;
  while (dhAhead > Math.PI) dhAhead -= Math.PI * 2;
  while (dhAhead < -Math.PI) dhAhead += Math.PI * 2;
  const kappa = dhAhead / 18;                       // road curvature (rad/unit, ~3 points × 6 units)
  const grip = 1 - 0.35 * Math.min(1, Math.abs(car.speed) / MAX_SPEED);
  const effRate = STEER_RATE * grip * Math.min(1, Math.abs(car.speed) / 12);
  const steerFF = effRate > 1e-4 ? (car.speed * kappa) / effRate : 0;

  let headingErr = nh - car.heading;
  while (headingErr > Math.PI) headingErr -= Math.PI * 2;
  while (headingErr < -Math.PI) headingErr += Math.PI * 2;
  const np = pts[rs.nearestIdx];
  const latOff = (car.x - np.x) * Math.cos(nh) + (car.z - np.z) * Math.sin(nh);

  // Overtaking: if another car sits in this AI's path just ahead, don't
  // drive into its gearbox — track a line offset to whichever side of it is
  // open (away from its side of the road, flipping if a third car blocks
  // that side, staying clear of the walls). If BOTH sides are blocked, lift
  // slightly and hold position.
  let desiredLat = 0;
  let boxedIn = false;
  /* Hoisted out of the overtake block below so the BRAKING section can see it
     too. Before this, the only thing the AI ever braked for was the shape of
     the road — there was no following-distance term anywhere in the file, at
     any difficulty. Measured: 6 units behind a car doing 25 while doing 92, it
     asked for full throttle. */
  let leadCar = null;
  let leadAhead = Infinity;
  let leadLat = 0;
  const roomLimit = wallLimitAt(track, rs.nearestIdx) - 3;

  /**
   * ── THE RACING LINE ────────────────────────────────────────────────────
   *
   * Every other difficulty tracks the CENTRELINE, which is why they are all
   * beatable by a human who knows to go wide before a corner: the centreline
   * through a bend is the tightest arc on offer, and the tightest arc has the
   * lowest speed limit. Out-in-out uses the width of the road to stretch that
   * radius, and it is the one skill that separates a fast driver from a
   * flat-out one.
   *
   * `inside` is how hard the road bends AT the car, `coming` how hard it
   * bends at the lookahead, both signed (positive = right-hand bend, since
   * increasing heading rotates the direction vector toward the road's right
   * normal — the same convention latOff is measured in).
   *
   *   in a steady bend  inside ≈ coming ≈ ±1  → sit on the INSIDE, at the apex
   *   straight, bend ahead  inside 0, coming ±1 → swing to the OUTSIDE for entry
   *   genuine straight  both 0 → centreline, exactly as before
   *
   * The `(1 - |inside|)` factor is what stops the two terms fighting: the
   * entry swing fades out as the car actually reaches the bend, so it does
   * not keep pulling the car to the outside at the apex. Without it the line
   * oscillated across the road through long constant-radius corners, which
   * costs more time than the line saves.
   *
   * K_REF is a curvature that counts as "a proper corner" — about the arc of
   * a 45-unit-radius turn. Anything sharper is already clamped to the full
   * offset, so hairpins do not ask for a line wider than the road.
   */
  if (profile.apexBias) {
    const K_REF = 1 / 45;
    const hFarLine = track.headings[lookIdx] ?? nh;
    let dhLine = hFarLine - nh;
    while (dhLine > Math.PI) dhLine -= Math.PI * 2;
    while (dhLine < -Math.PI) dhLine += Math.PI * 2;
    const clamp1 = (v) => Math.max(-1, Math.min(1, v));
    const inside = clamp1(kappa / K_REF);
    const coming = clamp1(dhLine / (profile.lookahead * 6) / K_REF);
    desiredLat = clamp1(inside - 0.6 * coming * (1 - Math.abs(inside)))
      * roomLimit * profile.apexBias;
  }

  if (others && others.length > 1) {
    const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
    const rx = Math.cos(car.heading), rz = Math.sin(car.heading);
    for (const o of others) {
      const oc = o.car || o;
      if (oc === car) continue;
      const dx = oc.x - car.x, dz = oc.z - car.z;
      const ahead = dx * fx + dz * fz;
      if (ahead < 3 || ahead > 30) continue;
      if (Math.abs(dx * rx + dz * rz) > 4) continue;   // not actually in my path
      if (ahead < leadAhead) { leadAhead = ahead; leadCar = oc; }
    }
    if (leadCar) {
      leadLat = (leadCar.x - np.x) * Math.cos(nh) + (leadCar.z - np.z) * Math.sin(nh);
      const sideBlocked = (s) => others.some((o2) => {
        const c2 = o2.car || o2;
        if (c2 === car || c2 === leadCar) return false;
        const dx2 = c2.x - car.x, dz2 = c2.z - car.z;
        const ah2 = dx2 * fx + dz2 * fz;
        const sd2 = dx2 * rx + dz2 * rz;
        return ah2 > -6 && ah2 < 26 && Math.sign(sd2) === s && Math.abs(sd2) < 7;
      });
      /**
       * ── TAKE THE TOW FIRST, THEN PULL OUT ──────────────────────────────
       *
       * Every other difficulty offsets to one side the instant a car appears
       * within 30 units ahead, which means it is never DIRECTLY behind
       * anybody and therefore never once gets a slipstream — the tow needs
       * you within DRAFT_LATERAL (4 units) of their line. They give up the
       * biggest single speed advantage in the game by trying to overtake too
       * early, which is exactly the mistake the Grand Prix walkthrough was
       * written to stop a player making.
       *
       * So this level sits in the dirty air while the tow is doing the work
       * and only moves offline once it is close enough for the pass to
       * finish. DRAFT_LINGER_MS keeps the boost alive for 1.2s after pulling
       * out, which is what makes the late move the right one.
       *
       * ONLY ON A STRAIGHT, because the tow does not work in corners — see
       * updateRaceBoosts — so tucking in through a bend would be giving up
       * the racing line for a boost that is not there.
       *
       * ── AND IT LETS GO EARLIER THAN IT USED TO ──────────────────────────
       *
       * The release was 9 units, which is about two car lengths, and it is
       * what made this level sit square in the back of anything slower. On a
       * probe at 10 units behind a car doing 25 while doing 92 it steered
       * 0.00 — dead straight at them — where `hard` at least steered aside.
       * Reported as "I want it to feel like racing instead of hitting
       * people", and that is the line it was tucked into. It now commits to
       * the pass from further back.
       */
      const closingOnLead = Math.max(1, Math.abs(car.speed) - Math.abs(leadCar.speed || 0));
      const pullOutAt = Math.max(CLEAN_TOW_RELEASE, closingOnLead * CLEAN_PULLOUT_SEC);
      const towing = profile.drafts
        && leadAhead > pullOutAt
        && Math.abs(kappa) < 1 / 90
        && Math.abs(car.speed) > DRAFT_MIN_SPEED;
      if (towing) {
        desiredLat = Math.max(-roomLimit, Math.min(roomLimit, leadLat));
      } else {
        let side = leadLat > 0 ? -1 : 1;   // pass on the emptier half of the road
        if (sideBlocked(side)) side = -side;
        if (sideBlocked(side)) {
          boxedIn = true;                  // nowhere to go — hold station
        } else {
          // 7.5 units center-to-center leaves real air between the cars
          // (bodies touch at ~3.2) so a pass doesn't scrape their sides
          desiredLat = Math.max(-roomLimit, Math.min(roomLimit, leadLat + side * 7.5));
        }
      }
    }
  }

  const crossPull = Math.atan2(-1.4 * (latOff - desiredLat), Math.max(10, Math.abs(car.speed)));
  const steer = Math.max(-1, Math.min(1, steerFF + (headingErr + crossPull) * 1.6));

  // Late, physics-precise braking. For each point in the lookahead, the arc
  // there caps speed at ~radius × STEER_RATE (0.7 leaves a modest tracking
  // margin), and braking decays speed at BRAKE/s — so the car may carry
  // exactly `cornerSpeed + BRAKE × distance` right now and still make the
  // corner. Braking only fires when that bound is actually violated, so the
  // AI stays flat-out until the real braking point instead of crawling the
  // last hundred units into every turn (which made it trivially easy to
  // out-brake and pass).
  let allowedNow = Infinity;
  for (let k = 1; k <= profile.lookahead; k++) {
    const i0 = (rs.nearestIdx + k - 1) % n;
    const i1 = (rs.nearestIdx + k) % n;
    let d = track.headings[i1] - track.headings[i0];
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    if (Math.abs(d) < 1e-4) continue;
    const radius = 6 / Math.abs(d);                       // points are ~6 units apart
    const cornerSpeed = Math.max(18, radius * STEER_RATE * 0.7);
    const dist = Math.max(0, (k - 1) * 6 - 8);            // brake a touch before the arc
    allowedNow = Math.min(allowedNow, cornerSpeed + BRAKE * dist);
  }
  /**
   * ── AND DO NOT DRIVE INTO THE BACK OF ANYBODY ────────────────────────────
   *
   * The same bounded-approach form as the corner bound above, applied to the
   * car ahead instead of to an arc: I may be going exactly as fast as they
   * are, plus whatever braking can wash off over the gap I have left. Close
   * from any speed while there is room; be matched to them by the time the gap
   * is down to CLEAN_SAFE_GAP.
   *
   * ── ONLY WHEN IT IS NOT ALREADY GOING AROUND ────────────────────────────
   *
   * Both conditions are load-bearing and the first version had neither, which
   * made this level win ZERO races out of 118: braking from 40 units back while
   * still sitting on the leader's line, it settled into a stand-off — brake,
   * drop back, allowance grows, accelerate, close, brake — and never got past
   * anything for the whole race. A following-distance rule that fires while
   * you are pulling out to overtake is not caution, it is a handbrake.
   *
   * So it applies only when the car has NOT committed to a different line
   * (`goingAround`), and only inside the distance where it would have given up
   * the tow anyway. Outside that it races; inside it, it waits.
   *
   * Gated on the profile because it changes how a car drives, and the other
   * three difficulties are load-bearing — their lap times are asserted to the
   * millisecond. It is also the right shape for this level specifically: the
   * one that deliberately parks itself in another car's slipstream is the one
   * that most needs to know when to lift out of it. That barging is cheap is a
   * deliberate property of Grand Prix for PLAYERS (see BUMP_ATTACKER_SPEED_DROP
   * and the walkthrough scene about it); a driver advertised as perfect should
   * not be taking it.
   */
  const goingAround = leadCar && Math.abs(desiredLat - leadLat) > 4;
  if (profile.cleanRacing && leadCar && !goingAround && leadAhead < CLEAN_TOW_RELEASE) {
    const theirSpeed = Math.abs(leadCar.speed || 0);
    const room = Math.max(0, leadAhead - CLEAN_SAFE_GAP);
    allowedNow = Math.min(allowedNow, theirSpeed + BRAKE * room);
  }

  if (Math.abs(car.speed) > allowedNow) {
    return { throttle: -1, steer };
  }

  // Otherwise: how sharply does the road bend between here and the
  // lookahead? Ease off proportionally (difficulty tunes how much).
  const hFar = track.headings[lookIdx] ?? nh;
  let curveDiff = hFar - nh;
  while (curveDiff > Math.PI) curveDiff -= Math.PI * 2;
  while (curveDiff < -Math.PI) curveDiff += Math.PI * 2;
  const curveSeverity = Math.min(1, Math.abs(curveDiff) / profile.brakeAngleThresh);
  let throttle = profile.topSpeedFrac * (1 - curveSeverity * (1 - profile.maxThrottleTurn));
  if (boxedIn) throttle = Math.min(throttle, 0.8);   // traffic ahead on both sides — lift a touch

  return { throttle, steer };
}
