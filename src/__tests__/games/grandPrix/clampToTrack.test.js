/**
 * clampToTrack.test.js — a ghost stays on the road.
 *
 * Reported as "at times it's kinda jittery and jumping, like it looked like at
 * times players went through walls". A remote car is projected forward from its
 * newest sample along its own heading — a straight line — and the track is not
 * straight. Nothing clamped the result, because the clamp lives in stepGpCar
 * and a ghost is never stepped.
 */
import { describe, it, expect } from 'vitest';
import { clampToTrack } from '../../../pages/games/grandPrix/utils/liveFeed';
import { nearestOnTrackLooped, wallLimitAt } from
  '../../../pages/games/grandPrix/utils/physics';
import { TRACKS } from '../../../pages/games/dailyRacer/utils/tracks';

const track = TRACKS[0];

/** How far past the barrier is this point, measured independently of the
 *  function under test? 0 when on the road. */
function overhang(t, fromIdx, x, z) {
  const { idx } = nearestOnTrackLooped(t, x, z, fromIdx);
  const np = t.points[idx];
  const nh = t.headings[idx];
  const lateral = (x - np.x) * Math.cos(nh) + (z - np.z) * Math.sin(nh);
  return Math.max(0, Math.abs(lateral) - wallLimitAt(t, idx));
}

/** A point `side` units to the left/right of the centreline at `idx`. */
function beside(t, idx, side) {
  const p = t.points[idx];
  const h = t.headings[idx];
  return { x: p.x + Math.cos(h) * side, z: p.z + Math.sin(h) * side };
}

describe('keeping a dead-reckoned ghost inside the walls', () => {
  it('leaves a car that is already on the road exactly where it is', () => {
    // The common case by far. A clamp that nudges an innocent position would
    // be a new source of the jitter it is here to remove.
    const p = beside(track, 40, 2);
    const out = clampToTrack(track, 40, p.x, p.z);
    expect(out.clamped).toBe(false);
    expect(out.x).toBe(p.x);
    expect(out.z).toBe(p.z);
  });

  it('pulls a car that is past the barrier back onto the road', () => {
    const limit = wallLimitAt(track, 40);
    const p = beside(track, 40, limit + 12);
    expect(overhang(track, 40, p.x, p.z), 'the test case is not actually outside')
      .toBeGreaterThan(10);

    const out = clampToTrack(track, 40, p.x, p.z);
    expect(out.clamped).toBe(true);
    expect(overhang(track, 40, out.x, out.z)).toBeLessThan(0.01);
  });

  it('works on both sides', () => {
    const limit = wallLimitAt(track, 60);
    for (const side of [limit + 9, -(limit + 9)]) {
      const p = beside(track, 60, side);
      const out = clampToTrack(track, 60, p.x, p.z);
      expect(overhang(track, 60, out.x, out.z), `side ${side}`).toBeLessThan(0.01);
    }
  });

  it('moves the car the SHORT way — sideways, not along the road', () => {
    // Pulling it back along the track instead would teleport a ghost forwards
    // or backwards through the field, which is the jumping this is meant to
    // stop rather than cause.
    const limit = wallLimitAt(track, 40);
    const p = beside(track, 40, limit + 10);
    const out = clampToTrack(track, 40, p.x, p.z);
    const moved = Math.hypot(out.x - p.x, out.z - p.z);
    expect(moved).toBeGreaterThan(9);
    expect(moved, 'the correction wandered further than the overhang').toBeLessThan(12);
  });

  /**
   * A STRAIGHT-LINE projection from the centreline, which is exactly what the
   * dead-reckoner does: newest sample, its heading, its speed, times the
   * sample's age. On a corner it leaves the road, and that is the bug.
   */
  function projectForward(t, idx, dist) {
    const p = t.points[idx];
    const h = t.headings[idx];
    return { x: p.x + Math.sin(h) * dist, z: p.z - Math.cos(h) * dist };
  }

  it('needs its second pass — one is not enough far off the road', () => {
    /**
     * ── THE FIRST VERSION OF THIS TEST WAS DECORATION ──────────────────────
     *
     * It pushed a car sideways off the centreline and asserted the clamp
     * recovered it, which one pass does perfectly well — the case passed with
     * the second pass deleted, so it proved nothing about the thing it was
     * named after.
     *
     * The second pass earns its place against a point that is far along AND far
     * to the side, which is what a straight-line projection into a corner
     * produces and what a sideways nudge never does. nearestOnTrackLooped
     * searches a window around the index it is handed, so such a point finds
     * the nearest entry in that window rather than on the circuit, and clamping
     * against that geometry leaves the car still outside.
     *
     * Found by sweeping rather than guessed: 1,484 of these exist across the
     * 118 tracks at projection distances the screen really reaches.
     */
    const t = TRACKS.find(x => x.name === 'Sunrise Speedway');
    const p = projectForward(t, 273, 60);
    expect(overhang(t, 273, p.x, p.z), 'this projection is not off the road')
      .toBeGreaterThan(10);
    const out = clampToTrack(t, 273, p.x, p.z);
    expect(overhang(t, out.idx, out.x, out.z)).toBeLessThan(0.01);
  });

  it('recovers every straight-line projection the dead-reckoner can make', () => {
    /**
     * The real shape of the bug, swept. At the screen's maximum extrapolation
     * — MAX_EXTRAP_SEC plus the latency compensation, against MAX_SPEED — a
     * projection runs about 60 units. Measured over 113,236 of these in a
     * driving bench, a third of them ended up outside the barrier, by as much
     * as 20 units. None may now.
     */
    const bad = [];
    for (const t of TRACKS) {
      for (let i = 0; i < t.points.length; i += 7) {
        for (const dist of [30, 45, 60]) {
          const p = projectForward(t, i, dist);
          if (overhang(t, i, p.x, p.z) < 0.05) continue;   // already on the road
          const out = clampToTrack(t, i, p.x, p.z);
          const still = overhang(t, out.idx, out.x, out.z);
          if (still > 0.05) bad.push(`${t.name} @${i} +${dist} → ${still.toFixed(2)}`);
        }
      }
    }
    expect(bad.slice(0, 5), `${bad.length} projections still leave the road`).toEqual([]);
  });

  it('never leaves a car outside, anywhere on any track', () => {
    /**
     * The claim the fix actually makes, swept rather than sampled. Every
     * eleventh point of every circuit, pushed well past the barrier on both
     * sides — the projection that caused this could overshoot by 20 units.
     */
    const bad = [];
    for (const t of TRACKS) {
      for (let i = 0; i < t.points.length; i += 11) {
        const limit = wallLimitAt(t, i);
        for (const side of [limit + 14, -(limit + 14)]) {
          const p = beside(t, i, side);
          const out = clampToTrack(t, i, p.x, p.z);
          const over = overhang(t, out.idx, out.x, out.z);
          if (over > 0.05) bad.push(`${t.name} @${i} side ${side.toFixed(1)} → ${over.toFixed(2)}`);
        }
      }
    }
    expect(bad.slice(0, 5), `${bad.length} ghost positions still outside the wall`)
      .toEqual([]);
  });

  it('survives a track that is missing, rather than throwing mid-frame', () => {
    // This runs inside the per-frame ghost loop. A throw there stops the whole
    // race rendering, which is far worse than a ghost briefly off the road.
    const out = clampToTrack(null, 3, 12, 34);
    expect(out).toEqual({ x: 12, z: 34, idx: 3, clamped: false });
  });
});
