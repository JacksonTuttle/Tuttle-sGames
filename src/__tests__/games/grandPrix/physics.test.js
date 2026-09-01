import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { TRACKS, buildTrack } from '../../../pages/games/dailyRacer/utils/tracks';
import { WALL_LIMIT } from '../../../pages/games/dailyRacer/utils/physics';
import {
  createGpCarState, stepGpCar, resolveCarCollisions, computeGpAIInput, raceProgress,
  nearestOnTrackLooped, updateRaceBoosts, CAR_COLLIDE_RADIUS, MAX_SPEED, DRAFT_BOOST,
  fastForwardToFinish, catchupBoostFor, CATCHUP_LAST_BOOST, CATCHUP_BOOST_BY_PLACE,
  catchupOutrunsTheTow,
  wallLimitAt,
} from '../../../pages/games/grandPrix/utils/physics';
import { computeResults, startingGridPosition, formatGap, GAP_PACE } from '../../../pages/games/grandPrix/utils/roomLogic';

const track = TRACKS[0];
const straight = buildTrack({ name: 'Test Straight', difficulty: 'Easy', segments: [{ type: 'straight', len: 2400 }] });

function crossFinish(rs, t, along) {
  const h = t.headings[t.finishIdx];
  const fv = { x: Math.sin(h), z: -Math.cos(h) };
  const fin = t.points[t.finishIdx];
  rs.car.x = fin.x + fv.x * along;
  rs.car.z = fin.z + fv.z * along;
  rs.nearestIdx = t.finishIdx;
}

function collectCheckpointsAndFinish(rs, t) {
  for (const cpIdx of t.checkpoints) {
    const cp = t.points[cpIdx];
    rs.car.x = cp.x; rs.car.z = cp.z;
    rs.nearestIdx = cpIdx;
    stepGpCar(rs, 1 / 60);
  }
  crossFinish(rs, t, -2);
  stepGpCar(rs, 1 / 60);
  crossFinish(rs, t, 2);
  stepGpCar(rs, 1 / 60);
}

describe('stepGpCar laps', () => {
  it('loops instead of ending on the first finish crossing, until totalLaps', () => {
    const rs = createGpCarState(track, 3);
    rs.phase = 'racing';
    rs.startedAt = performance.now();

    collectCheckpointsAndFinish(rs, track);
    expect(rs.phase).toBe('racing');
    expect(rs.lapsCompleted).toBe(1);
    expect(rs.cpNext).toBe(0);
    expect(rs.lapTimes).toHaveLength(1);

    collectCheckpointsAndFinish(rs, track);
    expect(rs.phase).toBe('racing');
    expect(rs.lapsCompleted).toBe(2);

    collectCheckpointsAndFinish(rs, track);
    expect(rs.phase).toBe('finished');
    expect(rs.lapsCompleted).toBe(3);
    expect(rs.timeMs).toBeGreaterThan(0);
    expect(rs.lapTimes).toHaveLength(3);
  });

  it('keeps driving once finished instead of parking dead at the line', () => {
    // A finished car isn't done being stepped — the caller keeps feeding it
    // (AI) input so it clears out of the way instead of sitting at the
    // finish line for everyone still racing.
    const rs = createGpCarState(track, 1);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    collectCheckpointsAndFinish(rs, track);
    expect(rs.phase).toBe('finished');
    const { x, z } = rs.car;
    rs.throttle = 1;
    for (let i = 0; i < 30; i++) stepGpCar(rs, 1 / 60);
    expect(rs.car.x !== x || rs.car.z !== z).toBe(true);
  });

  it('a finished car does not re-trigger lap/finish tracking', () => {
    const rs = createGpCarState(track, 1);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    collectCheckpointsAndFinish(rs, track);
    expect(rs.phase).toBe('finished');
    const lapsAtFinish = rs.lapsCompleted;
    const timeAtFinish = rs.timeMs;
    rs.throttle = 1;
    for (let i = 0; i < 300; i++) stepGpCar(rs, 1 / 60); // drive on well past a lap's worth
    expect(rs.phase).toBe('finished');
    expect(rs.lapsCompleted).toBe(lapsAtFinish);
    expect(rs.timeMs).toBe(timeAtFinish);
  });

  it('a prestart car never moves', () => {
    const rs = createGpCarState(track, 1);
    const { x, z } = rs.car;
    rs.throttle = 1;
    stepGpCar(rs, 1 / 60);
    expect(rs.car.x).toBe(x);
    expect(rs.car.z).toBe(z);
  });
});

describe('stepGpCar walls — no crashes, ever', () => {
  it('a high-speed, sharply-angled wall hit bounces instead of crashing', () => {
    const rs = createGpCarState(straight, 3);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.car.speed = 80; // a hard, fast impact
    rs.car.heading = 0.6;
    rs.car.x = straight.points[0].x + WALL_LIMIT + 10;
    stepGpCar(rs, 1 / 60);

    expect(rs.phase).toBe('racing');
    expect(rs.wallHits).toBe(1);
    expect(Math.abs(rs.car.speed)).toBeGreaterThan(0); // still moving
  });

  it('slides along the wall instead of bouncing across the track', () => {
    const rs = createGpCarState(straight, 3);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.car.speed = 60;
    rs.car.heading = 0.6;   // angled toward the +x wall on a straight (track heading 0)
    rs.car.x = straight.points[0].x + WALL_LIMIT + 10;
    stepGpCar(rs, 1 / 60);

    // No mirror bounce: the into-wall component is removed, leaving the car
    // roughly wall-parallel with only a slight inward tilt — never still
    // pointed into the wall, never flung across the track.
    expect(rs.car.heading).toBeLessThanOrEqual(0);
    expect(Math.abs(rs.car.heading)).toBeLessThan(0.25);
  });

  it('many repeated wall touches never end the run', () => {
    const rs = createGpCarState(straight, 3);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    for (let hit = 1; hit <= 10; hit++) {
      rs.car.speed = 80;
      rs.car.heading = 0.5;
      rs.car.x = straight.points[0].x + WALL_LIMIT + 10;
      rs.touchingWall = false;
      stepGpCar(rs, 1 / 60);
      expect(rs.phase).toBe('racing');
    }
    expect(rs.wallHits).toBe(10);
  });

  it('an AI car pinned against the wall recovers within a second', () => {
    // Regression: AI cars could grind a curving barrier for a whole corner.
    // With the escalating peel-off tilt + AI recovery input, sustained wall
    // contact must end fast.
    const rs = createGpCarState(straight, 3);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.car.speed = 30;
    rs.car.heading = 0.4;
    rs.car.x = straight.points[0].x + WALL_LIMIT + 10; // slam into the wall
    stepGpCar(rs, 1 / 60);
    expect(rs.touchingWall).toBe(true);

    let freeAt = null;
    for (let i = 0; i < 60 && freeAt == null; i++) {
      const { throttle, steer } = computeGpAIInput(rs, 'medium');
      rs.throttle = throttle; rs.steer = steer;
      stepGpCar(rs, 1 / 60);
      if (!rs.touchingWall) freeAt = i;
    }
    expect(freeAt).not.toBeNull();      // off the wall within 60 frames (1s)
    expect(Math.abs(rs.car.speed)).toBeGreaterThan(5); // and still moving
  });

  it('escapes the wall after a hard hit instead of staying pinned', () => {
    const rs = createGpCarState(straight, 3);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.car.speed = 80;
    rs.car.heading = 0.7;
    rs.car.x = straight.points[0].x + WALL_LIMIT + 10;
    rs.throttle = 1;
    // First step: hit + bounce. Then keep driving for a second.
    for (let i = 0; i < 60; i++) stepGpCar(rs, 1 / 60);

    // The car should have come off the wall (not still grinding it)
    expect(rs.touchingWall).toBe(false);
    expect(Math.abs(rs.car.speed)).toBeGreaterThan(5);
  });
});

describe('lap wrap-around (multi-lap loop tracking)', () => {
  it('nearestOnTrackLooped wraps past the finish instead of pinning at the last point', () => {
    // Car has just crossed the line: physically near points[2], but its
    // tracked index is still at the very end of the loop from last lap.
    const n = track.points.length;
    const p = track.points[2];
    const { idx } = nearestOnTrackLooped(track, p.x, p.z, n - 2);
    expect(idx).toBeLessThan(20); // wrapped to the start of the loop, not stuck at n-1
  });

  it('starting a new lap does not teleport the car back to the end of the lap', () => {
    // Regression: with the unwrapped search, the wall clamp measured the car
    // against the pinned last point and snapped it back to the start/finish
    // area ("ghost wall") on the first wall math after completing a lap.
    const n = track.points.length;
    const rs = createGpCarState(track, 3);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.lapStartedAt = performance.now();
    rs.nearestIdx = n - 2;             // stale index from the previous lap
    rs.car.x = track.points[3].x;      // physically well into the new lap
    rs.car.z = track.points[3].z;
    rs.car.heading = track.headings[3];
    rs.car.speed = 50;
    stepGpCar(rs, 1 / 60);

    const dist = Math.hypot(rs.car.x - track.points[3].x, rs.car.z - track.points[3].z);
    expect(dist).toBeLessThan(5);      // still where it was driving, not snapped away
    expect(rs.nearestIdx).toBeLessThan(20);
    expect(rs.wallHits).toBe(0);       // centerline driving — no phantom wall hit
  });

  it('AI lookahead wraps at the end of the loop so the target is ahead, not behind', () => {
    const n = track.points.length;
    const rs = createGpCarState(track, 3);
    rs.raceTimeSec = 30;  // mid-race — past the start-reaction window
    rs.nearestIdx = n - 1;
    rs.car.x = track.points[n - 1].x;
    rs.car.z = track.points[n - 1].z;
    rs.car.heading = track.headings[n - 1];
    const { throttle, steer } = computeGpAIInput(rs, 'medium');
    expect(Number.isFinite(throttle)).toBe(true);
    expect(Number.isFinite(steer)).toBe(true);
    expect(throttle).toBeGreaterThan(0);
    // The loop closes smoothly (position + heading match at the seam), so the
    // wrapped lookahead target should be roughly straight ahead — near-zero
    // steer — instead of the hard swerve a pinned-behind target produces.
    expect(Math.abs(steer)).toBeLessThan(0.9);
  });
});

describe('raceProgress', () => {
  it('increases with laps completed and centerline position', () => {
    const rs = createGpCarState(track, 5);
    // phase MATTERS now — see the lap-boundary cases below. This fixture meant
    // "a car mid-race" and only ever said so by implication.
    rs.phase = 'racing';
    rs.lapsCompleted = 2;
    rs.nearestIdx = Math.floor(track.points.length / 2);
    const p = raceProgress(rs);
    expect(p).toBeGreaterThan(2);
    expect(p).toBeLessThan(3);
  });

  /**
   * ── THE LAP BOUNDARY, WHICH IS WHERE THIS WENT WRONG ──────────────────────
   *
   * lapsCompleted flips when the car crosses the finish PLANE; the fraction
   * comes from a nearest-point SEARCH. Two different tests, and they do not
   * flip on the same frame — and the finish line is the LAST point of the list
   * on all 118 tracks, so the fraction is ~1.0 on one side and ~0.0 on the
   * other. For a frame or two every lap, the sum was a whole lap out.
   *
   * Locally that is 16ms and invisible. But positions BROADCAST at ~10Hz, so a
   * sample taken on one of those frames is the newest thing every other player
   * holds for up to a tenth of a second — long enough to draw, long enough to
   * re-sort the standings. Reported as "on someone else's screen it will say I
   * am like 10 seconds behind but then I would jump to first place": both
   * directions of the same off-by-one-lap.
   */
  const atBoundary = (over) => {
    const rs = createGpCarState(track, 5);
    rs.phase = 'racing';
    rs.nearestIdx = over ? track.points.length - 1 : 0;
    return rs;
  };

  it('DOES NOT FLATTEN A CAR THAT MISSED A CHECKPOINT', () => {
    /**
     * The regression the first version of the guard shipped in this very file.
     *
     * cpNext resets to 0 at the line and climbs as checkpoints are passed — but
     * a car that clips one and misses it keeps cpNext at 0 for the WHOLE lap.
     * The guard was `cpNext === 0 && frac > 0.5`, so that car's progress
     * collapsed to its lap count from halfway round, and it read as making no
     * progress at all for the rest of the lap.
     */
    const rs = createGpCarState(track, 5);
    rs.phase = 'racing';
    rs.lapsCompleted = 2;
    rs.cpNext = 0;                                    // missed the first checkpoint
    rs.nearestIdx = Math.floor(track.points.length * 0.6);
    expect(raceProgress(rs), 'a car that missed a checkpoint stopped making progress')
      .toBeGreaterThan(2.5);
  });

  it('DOES NOT REPORT A LAP AHEAD when the plane fires before the search wraps', () => {
    // Crossed the line — lap counted, cpNext reset — but the nearest point is
    // still the last one in the list, so the raw fraction is 1.0.
    const rs = atBoundary(true);
    rs.lapsCompleted = 1;
    rs.cpNext = 0;
    expect(raceProgress(rs), 'a car that just crossed the line is a lap ahead')
      .toBeCloseTo(1, 5);
  });

  it('DOES NOT REPORT A LAP BEHIND when the search wraps before the plane fires', () => {
    // The mirror image: past the last point so the search has wrapped to 0,
    // but the crossing has not registered, so the lap has not been counted.
    const rs = atBoundary(false);
    rs.lapsCompleted = 1;
    rs.cpNext = track.checkpoints.length;   // all checkpoints done — final sector
    expect(raceProgress(rs), 'a car about to cross the line is a lap behind')
      .toBeCloseTo(2, 5);
  });

  it('leaves an ordinary mid-lap position alone', () => {
    // The guard must not fire anywhere but the boundary, or it would flatten
    // every position in the middle of the lap onto 0 or 1.
    const rs = createGpCarState(track, 5);
    rs.phase = 'racing';
    rs.lapsCompleted = 1;
    rs.nearestIdx = Math.floor(track.points.length * 0.4);
    rs.cpNext = 1;
    expect(raceProgress(rs)).toBeGreaterThan(1.3);
    expect(raceProgress(rs)).toBeLessThan(1.5);
  });

  it('puts a car on the GRID at zero, not at a full lap', () => {
    /**
     * The grid is laid out BEHIND the finish line, which is the last point of
     * the list — so every car sitting on it read as ~1.0, a whole lap done.
     *
     * HONEST NOTE ON WHAT THIS PINS: the outcome, not one guard. A car on the
     * grid is caught by BOTH the phase check and the boundary check (cpNext
     * starts at 0 and its raw fraction is ~1.0), so removing either one alone
     * leaves this passing. It fails only with the whole reconciliation gone,
     * which is the state that shipped. Kept as an outcome assertion rather
     * than dressed up as something sharper than it is.
     */
    const rs = createGpCarState(track, 5);
    rs.nearestIdx = track.points.length - 2;
    expect(rs.phase).toBe('prestart');
    expect(raceProgress(rs), 'a car that has not started has raced a lap').toBe(0);
  });

  it('holds a FINISHED car at exactly the laps it completed', () => {
    // A finished car keeps driving on purpose, so it does not park across the
    // line and block everyone still racing — so its nearestIdx keeps moving
    // and its progress used to keep climbing past the race distance.
    const rs = createGpCarState(track, 3);
    rs.phase = 'finished';
    rs.lapsCompleted = 3;
    rs.nearestIdx = Math.floor(track.points.length * 0.7);
    expect(raceProgress(rs)).toBe(3);
  });

  it('NEVER JUMPS A WHOLE LAP WHILE A CAR IS DRIVING', () => {
    /**
     * The end-to-end version, and the one that actually found this. Drive a
     * car and watch progress frame by frame: it must never move further in one
     * frame than a car can travel. Before the reconciliation this logged 130
     * jumps over 130,000 frames, the worst a clean 1.000 of a lap.
     */
    const rs = createGpCarState(track, 4);
    rs.phase = 'racing';
    rs.aiLevel = 'normal';
    const p0 = track.points[0];
    rs.car.x = p0.x; rs.car.z = p0.z; rs.car.heading = track.headings[0];
    rs.nearestIdx = 0;
    let prev = raceProgress(rs);
    let worst = 0;
    for (let f = 0; f < 9000 && rs.phase === 'racing'; f++) {
      const inp = computeGpAIInput(rs, [rs]);
      rs.throttle = inp.throttle; rs.steer = inp.steer;
      stepGpCar(rs, 1 / 60);
      const now = raceProgress(rs);
      worst = Math.max(worst, Math.abs(now - prev));
      prev = now;
    }
    expect(rs.lapsCompleted, 'the car never completed a lap, so nothing was tested')
      .toBeGreaterThan(1);
    expect(worst, 'progress jumped further in one frame than a car can travel')
      .toBeLessThan(0.1);
  });
});

describe('resolveCarCollisions', () => {
  it('pushes two overlapping cars apart until they no longer overlap', () => {
    const a = createGpCarState(straight, 3);
    const b = createGpCarState(straight, 3);
    a.car.x = 0; a.car.z = 0;
    b.car.x = 1; b.car.z = 0; // well inside the collide radius
    resolveCarCollisions([a, b]);
    const dist = Math.hypot(b.car.x - a.car.x, b.car.z - a.car.z);
    expect(dist).toBeCloseTo(CAR_COLLIDE_RADIUS * 2, 5);
  });

  it('the attacker keeps their line and only pays a flat speed drop; the victim is bumped and scrubbed by a percentage', () => {
    // A is directly behind B on the same line, closing in fast — a clean
    // rear-end. A (the one who drove into it) keeps heading/position and
    // only loses a flat BUMP_ATTACKER_SPEED_DROP; B (hit from behind) is
    // pushed, spun off-line, and loses a PERCENTAGE of its speed.
    const a = createGpCarState(straight, 3);
    const b = createGpCarState(straight, 3);
    a.car.heading = 0; a.car.speed = 60;
    a.car.x = 0; a.car.z = 0.5;   // heading 0 -> forward is -z, so +z is "behind"
    b.car.heading = 0; b.car.speed = 20;
    b.car.x = 0; b.car.z = 0;
    resolveCarCollisions([a, b]);
    expect(a.car.speed).toBe(35); // 60 - flat 25
    expect(a.car.heading).toBe(0);
    expect(Math.abs(b.car.speed)).toBeLessThan(20);
    expect(b.car.heading).not.toBe(0);
  });

  it('who gets bumped depends on who is actually closing in, not array order', () => {
    // Same geometry, but this time B is the one approaching from behind —
    // B should keep its line (minus the flat attacker drop) and A should be
    // the one that gets pushed and scrubbed.
    const a = createGpCarState(straight, 3);
    const b = createGpCarState(straight, 3);
    a.car.heading = 0; a.car.speed = 20;
    a.car.x = 0; a.car.z = 0;
    b.car.heading = 0; b.car.speed = 60;
    b.car.x = 0; b.car.z = 0.5;   // B behind A, closing in fast
    resolveCarCollisions([a, b]);
    expect(b.car.speed).toBe(35); // 60 - flat 25
    expect(b.car.heading).toBe(0);
    expect(Math.abs(a.car.speed)).toBeLessThan(20);
    expect(a.car.heading).not.toBe(0);
  });

  it('an ambiguous, near-equal-speed side contact splits the effect evenly instead of picking a winner', () => {
    // Two cars side by side at the same speed — the common shape of an
    // actual overtake in progress. Online, each client resolves this against
    // the OTHER car's slightly network-delayed position, so a coin-flip
    // "clear attacker" call here could land differently on each screen (one
    // player sees a clean pass, the other sees themselves shoved backward
    // out of it). Below BUMP_ATTACKER_MARGIN, both cars get the same,
    // gentler treatment instead so the two screens stay in agreement.
    const a = createGpCarState(straight, 3);
    const b = createGpCarState(straight, 3);
    a.car.heading = 0; a.car.speed = 40;
    a.car.x = 0; a.car.z = 0;
    b.car.heading = 0; b.car.speed = 40;
    b.car.x = 1; b.car.z = 0; // directly alongside, well inside the collide radius
    resolveCarCollisions([a, b]);
    expect(a.car.speed).toBeCloseTo(b.car.speed, 5);
    expect(a.car.speed).toBeLessThan(40);
    expect(a.car.x).toBeLessThan(0);
    expect(b.car.x).toBeGreaterThan(1);
  });

  it('does not overlap-check cars that are already far apart', () => {
    const a = createGpCarState(straight, 3);
    const b = createGpCarState(straight, 3);
    a.car.x = 0; a.car.z = 0;
    b.car.x = 100; b.car.z = 100;
    resolveCarCollisions([a, b]);
    expect(b.car.x).toBe(100);
    expect(b.car.z).toBe(100);
  });

  it('handles a three-way pileup without NaN', () => {
    const cars = [0, 1, 2].map(() => createGpCarState(straight, 3));
    cars.forEach((c, i) => { c.car.x = i * 0.5; c.car.z = 0; c.car.speed = 30; });
    resolveCarCollisions(cars);
    for (const c of cars) {
      expect(Number.isFinite(c.car.x)).toBe(true);
      expect(Number.isFinite(c.car.z)).toBe(true);
      expect(Number.isFinite(c.car.heading)).toBe(true);
      expect(Number.isFinite(c.car.speed)).toBe(true);
    }
  });
});

describe('computeGpAIInput', () => {
  it('steers toward a lookahead point to the left as negative, right as positive', () => {
    const rs = createGpCarState(straight, 3);
    rs.car.x = straight.points[0].x;
    rs.car.z = straight.points[0].z;
    rs.car.heading = straight.headings[0];
    rs.nearestIdx = 0;
    const { steer } = computeGpAIInput(rs, 'medium');
    // A straight track's lookahead point is dead ahead — steer should be ~0
    expect(Math.abs(steer)).toBeLessThan(0.2);
  });

  it('drops throttle heading into a sharp curve vs. staying full on a straight', () => {
    const rs = createGpCarState(straight, 3);
    rs.raceTimeSec = 30;  // mid-race — past the start-reaction window
    rs.nearestIdx = 100;
    rs.car.x = straight.points[100].x;
    rs.car.z = straight.points[100].z;
    rs.car.heading = straight.headings[100];
    // 'hard' has no top-speed cap (see the difficulty speed-cap tests below),
    // so a straight should still read as literally full throttle.
    const { throttle } = computeGpAIInput(rs, 'hard');
    expect(throttle).toBeCloseTo(1, 1);
  });

  it('drives a clean lap without hitting walls (no corner-cutting)', () => {
    // Regression: pure-pursuit steering aimed straight at a point around the
    // bend, chording corners into the inside wall. Stanley centerline
    // tracking must lap a real track wall-free. Fully deterministic — no
    // randomness anywhere in the sim.
    const t = TRACKS[0]; // Sunrise Speedway
    const rs = createGpCarState(t, 2);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.lapStartedAt = performance.now();
    for (let i = 0; i < 60 * 90 && rs.lapsCompleted < 1; i++) {
      const { throttle, steer } = computeGpAIInput(rs, 'medium');
      rs.throttle = throttle; rs.steer = steer;
      stepGpCar(rs, 1 / 60);
    }
    expect(rs.lapsCompleted).toBeGreaterThanOrEqual(1);
    expect(rs.wallHits).toBe(0);
  });

  it('hard AI survives a tight hairpin without smashing the wall head-on', () => {
    const hairpin = buildTrack({
      name: 'Test Hairpin', difficulty: 'Hard',
      segments: [
        { type: 'straight', len: 400 },
        { type: 'turn', dir: 1, r: 45, deg: 150 },
        { type: 'straight', len: 400 },
      ],
    });
    const rs = createGpCarState(hairpin, 2);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.lapStartedAt = performance.now();
    for (let i = 0; i < 60 * 90 && rs.lapsCompleted < 1; i++) {
      const { throttle, steer } = computeGpAIInput(rs, 'hard');
      rs.throttle = throttle; rs.steer = steer;
      stepGpCar(rs, 1 / 60);
    }
    expect(rs.lapsCompleted).toBeGreaterThanOrEqual(1);
    expect(rs.wallHits).toBe(0); // feedforward steering + physics-aware braking: no wall contact at all
  });

  it('start reaction: hard launches instantly, easy sleeps at the lights', () => {
    const mk = () => {
      const rs = createGpCarState(straight, 3);
      rs.phase = 'racing';
      rs.startedAt = performance.now();
      return rs;
    };
    // At lights-out (raceTimeSec 0): hard goes, easy and medium hold
    expect(computeGpAIInput(mk(), 'hard').throttle).toBeGreaterThan(0);
    expect(computeGpAIInput(mk(), 'medium').throttle).toBe(0);
    expect(computeGpAIInput(mk(), 'easy').throttle).toBe(0);
    // After a second of race time, everyone is going
    const late = mk();
    late.raceTimeSec = 1.1;
    expect(computeGpAIInput(late, 'easy').throttle).toBeGreaterThan(0);
    const mid = mk();
    mid.raceTimeSec = 0.5;
    expect(computeGpAIInput(mid, 'medium').throttle).toBeGreaterThan(0);
  });

  it('top speed on a straight: hard = max (a human\'s ceiling), medium < hard, easy < medium', () => {
    const mk = () => {
      const rs = createGpCarState(straight, 3);
      rs.raceTimeSec = 30; // past every difficulty's start-reaction window
      rs.nearestIdx = 100;
      rs.car.x = straight.points[100].x;
      rs.car.z = straight.points[100].z;
      rs.car.heading = straight.headings[100];
      return rs;
    };
    const hard = computeGpAIInput(mk(), 'hard').throttle;
    const medium = computeGpAIInput(mk(), 'medium').throttle;
    const easy = computeGpAIInput(mk(), 'easy').throttle;
    expect(hard).toBeCloseTo(1, 1);       // no cap — the same ceiling a human has
    expect(medium).toBeLessThan(hard);
    expect(easy).toBeLessThan(medium);
  });

  it('offsets to the open side to overtake instead of ramming the car ahead', () => {
    const rs = createGpCarState(straight, 3);
    rs.phase = 'racing';
    rs.raceTimeSec = 30;  // mid-race — past the start-reaction window
    rs.nearestIdx = 50;
    rs.car.x = straight.points[50].x;
    rs.car.z = straight.points[50].z;
    rs.car.heading = straight.headings[50];
    rs.car.speed = 70;

    const lead = createGpCarState(straight, 3);
    lead.phase = 'racing';
    lead.nearestIdx = 52;
    // 12 units dead ahead, sitting slightly RIGHT of center
    lead.car.x = rs.car.x + Math.sin(rs.car.heading) * 12 + Math.cos(rs.car.heading) * 1.5;
    lead.car.z = rs.car.z - Math.cos(rs.car.heading) * 12 + Math.sin(rs.car.heading) * 1.5;
    lead.car.heading = rs.car.heading;
    lead.car.speed = 60;

    // Without traffic awareness: dead-center target, near-zero steer
    const solo = computeGpAIInput(rs, 'medium');
    expect(Math.abs(solo.steer)).toBeLessThan(0.05);
    // With the leader in the way: steer LEFT (negative) toward the open side
    const traffic = computeGpAIInput(rs, 'medium', [rs, lead]);
    expect(traffic.steer).toBeLessThan(-0.08);
  });

  it('never returns NaN across a full lap for every track', () => {
    for (const t of TRACKS) {
      const rs = createGpCarState(t, 1);
      for (let i = 0; i < t.points.length; i += 5) {
        rs.nearestIdx = i;
        rs.car.x = t.points[i].x;
        rs.car.z = t.points[i].z;
        rs.car.heading = t.headings[i];
        const { throttle, steer } = computeGpAIInput(rs, 'hard');
        expect(Number.isFinite(throttle)).toBe(true);
        expect(Number.isFinite(steer)).toBe(true);
      }
    }
  });
});

describe('computeResults', () => {
  function entry(uid, overrides) {
    const rs = createGpCarState(track, 3);
    Object.assign(rs, overrides);
    return { uid, rs };
  }

  it('ranks finishers by time, ahead of anyone still racing', () => {
    const entries = [
      entry('slow', { phase: 'finished', timeMs: 90000, lapsCompleted: 3 }),
      entry('fast', { phase: 'finished', timeMs: 60000, lapsCompleted: 3 }),
      entry('racing', { phase: 'racing', lapsCompleted: 2, nearestIdx: 5 }),
      entry('behind', { phase: 'racing', lapsCompleted: 1, nearestIdx: 3 }),
    ];
    const results = computeResults(entries);
    expect(results.map((r) => r.uid)).toEqual(['fast', 'slow', 'racing', 'behind']);
    expect(results[0].place).toBe(1);
    expect(results.find((r) => r.uid === 'racing').timeMs).toBeNull();
  });

  it('ranks unfinished racers by laps then progress along the current lap', () => {
    const entries = [
      entry('further', { phase: 'racing', lapsCompleted: 1, nearestIdx: 50 }),
      entry('closer', { phase: 'racing', lapsCompleted: 1, nearestIdx: 10 }),
      entry('lapped', { phase: 'racing', lapsCompleted: 0, nearestIdx: 90 }),
    ];
    const results = computeResults(entries);
    expect(results.map((r) => r.uid)).toEqual(['further', 'closer', 'lapped']);
  });
});

describe('fastForwardToFinish', () => {
  it('marks the car finished, completes its laps, and assigns a positive time', () => {
    const rs = createGpCarState(track, 5);
    rs.phase = 'racing';
    rs.startedAt = performance.now() - 60000; // "raced" for a minute
    rs.lapsCompleted = 2;
    rs.nearestIdx = Math.floor(track.points.length / 2); // halfway through lap 3
    fastForwardToFinish(rs);
    expect(rs.phase).toBe('finished');
    expect(rs.lapsCompleted).toBe(5);
    expect(rs.timeMs).toBeGreaterThan(60000); // more laps left to run than already completed
  });

  it('a car further along the track gets a shorter estimated remaining time than one just starting out', () => {
    const near = createGpCarState(track, 5);
    near.phase = 'racing';
    near.startedAt = performance.now() - 60000;
    near.lapsCompleted = 4;
    near.nearestIdx = track.points.length - 1;

    const far = createGpCarState(track, 5);
    far.phase = 'racing';
    far.startedAt = performance.now() - 60000;
    far.lapsCompleted = 0;
    far.nearestIdx = 1;

    fastForwardToFinish(near);
    fastForwardToFinish(far);
    expect(near.timeMs).toBeLessThan(far.timeMs);
  });

  it('does nothing to a car that already finished', () => {
    const rs = createGpCarState(track, 3);
    rs.phase = 'finished';
    rs.timeMs = 12345;
    rs.lapsCompleted = 3;
    fastForwardToFinish(rs);
    expect(rs.timeMs).toBe(12345);
    expect(rs.lapsCompleted).toBe(3);
  });

  it('never produces NaN or a non-positive time even with zero progress', () => {
    const rs = createGpCarState(track, 3);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    fastForwardToFinish(rs);
    expect(Number.isFinite(rs.timeMs)).toBe(true);
    expect(rs.timeMs).toBeGreaterThan(0);
  });
});

describe('slipstream', () => {
  function racingPair(gapAhead, lateral = 0) {
    const rear = createGpCarState(straight, 3);
    const front = createGpCarState(straight, 3);
    rear.phase = front.phase = 'racing';
    rear.car.speed = front.car.speed = 70;
    rear.nearestIdx = front.nearestIdx = 50;
    rear.car.x = straight.points[50].x;
    rear.car.z = straight.points[50].z;
    rear.car.heading = straight.headings[50];
    front.car.x = rear.car.x + Math.sin(rear.car.heading) * gapAhead + Math.cos(rear.car.heading) * lateral;
    front.car.z = rear.car.z - Math.cos(rear.car.heading) * gapAhead + Math.sin(rear.car.heading) * lateral;
    front.car.heading = rear.car.heading;
    return { rear, front };
  }

  it('the car tucked in behind gets the tow; the car ahead does not', () => {
    const { rear, front } = racingPair(15);
    updateRaceBoosts([rear, front]);
    expect(rear.draftBoost).toBe(1);
    expect(front.draftBoost).toBe(0);
  });

  it('no tow when too far behind or too far off-line', () => {
    const far = racingPair(60);
    updateRaceBoosts([far.rear, far.front]);
    expect(far.rear.draftBoost).toBe(0);

    const offset = racingPair(15, 8);
    updateRaceBoosts([offset.rear, offset.front]);
    expect(offset.rear.draftBoost).toBe(0);
  });

  it('no tow in a corner — straights only', () => {
    const bendy = buildTrack({
      name: 'Test Bend', difficulty: 'Easy',
      segments: [{ type: 'straight', len: 120 }, { type: 'turn', dir: 1, r: 45, deg: 120 }, { type: 'straight', len: 300 }],
    });
    const rear = createGpCarState(bendy, 3);
    const front = createGpCarState(bendy, 3);
    rear.phase = front.phase = 'racing';
    rear.car.speed = front.car.speed = 60;
    const idx = 25; // in the middle of the turn
    rear.nearestIdx = idx;
    rear.car.x = bendy.points[idx].x; rear.car.z = bendy.points[idx].z;
    rear.car.heading = bendy.headings[idx];
    front.car.x = rear.car.x + Math.sin(rear.car.heading) * 12;
    front.car.z = rear.car.z - Math.cos(rear.car.heading) * 12;
    updateRaceBoosts([rear, front]);
    expect(rear.draftBoost).toBe(0);
  });

  it('the tow lingers briefly after pulling out to pass', () => {
    const { rear, front } = racingPair(15);
    updateRaceBoosts([rear, front]);
    expect(rear.draftBoost).toBe(1);
    // Pull way off the leader's line — the tow itself is gone, but the
    // linger keeps the boost so the pass can be completed
    rear.car.x += Math.cos(rear.car.heading) * 8;
    rear.car.z += Math.sin(rear.car.heading) * 8;
    updateRaceBoosts([rear, front]);
    expect(rear.draftBoost).toBe(1);
    // Once the linger window has expired, the boost drops
    rear.draftLingerUntil = performance.now() - 1;
    updateRaceBoosts([rear, front]);
    expect(rear.draftBoost).toBe(0);
  });

  it('locks out the car that just got passed via the tow from getting a fresh tow', () => {
    const { rear, front } = racingPair(15);
    updateRaceBoosts([rear, front]);
    expect(rear.draftBoost).toBe(1);
    expect(rear._draftTarget).toBe(front);

    // Simulate the completed pass: rear drives past front, ending up ~5
    // units ahead — close enough that front would now naturally qualify
    // for a tow off rear.
    const fx = Math.sin(rear.car.heading), fz = -Math.cos(rear.car.heading);
    rear.car.x += fx * 20; rear.car.z += fz * 20;

    updateRaceBoosts([rear, front]);
    expect(front.slipstreamLockedUntil).toBeGreaterThan(performance.now());
    expect(front.draftBoost).toBe(0); // no immediate re-tow off the car that just passed it
  });

  it('the lockout expires and a normal tow resumes after it', () => {
    const { rear, front } = racingPair(15);
    updateRaceBoosts([rear, front]);
    const fx = Math.sin(rear.car.heading), fz = -Math.cos(rear.car.heading);
    rear.car.x += fx * 20; rear.car.z += fz * 20;
    updateRaceBoosts([rear, front]);
    expect(front.draftBoost).toBe(0);

    front.slipstreamLockedUntil = performance.now() - 1; // window elapsed
    updateRaceBoosts([rear, front]);
    expect(front.draftBoost).toBe(1); // now behind rear within range — tow resumes
  });

  it('a pass with no active tow (outbraking, not drafting) locks no one out', () => {
    const { rear, front } = racingPair(60); // too far back for a tow
    updateRaceBoosts([rear, front]);
    expect(rear.draftBoost).toBe(0);
    expect(rear._draftTarget).toBeNull();

    const fx = Math.sin(rear.car.heading), fz = -Math.cos(rear.car.heading);
    rear.car.x += fx * 65; rear.car.z += fz * 65; // rear passes front anyway
    updateRaceBoosts([rear, front]);
    expect(front.slipstreamLockedUntil).toBe(0);
  });

  it('the tow raises top speed past the normal cap', () => {
    const rs = createGpCarState(straight, 3);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.throttle = 1;
    rs.car.speed = MAX_SPEED - 1;
    rs.draftBoost = 1;
    for (let i = 0; i < 60 * 4; i++) stepGpCar(rs, 1 / 60);
    expect(rs.car.speed).toBeGreaterThan(MAX_SPEED + 2);
    expect(rs.car.speed).toBeLessThanOrEqual(MAX_SPEED * (1 + DRAFT_BOOST) + 1);
  });
});

describe('formatGap', () => {
  const racing = (lap, progress, speed = 60) => ({ lap, progress, speed, phase: 'racing', finishedAt: null });

  it('shows a whole-lap gap as +N lap(s)', () => {
    expect(formatGap(racing(3, 0.2), racing(2, 0.1), 2000)).toBe('+1 lap');
    expect(formatGap(racing(4, 0.5), racing(1, 0.4), 2000)).toBe('+3 laps');
  });

  it('estimates a sub-lap gap in seconds from track distance', () => {
    // 0.3 of a 2000-unit track = 600 units at the reference pace.
    expect(formatGap(racing(2, 0.5), racing(2, 0.2), 2000))
      .toBe(`+${(600 / GAP_PACE).toFixed(1)}s`);
  });

  it('DOES NOT MOVE WHEN THE CHASING CAR SLOWS DOWN', () => {
    /**
     * The bug, stated as the rule that prevents it.
     *
     * The gap used to be `distance / max(25, |racer.speed|)` — the chasing
     * car's INSTANTANEOUS speed. Race pace is around 90 units a second and the
     * floor was 25, so the moment a car spun, clipped a wall, or simply lifted
     * for a corner, the same distance was divided by a number nearly four times
     * too small and the number on screen jumped:
     *
     *     gap of 15% of a lap    real 4.0s    displayed 14.4s
     *     gap of 30% of a lap    real 8.0s    displayed 28.8s
     *
     * Then the car got going again and it snapped back. Reported as an AI that
     * "randomly dropped like 10 seconds… it then fixed but it was weird" —
     * which is exactly this arithmetic. Nothing happened to the car; only to
     * the divisor.
     *
     * A gap is a function of DISTANCE. Same positions, any speed, same answer.
     */
    const leader = racing(2, 0.5);
    const flatOut = formatGap(leader, racing(2, 0.2, 92), 2000);
    for (const speed of [0, 1, 12, 25, 40, 60, 92, 140]) {
      expect(formatGap(leader, racing(2, 0.2, speed), 2000),
        `the gap moved when the car behind was doing ${speed}`)
        .toBe(flatOut);
    }
  });

  it('reports a car we have never heard from as unknown, not as lapped', () => {
    /**
     * The other half of the same report: "said it was like behind by 4 laps.
     * It then fixed."
     *
     * A car whose live sample had not arrived — or whose buffer had just been
     * emptied by a restart — used to fall back to `lap: 0, progress: 0`, which
     * does not mean "we have not heard from this car", it means "this car is
     * on the grid". So it was rendered several whole laps down until the next
     * sample landed.
     */
    const leader = racing(3, 0.4);
    const notHeardFrom = { unknown: true, lap: 0, progress: 0, speed: 0, phase: 'prestart' };
    expect(formatGap(leader, notHeardFrom, 2000),
      'a car with no position yet is shown as lapped').toBe('—');
    // And the same in reverse — an unknown LEADER cannot make everyone lapped.
    expect(formatGap({ unknown: true, lap: 0, progress: 0, speed: 0, phase: 'prestart' },
      racing(1, 0.2), 2000)).toBe('—');
  });

  it('still reports a genuinely lapped car as lapped', () => {
    // The guard above must not swallow the real case it resembles.
    expect(formatGap(racing(3, 0.4), racing(1, 0.2), 2000)).toBe('+2 laps');
  });

  it('shows the exact time gap between two finishers', () => {
    const leader = { lap: 3, progress: 0, speed: 0, phase: 'finished', finishedAt: 100000 };
    const second = { lap: 3, progress: 0, speed: 0, phase: 'finished', finishedAt: 103450 };
    expect(formatGap(leader, second, 2000)).toBe('+3.5s');
  });

  it('clamps a tied/ahead-on-broadcast-jitter racer to +0.0s', () => {
    expect(formatGap(racing(2, 0.3), racing(2, 0.3), 2000)).toBe('+0.0s');
  });
});

describe('startingGridPosition', () => {
  it('gives each grid slot a distinct, on-track spot', () => {
    const positions = [0, 1, 2, 3].map((i) => startingGridPosition(track, i));
    for (const p of positions) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.z)).toBe(true);
      expect(Number.isFinite(p.heading)).toBe(true);
    }
    // No two grid slots land on the exact same spot
    const keys = positions.map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`);
    expect(new Set(keys).size).toBe(4);
  });
});

/**
 * ── THE VERSTAPPEN LEVEL ────────────────────────────────────────────────────
 *
 * "PERFECT and almost impossible to beat" is a claim about lap times, so these
 * are lap times. The whole simulation is deterministic — no randomness anywhere
 * in stepGpCar or computeGpAIInput — so a measured lap is a fixed number, not a
 * sample, and comparing two of them is a real assertion rather than a flake.
 *
 * These are written against the SPECIFIC WAY this could be cheap rather than
 * good, which is the thing worth guarding: the easy way to make an unbeatable
 * AI is to give it a faster car, and a faster car is not a harder opponent, it
 * is a broken one. So the first test here is the one that would fail if
 * somebody ever "fixed" this level by raising its ceiling.
 */
describe('the Verstappen difficulty', () => {
  /** One flying lap, alone on track. Returns seconds and wall contacts. */
  const soloLap = (t, level) => {
    const rs = createGpCarState(t, 2);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.lapStartedAt = performance.now();
    let frames = 0;
    let topSpeed = 0;
    for (; frames < 60 * 180 && rs.lapsCompleted < 1; frames++) {
      const { throttle, steer } = computeGpAIInput(rs, level);
      rs.throttle = throttle; rs.steer = steer;
      stepGpCar(rs, 1 / 60);
      topSpeed = Math.max(topSpeed, Math.abs(rs.car.speed));
    }
    return { sec: frames / 60, laps: rs.lapsCompleted, walls: rs.wallHits, topSpeed };
  };

  it('NEVER EXCEEDS THE SPEED A HUMAN CAN DRIVE — it is a better driver, not a faster car', () => {
    // The one that matters. `hard` was already at topSpeedFrac 1.0, so if this
    // level found time on the straights it found it by being handed something
    // the player cannot have.
    for (const t of [TRACKS[0], TRACKS[4], TRACKS[9]]) {
      expect(soloLap(t, 'verstappen').topSpeed, `${t.name}: verstappen out-runs MAX_SPEED`)
        .toBeLessThanOrEqual(MAX_SPEED + 1e-6);
    }

    // SAME CAR, asserted where the engine is the only thing in play: the
    // throttle this AI is willing to ask for on a piece of road that is not
    // bending. topSpeedFrac is the field that would have to move to give it a
    // faster car, and on a straight it IS the commanded throttle.
    //
    // Two earlier versions of this assertion were wrong, and both are worth
    // recording because both looked right:
    //
    //   Comparing top speed lap-for-lap on a real circuit FAILED at
    //   91.99999 vs 91.97069. Same asymptote toward MAX_SPEED (92) — the
    //   racing line just holds full throttle longer, so it gets a few
    //   thousandths closer. That is the feature working.
    //
    //   Comparing top speed on `straight` failed harder, 58.25 vs 50.46,
    //   because buildTrack CLOSES ITS LOOP: a single 2,400-unit straight
    //   segment is a long thin circuit with a hairpin at each end, not a
    //   drag strip. It was measuring cornering, which is the one thing this
    //   assertion is meant to hold constant.
    const onTheStraight = (level) => {
      const rs = createGpCarState(straight, 2);
      rs.phase = 'racing';
      rs.raceTimeSec = 2;          // past every level's reaction delay
      rs.car.speed = MAX_SPEED / 2;
      return computeGpAIInput(rs, level).throttle;
    };
    expect(onTheStraight('verstappen'), 'verstappen asks for more than full throttle')
      .toBeLessThanOrEqual(1);
    expect(onTheStraight('verstappen'), 'verstappen has a bigger engine than hard')
      .toBeCloseTo(onTheStraight('hard'), 6);
  });

  it('is faster than hard on every track, and gets there without hitting walls', () => {
    // Measured over all of them rather than a favourable one: an AI that is
    // quicker on average and slower on a dozen circuits is not "perfect", and
    // that is not hypothetical — raising the corner-entry margin, which is the
    // obvious way to find more time, did exactly that. It cost more in wall
    // contacts (WALL_HIT_SPEED_CAP is 45, less than half of MAX_SPEED) than
    // late braking ever returned.
    let slower = 0;
    let totalGain = 0;
    let walls = 0;
    for (const t of TRACKS) {
      const v = soloLap(t, 'verstappen');
      const h = soloLap(t, 'hard');
      expect(v.laps, `${t.name}: verstappen never completed a lap`).toBeGreaterThanOrEqual(1);
      totalGain += h.sec - v.sec;
      walls += v.walls;
      if (v.sec > h.sec) slower++;
    }
    expect(slower, 'verstappen is slower than hard on some tracks').toBe(0);
    expect(totalGain / TRACKS.length, 'the racing line stopped paying').toBeGreaterThan(0.25);
    /**
     * ── ZERO. NOT A BUDGET. ─────────────────────────────────────────────────
     *
     * This was `toBeLessThanOrEqual(20)` and the level shipped with 10, which
     * is five times what `hard` manages and was reported by the owner within
     * days as "a lot of crashes happen". A budget with room in it is not a
     * gate, it is a delay before the same conversation — the repo's own note
     * on the bundle ceiling says exactly that, and this is the same mistake in
     * a different file.
     *
     * A driver advertised as perfect touches nothing, and with maxThrottleTurn
     * back off 1.0 it genuinely touches nothing across all 118 circuits. That
     * is a deterministic simulation, so 0 is a real number and not a lucky one,
     * and any retune that puts a single contact back should have to argue for
     * it here rather than slip under a ceiling.
     */
    expect(walls, 'the racing line is putting the car into the wall').toBe(0);
  });

  it('beats a car of its own grid slot driven by hard, over 118 races', () => {
    // Pole would prove nothing about whether it can pass anybody, and passing
    // is where the slipstream discipline shows up — a solo lap cannot see it.
    //
    // ── WHY THIS COMPARES TWO FIELDS INSTEAD OF ASSERTING A NUMBER ──────────
    //
    // The first version of this test asserted "wins more than 80% from the
    // back of the grid" and it was worth less than it looked. Grid slot 3 is
    // only ~18 units behind pole — about two tenths of a second — so "starting
    // last" is barely a handicap here, and an identical car in that seat won 60
    // of 118 all by itself. A threshold on the raw number was therefore mostly
    // measuring that a car can drive.
    //
    // Worse, the catch-up boost then landed and moved the number to 66 without
    // anything about the DRIVER changing: every car behind gets 3/5/10% back,
    // so the fastest one wins less often by design. A hard-coded bar would have
    // failed and looked like a regression in the AI.
    //
    // So the assertion is the comparison: the same seat, the same three
    // opponents, the same 118 circuits, one field driven by verstappen and one
    // by hard. That is a measurement of the driver and nothing else, and it
    // holds whatever the boost table is retuned to.
    const winsFromLast = (level) => {
      let wins = 0;
      for (const t of TRACKS) {
        const levels = ['hard', 'hard', 'hard', level];
        const cars = levels.map((lv, i) => {
          const rs = createGpCarState(t, 2);
          const g = startingGridPosition(t, i);
          rs.car.x = g.x; rs.car.z = g.z; rs.car.heading = g.heading;
          rs.phase = 'racing';
          rs.startedAt = performance.now();
          rs.lapStartedAt = performance.now();
          rs.level = lv;
          rs.mine = i === 3;
          return rs;
        });
        const finished = [];
        for (let f = 0; f < 60 * 400 && finished.length < cars.length; f++) {
          // WITH THE CATCH-UP BOOST OFF, because this test is about the
          // DRIVER. Measured both ways: boost off, verstappen wins 98 of 118
          // from the back seat against hard's 60; boost on, 43 against 45 —
          // indistinguishable. A 0.42s-a-lap advantage is simply smaller than
          // what the boost hands the cars behind, which is a real and
          // deliberate property of the boost rather than a fault in the AI,
          // and it has its own tests. Leaving it on here would mean this
          // assertion passed or failed on the rubber band.
          updateRaceBoosts(cars, { catchup: false });
          for (const rs of cars) {
            const { throttle, steer } = computeGpAIInput(rs, rs.level, cars);
            rs.throttle = throttle; rs.steer = steer;
            stepGpCar(rs, 1 / 60);
            if (rs.phase === 'finished' && !finished.includes(rs)) finished.push(rs);
          }
          resolveCarCollisions(cars);
        }
        if (finished[0]?.mine) wins++;
      }
      return wins;
    };
    const v = winsFromLast('verstappen');
    const h = winsFromLast('hard');
    // 98 vs 60 when this was written. The margin is the assertion; the numbers
    // are a record of what it was, not a target to hit.
    expect(v, `verstappen won ${v} from the back seat, hard won ${h}`)
      .toBeGreaterThan(h + 20);
    // 236 full races at 60Hz. Slow for a unit test and worth it: this is the
    // only assertion in the file that exercises overtaking, the slipstream and
    // the catch-up boost together, which is the combination the player meets.
  }, 60000);

  it('leaves easy, medium and hard exactly as they were', () => {
    // The new level shares one function with the other three, so the risk is
    // not that it is wrong — it is that adding it moved them. Every new field
    // is read behind a `profile.x &&` guard for this reason, and this is the
    // measurement that says the guards hold. Lap times to the frame.
    const expected = {
      easy: [46.98, 44.03, 42.92],
      medium: [38.22, 34.47, 35.32],
      hard: [32.53, 29.48, 31.00],
    };
    for (const [level, times] of Object.entries(expected)) {
      for (let i = 0; i < times.length; i++) {
        expect(soloLap(TRACKS[i], level).sec, `${level} on ${TRACKS[i].name} moved`)
          .toBeCloseTo(times[i], 2);
      }
    }
  });
});

/**
 * ── THE CATCH-UP BOOST ──────────────────────────────────────────────────────
 *
 * "If you are in last you get a 10% boost, 3rd 5%, 2nd 3%."
 *
 * The table itself is a lookup and barely worth testing; what is worth testing
 * is everything AROUND it, because every bug this feature can have is an
 * off-by-one in who counts as what: a solo practice car reading as "last", a
 * finished car still occupying a place, a two-car race giving the trailing car
 * the second-place value instead of the last-place one.
 */
describe('the catch-up boost', () => {
  const at = (t, along, lap = 0) => {
    const rs = createGpCarState(t, 3);
    rs.phase = 'racing';
    rs.nearestIdx = along;
    rs.lapsCompleted = lap;
    return rs;
  };

  it('pays the table the game was asked for', () => {
    // Four cars: the full field, where every place is distinct.
    expect(catchupBoostFor(1, 4)).toBe(0);
    expect(catchupBoostFor(2, 4)).toBe(0.08);
    expect(catchupBoostFor(3, 4)).toBe(0.15);
    expect(catchupBoostFor(4, 4)).toBe(CATCHUP_LAST_BOOST);
    expect(CATCHUP_LAST_BOOST).toBe(0.20);
    expect(CATCHUP_BOOST_BY_PLACE[2]).toBe(0.08);
    expect(CATCHUP_BOOST_BY_PLACE[3]).toBe(0.15);
  });

  it('PAYS LAST PLACE AT LEAST WHAT A SLIPSTREAM PAYS', () => {
    /**
     * The invariant behind the numbers, and the one worth keeping when
     * somebody next retunes them.
     *
     * Past DRAFT_RANGE — 32 units — a car gets no tow at all. It is still
     * racing cars who have one. So a last-place boost SMALLER than DRAFT_BOOST
     * means a dropped car is mathematically slower than the pack for the rest
     * of the race, however well it drives: it cannot close the gap, so it can
     * never re-enter tow range, so it never gets the tow either. That is a
     * one-way door, and it is what the old 10% against a 15% tow was.
     *
     * Reported as "people in 3rd/4th do not have a chance to win", and the
     * bench agreed: with the back two 60+ units adrift they won 2 races in 24.
     * At 20% they win 7.
     */
    expect(catchupOutrunsTheTow(),
      'a car out of tow range is slower than the pack no matter what it does')
      .toBe(true);
    expect(CATCHUP_LAST_BOOST).toBeGreaterThanOrEqual(DRAFT_BOOST);
  });

  it('still leaves the leader with something to defend', () => {
    // The other direction. A catch-up boost big enough to make leading
    // pointless is a rubber band, not a race — the benched win spread stayed
    // mixed at 9/6/9 by grid slot, which is what this ceiling protects.
    expect(CATCHUP_LAST_BOOST).toBeLessThan(0.35);
    expect(catchupBoostFor(1, 4), 'the leader is being paid to lead').toBe(0);
  });

  it('gives a car that is both third AND last the LAST-place value', () => {
    // Three cars: the third car is also the last one, and 5% would be the
    // wrong read. Same again in a duel, where the trailing car is second and
    // last at once — 3% there would make the smallest race, the one two people
    // are most likely to run, look like the feature does not work.
    expect(catchupBoostFor(3, 3)).toBe(CATCHUP_LAST_BOOST);
    expect(catchupBoostFor(2, 2)).toBe(CATCHUP_LAST_BOOST);
  });

  it('GIVES A SOLO CAR NOTHING, though it is both first and last', () => {
    // The edge case that would be a permanent 10% for anybody practising
    // alone, and it would be invisible: there is nobody to compare against.
    expect(catchupBoostFor(1, 1)).toBe(0);
    const solo = at(track, 20);
    updateRaceBoosts([solo]);
    expect(solo.catchupBoost).toBe(0);
  });

  it('ranks by race progress, so the boost matches the position on the HUD', () => {
    const leader = at(track, 60);
    const second = at(track, 40);
    const third = at(track, 20);
    const backmarker = at(track, 5);
    updateRaceBoosts([third, leader, backmarker, second]);   // deliberately unsorted
    expect(leader.catchupBoost).toBe(0);
    expect(second.catchupBoost).toBe(0.08);
    expect(third.catchupBoost).toBe(0.15);
    expect(backmarker.catchupBoost).toBe(CATCHUP_LAST_BOOST);
    // A lap up beats any position around the lap.
    const lapped = at(track, 90, 0);
    const alead = at(track, 5, 1);
    updateRaceBoosts([lapped, alead]);
    expect(alead.catchupBoost).toBe(0);
    expect(lapped.catchupBoost).toBe(CATCHUP_LAST_BOOST);
  });

  it('stops counting a car once it has FINISHED', () => {
    // A finished car keeps driving as an obstacle. If it still held a place,
    // the leader of the race that is still going would collect a second-place
    // boost with nobody ahead of them.
    const done = at(track, 60);
    done.phase = 'finished';
    const leader = at(track, 40);
    const chaser = at(track, 20);
    updateRaceBoosts([done, leader, chaser]);
    expect(done.catchupBoost, 'a finished car is still being handed a boost').toBe(0);
    expect(leader.catchupBoost, 'the leader is being paid for the finished car ahead').toBe(0);
    expect(chaser.catchupBoost).toBe(CATCHUP_LAST_BOOST);
  });

  it('pays BOTH boosts to a car running second inside a tow', () => {
    /**
     * ── THE ONE THE OWNER ASKED ABOUT ──────────────────────────────────────
     *
     * "During catch up mode on, if you are in second place [and] have the
     * slipstream you should still have the second place boost."
     *
     * It already worked — measured at the time as +18% for exactly that car —
     * but NOTHING PROVED IT THROUGH THE REAL PIPELINE. The test below this one
     * checks that the two numbers add, and it does so by assigning draftBoost
     * and catchupBoost by hand, which is a test of stepGpCar's arithmetic and
     * says nothing about whether updateRaceBoosts hands a single car both.
     *
     * That is not a theoretical gap. updateRaceBoosts works out the tow in a
     * loop full of early `continue`s and then ranks the field in a SECOND loop;
     * folding those two loops together — an obvious tidy-up, and one that looks
     * like a pure refactor — would make every one of those `continue`s skip the
     * place boost as well, and the car that loses most is precisely the one in
     * a tow. The symptom would be that towing costs you your catch-up boost,
     * which is the thing being asked about, and every existing test here would
     * still pass.
     */
    const leader = at(track, 40);
    // Six units directly behind the leader, on the leader's own line — nose to
    // tail, which is where a tow is earned.
    const second = at(track, 40);
    const h = track.headings[40];
    second.car.x -= Math.sin(h) * 6;
    second.car.z -= -Math.cos(h) * 6;
    second.car.speed = 80;
    leader.car.speed = 80;
    const third = at(track, 20);

    updateRaceBoosts([leader, second, third], { catchup: true });

    expect(second.draftBoost, 'the car tucked in behind is not being towed').toBe(1);
    expect(second.catchupBoost, 'being in the tow cost it the second-place boost')
      .toBe(0.08);
    expect(leader.draftBoost, 'the leader is drafting somebody').toBe(0);
  });

  it('actually raises the car\'s top speed, and stacks with the tow', () => {
    // The table is worthless if stepGpCar ignores it. Measured the way the
    // slipstream scene is measured: pinned to the centreline so the only thing
    // moving the number is the speed cap.
    const flatOut = (draftBoost, catchupBoost) => {
      const rs = createGpCarState(track, 1);
      rs.phase = 'racing';
      rs.throttle = 1;
      rs.steer = 0;
      for (let f = 0; f < 900; f++) {
        rs.car.x = track.points[0].x;
        rs.car.z = track.points[0].z;
        rs.car.heading = track.headings[0];
        rs.nearestIdx = 0;
        rs.touchingWall = false;
        rs.draftBoost = draftBoost;
        rs.catchupBoost = catchupBoost;
        stepGpCar(rs, 1 / 60);
      }
      return Math.round(rs.car.speed);
    };
    const plain = flatOut(0, 0);
    expect(plain).toBe(Math.round(MAX_SPEED));
    expect(flatOut(0, CATCHUP_LAST_BOOST), 'last place is no faster than the leader')
      .toBe(Math.round(MAX_SPEED * (1 + CATCHUP_LAST_BOOST)));
    // ADDITIVE, not multiplicative — 1 + 0.15 + 0.10, not 1.15 x 1.10.
    expect(flatOut(1, CATCHUP_LAST_BOOST), 'the two boosts do not stack')
      .toBe(Math.round(MAX_SPEED * (1 + DRAFT_BOOST + CATCHUP_LAST_BOOST)));
  });

  it('closes a race up rather than leaving it alone', () => {
    // The point of the feature, stated as the thing a player would notice: the
    // gap from the winner to the last car home, averaged over 30 circuits, with
    // the boost and without it. If this were wired up but doing nothing, every
    // other test above would still pass.
    //
    // ── WHY THE SPREAD AND NOT "POLE WINS LESS OFTEN" ───────────────────────
    //
    // That was the first version and it measured nothing: the grid slots are
    // only ~18 units apart, so in an identical four-car field the winner is
    // close to arbitrary already — pole took 4 of 30 without the boost and 5 of
    // 30 with it, which is noise pointing the wrong way. How far apart the cars
    // FINISH is the quantity the feature actually acts on.
    const spread = (boosts) => {
      let total = 0;
      let races = 0;
      for (const t of TRACKS.slice(0, 30)) {
        const cars = [0, 1, 2, 3].map((i) => {
          const rs = createGpCarState(t, 2);
          const g = startingGridPosition(t, i);
          rs.car.x = g.x; rs.car.z = g.z; rs.car.heading = g.heading;
          rs.phase = 'racing';
          rs.startedAt = performance.now();
          rs.lapStartedAt = performance.now();
          return rs;
        });
        // The frame each car crosses the line on, which is unambiguous — the
        // wall-clock timeMs on these states is not meaningful in a simulation
        // stepped faster than real time.
        const at = new Map();
        let f = 0;
        for (; f < 60 * 400 && at.size < cars.length; f++) {
          // updateRaceBoosts ALWAYS runs; the control arm zeroes only the
          // catch-up half afterwards.
          //
          // The first version skipped the whole call in the control arm, which
          // silently turned the SLIPSTREAM off too — so it was comparing
          // "draft plus catch-up" against "neither", and it passed even with
          // the catch-up boost deleted from stepGpCar entirely. Caught by
          // sabotage, which is the only thing that would have caught it.
          updateRaceBoosts(cars);
          if (!boosts) for (const rs of cars) rs.catchupBoost = 0;
          for (const rs of cars) {
            const { throttle, steer } = computeGpAIInput(rs, 'hard', cars);
            rs.throttle = throttle; rs.steer = steer;
            stepGpCar(rs, 1 / 60);
            if (rs.phase === 'finished' && !at.has(rs)) at.set(rs, f);
          }
          resolveCarCollisions(cars);
        }
        if (at.size < cars.length) continue;
        const frames = [...at.values()];
        total += (Math.max(...frames) - Math.min(...frames)) / 60;
        races += 1;
      }
      return total / races;
    };
    const withBoost = spread(true);
    const without = spread(false);
    expect(withBoost, `spread ${withBoost.toFixed(2)}s with the boost, `
      + `${without.toFixed(2)}s without — the boost is not closing races up`)
      .toBeLessThan(without);
  }, 60000);
});

describe('the catch-up boost can be switched off', () => {
  const at = (along) => {
    const rs = createGpCarState(track, 3);
    rs.phase = 'racing';
    rs.nearestIdx = along;
    return rs;
  };

  it('pays nobody when the race is set up without it', () => {
    const leader = at(60);
    const backmarker = at(5);
    updateRaceBoosts([leader, backmarker], { catchup: false });
    expect(backmarker.catchupBoost, 'the setting is ignored').toBe(0);
    expect(leader.catchupBoost).toBe(0);
  });

  it('DEFAULTS TO ON, for a caller that has never heard of the setting', () => {
    // The walkthrough's practice race and every test written before the toggle
    // existed call this with one argument. Defaulting to off would have
    // silently turned the mechanic off everywhere except the two screens that
    // pass the flag, and nothing would have failed.
    const leader = at(60);
    const backmarker = at(5);
    updateRaceBoosts([leader, backmarker]);
    expect(backmarker.catchupBoost).toBe(CATCHUP_LAST_BOOST);
    updateRaceBoosts([leader, backmarker], {});
    expect(backmarker.catchupBoost).toBe(CATCHUP_LAST_BOOST);
  });

  it('still gives the slipstream when the catch-up boost is off', () => {
    // The two boosts share one pass, so switching one off must not take the
    // other with it — which is precisely the mistake that made an earlier
    // version of the "closes a race up" test vacuous.
    const t = TRACKS[0];
    const lead = createGpCarState(t, 3);
    lead.phase = 'racing';
    lead.car.speed = 80;
    const tucked = createGpCarState(t, 3);
    tucked.phase = 'racing';
    tucked.car.speed = 80;
    // Directly behind the leader, well inside DRAFT_RANGE and DRAFT_LATERAL.
    const h = t.headings[0];
    lead.car.x = t.points[0].x + Math.sin(h) * 12;
    lead.car.z = t.points[0].z - Math.cos(h) * 12;
    updateRaceBoosts([lead, tucked], { catchup: false });
    expect(tucked.draftBoost, 'switching off catch-up killed the slipstream too').toBe(1);
    expect(tucked.catchupBoost).toBe(0);
  });
});

describe('the catch-up boost against the fastest driver', () => {
  it('LEVELS THE FIELD ENOUGH TO ERASE A DIFFICULTY STEP, which is worth knowing', () => {
    /**
     * Not a bug report — a documented consequence, pinned here so that nobody
     * "fixes" the AI in response to it.
     *
     * The Verstappen level is +0.42s a lap over hard. The catch-up boost hands
     * the cars behind up to 10%. Over a race the second is larger than the
     * first, so with the boost ON the two difficulties finish about as often
     * as each other, and with it OFF the faster driver wins nearly every time.
     *
     * That is the toggle earning its place. It also means a player who picks
     * Verstappen in a default race is choosing a driver whose advantage the
     * rest of the setup is about to cancel, which is a product fact worth
     * having written down next to the numbers that cause it.
     */
    const race = (catchup) => {
      let wins = 0;
      for (const t of TRACKS.slice(0, 40)) {
        const cars = ['hard', 'hard', 'hard', 'verstappen'].map((lv, i) => {
          const rs = createGpCarState(t, 2);
          const g = startingGridPosition(t, i);
          rs.car.x = g.x; rs.car.z = g.z; rs.car.heading = g.heading;
          rs.phase = 'racing';
          rs.startedAt = performance.now();
          rs.lapStartedAt = performance.now();
          rs.level = lv; rs.mine = i === 3;
          return rs;
        });
        const done = [];
        for (let f = 0; f < 60 * 400 && done.length < cars.length; f++) {
          updateRaceBoosts(cars, { catchup });
          for (const rs of cars) {
            const { throttle, steer } = computeGpAIInput(rs, rs.level, cars);
            rs.throttle = throttle; rs.steer = steer;
            stepGpCar(rs, 1 / 60);
            if (rs.phase === 'finished' && !done.includes(rs)) done.push(rs);
          }
          resolveCarCollisions(cars);
        }
        if (done[0]?.mine) wins++;
      }
      return wins;
    };
    const off = race(false);
    const on = race(true);
    expect(on, `verstappen won ${on}/40 with the boost and ${off}/40 without — `
      + 'the boost has stopped levelling the field').toBeLessThan(off);
  }, 60000);
});

describe('the Verstappen level races cleanly', () => {
  const straightTrack = buildTrack({
    name: 'Clean Straight', difficulty: 'Easy',
    segments: [{ type: 'straight', len: 2400 }],
  });

  /** Me at full speed, `gap` units behind a car doing `theirSpeed`. */
  const closingOn = (level, gap, theirSpeed) => {
    const idx = 20;
    const p = straightTrack.points[idx], h = straightTrack.headings[idx];
    const me = createGpCarState(straightTrack, 3);
    me.phase = 'racing'; me.raceTimeSec = 5; me.nearestIdx = idx;
    me.car.x = p.x; me.car.z = p.z; me.car.heading = h; me.car.speed = MAX_SPEED;
    const them = createGpCarState(straightTrack, 3);
    them.phase = 'racing'; them.nearestIdx = idx;
    them.car.x = p.x + Math.sin(h) * gap;
    them.car.z = p.z - Math.cos(h) * gap;
    them.car.heading = h; them.car.speed = theirSpeed;
    return computeGpAIInput(me, level, [me, them]);
  };

  it('BRAKES FOR A CAR IN FRONT, which nothing in this file used to do', () => {
    /**
     * Reported as "I want it to feel like racing instead of hitting people",
     * and the cause was a hole rather than a tuning error: computeGpAIInput
     * braked for the shape of the ROAD and for nothing else. There was no
     * following-distance term at any difficulty. Probed at six units behind a
     * car doing 25 while doing 92, every level asked for FULL THROTTLE.
     *
     * Worse for this level specifically, because `drafts` deliberately parks
     * it in the other car's slipstream — dead straight at them — so the one
     * profile most likely to be there was the one with no reason to lift.
     *
     * ── BOXED IN, BECAUSE THAT IS WHEN LIFTING IS THE ONLY OPTION ──────────
     *
     * The first version of this test put one slow car on an open straight and
     * expected braking. It got full throttle, and it was RIGHT to: with the
     * whole width of the road available the car goes around, which is racing.
     * The rule only has to fire when going around is not on offer. So the
     * scenario is a car ahead and both sides blocked — and getting that wrong
     * would have had me "fixing" correct behaviour.
     */
    const idx = 20;
    const p = straightTrack.points[idx], h = straightTrack.headings[idx];
    const fwd = { x: Math.sin(h), z: -Math.cos(h) };
    const side = { x: Math.cos(h), z: Math.sin(h) };
    const place = (ahead, lat, speed) => {
      const rs = createGpCarState(straightTrack, 3);
      rs.phase = 'racing'; rs.nearestIdx = idx;
      rs.car.x = p.x + fwd.x * ahead + side.x * lat;
      rs.car.z = p.z + fwd.z * ahead + side.z * lat;
      rs.car.heading = h; rs.car.speed = speed;
      return rs;
    };
    const me = place(0, 0, MAX_SPEED);
    me.raceTimeSec = 5;
    const field = [me, place(6, 0, 25), place(5, -5, 25), place(5, 5, 25)];
    expect(computeGpAIInput(me, 'verstappen', field).throttle,
      'boxed in behind a car doing a quarter its speed, it still floors it')
      .toBeLessThan(0);
    // And the levels that are not advertised as clean still barge, which is
    // their existing tested behaviour and not this change's business.
    expect(computeGpAIInput(me, 'hard', field).throttle).toBeGreaterThan(0);
  });

  it('does NOT brake for a car it has already pulled out to pass', () => {
    /**
     * The half of the rule that is easy to leave out, and leaving it out was
     * not a small bug: the first version braked from 40 units back while still
     * on the leader's line and settled into a stand-off — brake, drop back,
     * allowance grows, accelerate, close, brake — winning ZERO of 118 races.
     * A following rule that fires while you are overtaking is a handbrake.
     *
     * Alongside rather than behind: same gap, but off to the side, where the
     * car ahead is no longer in the way.
     */
    const idx = 20;
    const p = straightTrack.points[idx], h = straightTrack.headings[idx];
    const me = createGpCarState(straightTrack, 3);
    me.phase = 'racing'; me.raceTimeSec = 5; me.nearestIdx = idx;
    me.car.x = p.x; me.car.z = p.z; me.car.heading = h; me.car.speed = MAX_SPEED;
    const them = createGpCarState(straightTrack, 3);
    them.phase = 'racing'; them.nearestIdx = idx;
    them.car.x = p.x + Math.sin(h) * 8 + Math.cos(h) * 9;   // eight ahead, nine to the side
    them.car.z = p.z - Math.cos(h) * 8 + Math.sin(h) * 9;
    them.car.heading = h; them.car.speed = 25;
    expect(computeGpAIInput(me, 'verstappen', [me, them]).throttle,
      'it lifts for a car that is no longer in its way').toBeGreaterThan(0);
  });

  it('leaves the other three difficulties driving exactly as they did', () => {
    // The rule is gated on the profile, and this is the measurement that says
    // the gate holds — the other levels still drive into the back of people,
    // which is their existing, tested behaviour and not this change's business.
    for (const level of ['easy', 'medium', 'hard']) {
      for (const gap of [6, 10, 16, 25]) {
        expect(closingOn(level, gap, 25).throttle, `${level} started braking for traffic`)
          .toBeGreaterThan(0);
      }
    }
  });
});

describe('what the setup screens open on', () => {
  it('DEFAULTS THE CATCH-UP BOOST ON, for every difficulty including Verstappen', async () => {
    /**
     * This defaulted to OFF for Verstappen for exactly one release, on the
     * measurement in the sibling test below: with the boost on, that level wins
     * 43 races of 118 against Hard's 45, and with it off, 98 against 60.
     *
     * The owner played both and asked for it back on. Recorded rather than
     * argued because the number does not settle it — it says what the setting
     * costs the fastest driver, not what the race is like to be in.
     */
    const { CATCHUP_DEFAULT_FOR, AI_LEVELS } =
      await import('../../../pages/games/grandPrix/utils/raceSetup');
    for (const level of AI_LEVELS) {
      expect(CATCHUP_DEFAULT_FOR(level), `${level} no longer starts with the boost on`)
        .toBe(true);
    }
  });

  it('opens on the same named track on BOTH screens', async () => {
    /**
     * By NAME, and asserted to be a real circuit. TRACKS[0] was the old default
     * and it means "whatever is first today" — the list is hand-ordered, 118
     * long and appended to, so that default moves whenever somebody reorders
     * it. A default nobody chose is the thing this guards.
     *
     * Source-checked on both files for the reason raceSetup.js exists at all:
     * these two screens held the same literals separately once and drifted.
     */
    const { DEFAULT_TRACK_NAME } =
      await import('../../../pages/games/grandPrix/utils/raceSetup');
    expect(TRACKS.some((t) => t.name === DEFAULT_TRACK_NAME),
      `${DEFAULT_TRACK_NAME} is not a track in the game`).toBe(true);
    for (const file of ['GrandPrixAIGame', 'GrandPrixHostGame']) {
      const src = fs.readFileSync(`src/pages/games/grandPrix/${file}.jsx`, 'utf8');
      expect(src.includes('useState(DEFAULT_TRACK_NAME)'),
        `${file} still opens on whatever track happens to be first`).toBe(true);
    }
  });

  it('is wired to the difficulty buttons on BOTH setup screens', () => {
    /**
     * The pairing is a no-op while every level wants the same default, and it
     * stays wired anyway: it is the seam a per-level default goes back into,
     * and it has already been needed once. Unhooking it would mean rediscovering
     * this — and `catchupTouched` with it, which is what stops a default from
     * overriding somebody who set the toggle deliberately.
     */
    for (const file of ['GrandPrixAIGame', 'GrandPrixHostGame']) {
      const src = fs.readFileSync(`src/pages/games/grandPrix/${file}.jsx`, 'utf8');
      expect(src.includes('CATCHUP_DEFAULT_FOR'), `${file} never reads the default`).toBe(true);
      expect(src.includes('catchupTouched'), `${file} would override a deliberate choice`).toBe(true);
      expect(src.includes('onClick={() => pickDifficulty(d)}'),
        `${file}'s difficulty buttons bypass the pairing`).toBe(true);
    }
  });
});

describe('the Verstappen level passes without hitting anybody', () => {
  /**
   * Reported after the rear-end fix shipped: "keeps hitting players a lot when
   * passing". A different failure from the last one — side contact during the
   * overtake itself, not running into the back of a queue — and invisible to
   * every bench in this file, because all of those put AI against AI and AI
   * cars politely drive the same line at the same pace.
   *
   * So this one models a PLAYER: a car holding a fixed line at a fixed speed,
   * caught by the AI at a much higher one. Seven positions across the road, on
   * five circuits, one overtake each.
   */
  const holdLine = (rs, wantLat, speed) => {
    const t = rs.track;
    const nh = t.headings[rs.nearestIdx] ?? rs.car.heading;
    const np = t.points[rs.nearestIdx];
    let he = nh - rs.car.heading;
    while (he > Math.PI) he -= Math.PI * 2;
    while (he < -Math.PI) he += Math.PI * 2;
    const lat = (rs.car.x - np.x) * Math.cos(nh) + (rs.car.z - np.z) * Math.sin(nh);
    const cross = Math.atan2(-1.4 * (lat - wantLat), Math.max(10, Math.abs(rs.car.speed)));
    return {
      throttle: rs.car.speed < speed ? 1 : -0.2,
      steer: Math.max(-1, Math.min(1, (he + cross) * 1.6)),
    };
  };

  const overtakes = (level) => {
    const R = CAR_COLLIDE_RADIUS * 2;
    let contacts = 0, completed = 0, runs = 0;
    for (const frac of [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9]) {
      for (const ti of [0, 4, 9, 15, 22]) {
        const t = TRACKS[ti], start = 10;
        const h = t.headings[start], p = t.points[start];
        const wantLat = (wallLimitAt(t, start) - 3) * frac;
        const me = createGpCarState(t, 3);
        me.phase = 'racing'; me.raceTimeSec = 5; me.nearestIdx = start;
        me.car.x = p.x; me.car.z = p.z; me.car.heading = h; me.car.speed = 70;
        const you = createGpCarState(t, 3);
        you.phase = 'racing'; you.nearestIdx = start;
        you.car.x = p.x + Math.sin(h) * 24 + Math.cos(h) * wantLat;
        you.car.z = p.z - Math.cos(h) * 24 + Math.sin(h) * wantLat;
        you.car.heading = h; you.car.speed = 45;
        const cars = [me, you];
        let touching = false, passed = false;
        for (let f = 0; f < 60 * 25; f++) {
          updateRaceBoosts(cars, { catchup: false });
          const a = computeGpAIInput(me, level, cars);
          me.throttle = a.throttle; me.steer = a.steer;
          const b = holdLine(you, wantLat, 45);
          you.throttle = b.throttle; you.steer = b.steer;
          stepGpCar(me, 1 / 60); stepGpCar(you, 1 / 60);
          const d = Math.hypot(me.car.x - you.car.x, me.car.z - you.car.z);
          if (d < R) { if (!touching) { contacts++; touching = true; } } else touching = false;
          resolveCarCollisions(cars);
          const fx = Math.sin(you.car.heading), fz = -Math.cos(you.car.heading);
          if ((me.car.x - you.car.x) * fx + (me.car.z - you.car.z) * fz > 6) passed = true;
        }
        completed += passed ? 1 : 0;
        runs++;
      }
    }
    return { contacts, completed, runs };
  };

  it('IS NO DIRTIER THAN HARD when it comes past a car holding a line', () => {
    /**
     * Against `hard` rather than against a fixed number, because five of these
     * contacts belong to the overtake logic every level shares — all five are
     * the case where the other car sits dead on the centreline, and `hard`
     * collects exactly the same five. Pinning an absolute would make this test
     * fail the day somebody improves that shared path.
     *
     * It was 26 when this was written, against hard's 5.
     */
    const v = overtakes('verstappen');
    const h = overtakes('hard');
    expect(v.contacts, `verstappen made ${v.contacts} contacts in ${v.runs} `
      + `overtakes; hard made ${h.contacts}`).toBeLessThanOrEqual(h.contacts);
  });

  it('still actually gets past — a clean pass that never happens is not a pass', () => {
    // The trap this whole area keeps falling into. Two separate attempts at
    // clean racing reached zero contacts by never overtaking anything: one won
    // 0 races of 118, the other 6. Cleanliness is only worth having alongside
    // the pass being completed, so both are asserted together.
    const v = overtakes('verstappen');
    expect(v.completed, 'it stopped completing overtakes').toBe(v.runs);
  });
});

describe('the catch-up boost in a race against other people', () => {
  it('RANKS A CAR THAT IS NEVER STEPPED, which is every opponent online', () => {
    /**
     * Reported as "in play with friends on the racing, the boost isn't applied".
     *
     * In a hosted race each phone simulates only its OWN car; everybody else is
     * a dead-reckoned ghost whose x/z/heading/speed are copied from telemetry.
     * Nothing steps a ghost, so nothing advanced its lapsCompleted or
     * nearestIdx — and raceProgress is exactly those two fields. Every opponent
     * therefore looked parked on the start line, the local player ranked FIRST
     * from lights to flag, and first place is the one place that gets no boost.
     * A player could be half a lap down and still be told they were leading.
     *
     * Invisible against AI, because every car in a vs-AI race is simulated
     * locally and has a real nearestIdx. Only wrong for cars belonging to other
     * people — which is only the friends mode.
     *
     * This is the assertion the fix has to satisfy: given ghosts whose standing
     * has been applied from their samples, the trailing car gets the boost.
     */
    const t = TRACKS[0];
    const mk = (idx, laps = 0) => {
      const rs = createGpCarState(t, 3);
      rs.phase = 'racing';
      rs.nearestIdx = idx;
      rs.lapsCompleted = laps;
      return rs;
    };
    const me = mk(10);                 // last on the road
    const ghostA = mk(200);
    const ghostB = mk(120);
    updateRaceBoosts([me, ghostA, ghostB]);
    expect(me.catchupBoost, 'the trailing player got no boost').toBe(CATCHUP_LAST_BOOST);
    expect(ghostA.catchupBoost, 'the leader was paid a boost').toBe(0);

    // And the shape the bug actually produced: ghosts stuck at zero progress.
    const stuckA = mk(0);
    const stuckB = mk(0);
    const meAgain = mk(10);
    updateRaceBoosts([meAgain, stuckA, stuckB]);
    expect(meAgain.catchupBoost,
      'with opponents stuck at the start line the local car is ranked first')
      .toBe(0);
  });

  it('applies a remote sample\'s lap and progress, not just its position', () => {
    // A source check, because the bug is in a screen that cannot be mounted
    // here — it needs a live room, four phones and a Firestore subscription.
    // What CAN be pinned is that the ghost update reads the two fields the
    // ranking depends on, which are already on the wire for the HUD's gaps.
    const src = fs.readFileSync('src/pages/games/grandPrix/GrandPrixRace.jsx', 'utf8');
    const ghostBlock = src.slice(src.indexOf('rs.car.speed = latest.speed;'));
    expect(ghostBlock.includes('rs.lapsCompleted = latest.lap'),
      'a ghost\'s lap count is never applied, so it ranks as lap 0 forever').toBe(true);
    expect(ghostBlock.includes('rs.nearestIdx ='),
      'a ghost\'s progress round the lap is never applied').toBe(true);
    expect(ghostBlock.includes('rs.phase = latest.phase'),
      'a finished ghost keeps being ranked among the cars still racing').toBe(true);
  });
});
