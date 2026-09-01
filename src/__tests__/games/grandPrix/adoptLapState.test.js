/**
 * adoptLapState.test.js — a host migration must not cost the AI a lap.
 *
 * Second cause of the same report ("the ai will randomly be behind a lap...
 * out of no where"), independent of the live-feed ordering bug. When the host's
 * phone drops off, another player claims host duties and starts simulating four
 * AI cars that were ghosts a moment ago. Ghosts are never stepped, so their
 * cpNext has sat at 0 all race, and the finish line is only credited once every
 * checkpoint is collected.
 */
import { describe, it, expect } from 'vitest';
import { adoptLapState, createGpCarState, stepGpCar } from
  '../../../pages/games/grandPrix/utils/physics';
import { TRACKS } from '../../../pages/games/dailyRacer/utils/tracks';

const track = TRACKS[0];
const [CP1, CP2] = track.checkpoints;

/** A car that has been rendered from the network all race: position known,
 *  lap bookkeeping never touched. */
function ghost(atIdx) {
  const rs = createGpCarState(track, 3);
  rs.phase = 'racing';
  rs.nearestIdx = atIdx;
  const p = track.points[atIdx];
  rs.car.x = p.x; rs.car.z = p.z; rs.car.heading = track.headings[atIdx];
  rs.lapsCompleted = 2;   // kept up to date from the samples
  rs.cpNext = 0;          // never was
  return rs;
}

describe('taking over a car that was a ghost', () => {
  it('credits the checkpoints the car has already driven past', () => {
    const rs = ghost(CP2 + 10);
    adoptLapState(rs);
    expect(rs.cpNext).toBe(2);
  });

  it('credits only the ones actually behind it', () => {
    const rs = ghost(CP1 + 10);
    adoptLapState(rs);
    expect(rs.cpNext, 'a car between the two checkpoints has passed one').toBe(1);
  });

  it('credits none for a car that has just crossed the line', () => {
    const rs = ghost(5);
    adoptLapState(rs);
    expect(rs.cpNext).toBe(0);
  });

  it('changes nothing on the original host at lights-out', () => {
    // The same call runs on the host that has owned the car since the start.
    // A fresh car is at index 0 with nothing behind it, so this must be inert
    // — otherwise the fix for a migration would break every normal race.
    const rs = createGpCarState(track, 3);
    const before = { cpNext: rs.cpNext, finishAlongPrev: rs.finishAlongPrev };
    adoptLapState(rs);
    expect({ cpNext: rs.cpNext, finishAlongPrev: rs.finishAlongPrev }).toEqual(before);
  });

  it('re-arms the finish-plane sample so it is primed from where the car IS', () => {
    const rs = ghost(CP2 + 10);
    rs.finishAlongPrev = 999;   // whatever a previous owner left behind
    adoptLapState(rs);
    expect(rs.finishAlongPrev).toBeNull();
  });
});

describe('the lap that used to go missing', () => {
  /**
   * ── WHAT THIS HAD TO MEASURE, AND WHAT IT MEASURED FIRST ────────────────
   *
   * The obvious version asked "does the lap get credited?" and its control arm
   * — the same car with a ghost's cpNext — PASSED. Of course it did: the
   * un-adopted car is not denied the lap forever, it just has to drive all the
   * way round again to collect the checkpoints it is not credited with, and a
   * two-minute simulation is long enough to do that. The test would have gone
   * green with the fix deleted.
   *
   * The bug is a DISTANCE, so that is what is measured: how far round the
   * circuit the car travels before the lap lands. Under one lap is correct;
   * over one lap is the missing lap the player sees.
   */
  const N = track.points.length;

  /** Drives to the next credited lap; returns laps-of-track covered getting
   *  there, or null if it never arrived. Steering follows the track's own
   *  points rather than computeGpAIInput, so tuning the AI cannot move it. */
  function distanceToNextLap(rs) {
    let travelled = 0;
    let prevIdx = rs.nearestIdx;
    for (let f = 0; f < 60 * 180; f++) {
      const nextIdx = (rs.nearestIdx + 6) % N;
      const p = track.points[nextIdx];
      let want = Math.atan2(p.x - rs.car.x, -(p.z - rs.car.z)) - rs.car.heading;
      while (want > Math.PI) want -= Math.PI * 2;
      while (want < -Math.PI) want += Math.PI * 2;
      rs.throttle = 1;
      rs.steer = Math.max(-1, Math.min(1, want * 2));
      stepGpCar(rs, 1 / 60);

      let d = rs.nearestIdx - prevIdx;
      if (d < -N / 2) d += N;          // wrapped past the line
      else if (d > N / 2) d -= N;      // wrapped backwards
      travelled += d;
      prevIdx = rs.nearestIdx;

      if (rs.lapsCompleted > 2) return travelled / N;
    }
    return null;
  }

  const atThreeQuarters = () => {
    const rs = ghost(Math.floor(N * 0.75));
    rs.startedAt = performance.now();
    rs.lapStartedAt = rs.startedAt;
    return rs;
  };

  it('lands within the quarter lap the car had left to drive', () => {
    const rs = atThreeQuarters();
    adoptLapState(rs);
    const laps = distanceToNextLap(rs);
    expect(laps, 'never got the lap at all').not.toBeNull();
    expect(laps, `took ${laps?.toFixed(2)} laps to be credited`).toBeLessThan(0.5);
  });

  it('took an entire extra lap without the fix, which is the bug', () => {
    // The control arm, and the reason the assertion above is a distance. Same
    // car, same drive, cpNext left where a ghost leaves it.
    const rs = atThreeQuarters();
    // deliberately no adoptLapState
    const laps = distanceToNextLap(rs);
    expect(laps, 'never got the lap at all').not.toBeNull();
    expect(laps, `only took ${laps?.toFixed(2)} laps — the bug is not reproduced, `
      + 'so the case above proves nothing').toBeGreaterThan(1);
  });
});
