/**
 * slipstream.test.js — the tow pays when you are in it, and not when you aren't.
 *
 * Reported as "when someone gets into slipstream, they no longer get the boost.
 * But if they are out of it they still get it." Two separate faults that
 * happened to produce one sentence, so there are two groups of cases here.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  createGpCarState, updateRaceBoosts, DRAFT_RANGE, DRAFT_LATERAL,
  DRAFT_LINGER_MS, CAR_COLLIDE_RADIUS,
} from '../../../pages/games/grandPrix/utils/physics';
import { TRACKS } from '../../../pages/games/dailyRacer/utils/tracks';

/**
 * A CLOCK THE TEST OWNS. updateRaceBoosts measures the linger against
 * performance.now(), so a loop that runs in under a millisecond of wall time
 * never lets it expire — which reads as "the tow is permanent" and is purely an
 * artifact of the harness. This bit the bench that found the bug.
 */
let clock;
let realNow;
beforeEach(() => {
  clock = 100000;
  realNow = performance.now;
  performance.now = () => clock;
});
afterEach(() => { performance.now = realNow; });
const advance = (ms) => { clock += ms; };

const track = TRACKS[0];

/** The straightest stretch available, so the corner gate is never the reason
 *  a case fails. */
const SI = (() => {
  const n = track.points.length;
  for (let i = 20; i < n - 30; i++) {
    let dh = track.headings[(i + 8) % n] - track.headings[i];
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    if (Math.abs(dh) < 0.005) return i;
  }
  return 40;
})();

/** A car `back` units behind the point at SI and `side` units to its side. */
function carAt(back, side = 0) {
  const rs = createGpCarState(track, 3);
  rs.phase = 'racing';
  const h = track.headings[SI];
  const p = track.points[SI];
  rs.car.x = p.x - Math.sin(h) * back + Math.cos(h) * side;
  rs.car.z = p.z + Math.cos(h) * back + Math.sin(h) * side;
  rs.car.heading = h;
  rs.car.speed = 80;
  rs.nearestIdx = SI;
  return rs;
}

/** Move a car straight backwards along the road. */
function dropBack(rs, units) {
  const h = track.headings[SI];
  rs.car.x -= Math.sin(h) * units;
  rs.car.z += Math.cos(h) * units;
}

describe('getting into the tow', () => {
  it('pays a car tucked right up behind another', () => {
    /**
     * THE BUG. The gate was `ahead < 4`, and two cars in contact sit
     * CAR_COLLIDE_RADIUS * 2 = 3.2 units apart — the collision resolver parks
     * them at exactly that. So the closest tow in the game, the one a player
     * drives for, sat in a dead band and paid nothing.
     */
    const leader = carAt(0);
    const follower = carAt(CAR_COLLIDE_RADIUS * 2);
    updateRaceBoosts([leader, follower], { catchup: false });
    expect(follower.draftBoost, 'nose-to-tail is the tow, not the absence of one').toBe(1);
  });

  it('pays across the whole range from touching to the limit', () => {
    const gaps = [3.2, 4, 6, 12, 20, 28, 31];
    for (const gap of gaps) {
      const leader = carAt(0);
      const follower = carAt(gap);
      updateRaceBoosts([leader, follower], { catchup: false });
      expect(follower.draftBoost, `no tow at ${gap} units behind`).toBe(1);
    }
  });

  it('stops paying past the range', () => {
    const leader = carAt(0);
    const follower = carAt(DRAFT_RANGE + 4);
    updateRaceBoosts([leader, follower], { catchup: false });
    expect(follower.draftBoost).toBe(0);
  });

  it('does not pay for a car running ALONGSIDE', () => {
    // What the old distance gate was really for, and the reason the fix is a
    // direction rather than a smaller number: side by side, the gap is almost
    // all lateral and almost no "ahead".
    const a = carAt(0);
    const b = carAt(0.2, CAR_COLLIDE_RADIUS * 2);
    updateRaceBoosts([a, b], { catchup: false });
    expect(b.draftBoost, 'a car beside you is not towing you').toBe(0);
    expect(a.draftBoost).toBe(0);
  });

  it('does not pay the car in front', () => {
    const leader = carAt(0);
    const follower = carAt(10);
    updateRaceBoosts([leader, follower], { catchup: false });
    expect(leader.draftBoost, 'the leader is towing, not being towed').toBe(0);
  });

  it('does not pay a car too far to the side to be in the wake', () => {
    const leader = carAt(0);
    const follower = carAt(10, DRAFT_LATERAL + 2);
    updateRaceBoosts([leader, follower], { catchup: false });
    expect(follower.draftBoost).toBe(0);
  });
});

describe('leaving the tow', () => {
  it('carries briefly when pulling out alongside, so a pass can be completed', () => {
    // The linger's actual purpose. Moving sideways to overtake must not cut
    // the boost at the exact moment it is needed.
    const leader = carAt(0);
    const follower = carAt(8);
    updateRaceBoosts([leader, follower], { catchup: false });
    expect(follower.draftBoost).toBe(1);

    // pull out sideways, still right next to them
    follower.car.x += Math.cos(track.headings[SI]) * (DRAFT_LATERAL + 2);
    follower.car.z += Math.sin(track.headings[SI]) * (DRAFT_LATERAL + 2);
    advance(200);
    updateRaceBoosts([leader, follower], { catchup: false });
    expect(follower.draftBoost, 'the tow was cut mid-overtake').toBe(1);
  });

  it('carries on the CLOCK even for a car that has dropped back, deliberately', () => {
    /**
     * ── A DOCUMENTED DECISION, NOT AN OVERSIGHT ────────────────────────────
     *
     * This looks like a bug and was reported as one — "if they are out of it
     * they still get it" — so the case is here to state that it is a choice and
     * to fail loudly if somebody quietly changes it.
     *
     * Ending the linger by distance was implemented and measured. It costs the
     * Verstappen difficulty its entire margin over hard, at every threshold
     * tried from one to four times the tow's range, because a clean-racing AI
     * runs at a deliberate distance and leans on the linger far harder than a
     * tailgating one. The table is in physics.js.
     *
     * The report is answered by the dead band at the front of the tow instead,
     * which explains both halves of it on its own — see the group above.
     */
    const leader = carAt(0);
    const follower = carAt(8);
    updateRaceBoosts([leader, follower], { catchup: false });
    expect(follower.draftBoost).toBe(1);

    dropBack(follower, DRAFT_RANGE + 20);
    advance(100);
    updateRaceBoosts([leader, follower], { catchup: false });
    expect(follower.draftBoost, 'the linger stopped being a clock').toBe(1);
  });

  it('is bounded — the linger is a timeout, not a licence', () => {
    // Whatever else changes, the boost must end. A car that leaves the tow and
    // never comes back is on its own within DRAFT_LINGER_MS.
    const leader = carAt(0);
    const follower = carAt(8);
    updateRaceBoosts([leader, follower], { catchup: false });

    dropBack(follower, DRAFT_RANGE + 20);
    advance(DRAFT_LINGER_MS + 100);
    updateRaceBoosts([leader, follower], { catchup: false });
    expect(follower.draftBoost).toBe(0);
  });
});
