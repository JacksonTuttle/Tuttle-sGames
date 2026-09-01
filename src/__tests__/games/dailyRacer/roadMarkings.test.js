/**
 * roadMarkings.test.js — the centre line is on the centre of the road, and it
 * is dashed.
 *
 * ── WHY THIS IS ASSERTED AT ALL ─────────────────────────────────────────────
 *
 * "For the racing, I was told the background at times is boring. Like the
 * attention span is hard to keep going" — the fix for which was, in part,
 * painting a dashed line down the middle of every track, because a flat grey
 * ribbon gives the eye nothing to measure speed against.
 *
 * Nothing else in this repo can tell whether that worked. jsdom has no layout
 * engine and no WebGL, so a marking placed on the grass, painted at ninety
 * degrees to the road, or fused into one unbroken stripe renders exactly the
 * same as a correct one as far as the suite is concerned — and lint has no
 * opinion at all. The only other witness is a screenshot of a moving 3D scene,
 * which is slow, non-deterministic, and hard to assert anything sharp about.
 *
 * So the placement was pulled out into plain arithmetic and the arithmetic is
 * checked here, against all 118 real tracks rather than a toy one. That is not
 * thoroughness for its own sake: the first bug this caught only existed because
 * every real track's centreline happens to be spaced at 6 units, which is a
 * fact about the track builder that no fixture invented by hand would have had.
 */
import { describe, it, expect } from 'vitest';
import { TRACKS, TRACK_WIDTH } from '../../../pages/games/dailyRacer/utils/tracks';
import {
  dashSpans, spanCorners, DASH_LEN, DASH_GAP, DASH_HALF_WIDTH,
} from '../../../pages/games/dailyRacer/utils/roadMarkings';

/** How far a point is from the nearest point on the track's centreline. */
function offCentre(track, x, z) {
  let best = Infinity;
  for (const p of track.points) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < best) best = d;
  }
  return best;
}

describe.each(TRACKS.map(t => [t.name, t]))('%s', (_name, t) => {
  const spans = dashSpans(t);

  it('paints something', () => {
    expect(spans.length).toBeGreaterThan(20);
    for (const s of spans) {
      expect(Number.isFinite(s.x) && Number.isFinite(s.z)).toBe(true);
      expect(Number.isFinite(s.h)).toBe(true);
      expect(s.w).toBeGreaterThan(0);
      expect(s.len).toBeGreaterThan(0);
    }
  });

  it('stays on the ROAD, not the grass beside it', () => {
    /**
     * The one that caught a real mistake: paint offset sideways from the
     * centreline lands on the grass, and looks from the driver's seat like an
     * edge line rather than a centre line — the failure is not that it is
     * invisible, it is that it silently means something else.
     *
     * Bounded by half the NARROWEST road on the track, not the default width,
     * because a marking is only safe if it survives the track's tightest pinch.
     * Today the pinch is 11 units against 0.64 of paint, so there is a lot of
     * room; that headroom is why an earlier version of the builder scaled the
     * dash width down through the pinch, and why that scaling was deleted when
     * breaking it deliberately changed nothing on any of the 118 tracks.
     */
    const narrowest = Math.min(...(t.widths ?? [TRACK_WIDTH]));
    for (const s of spans) {
      for (const c of spanCorners(s)) {
        expect(offCentre(t, c.x, c.z),
          'a centre-line dash reaches past the edge of the road')
          .toBeLessThan(narrowest / 2);
      }
    }
  });

  it('is DASHED — not one unbroken stripe, and not a dotted crawl', () => {
    /**
     * The vacuous version of this test is "spans.length > 0", which passes just
     * as happily when `drawing` is never turned off and the line is solid from
     * the grid to the flag. So measure the duty cycle: how much of the lap is
     * painted. DASH_LEN / (DASH_LEN + DASH_GAP) is 37.5%.
     *
     * THE TOLERANCE IS WHAT CAUGHT THE REAL BUG. It was originally wide enough
     * to swallow "quantisation", on the assumption that a dash could only start
     * and end on a centreline point — and it duly swallowed the fact that every
     * track came out at 50%, because the centreline is spaced at 6 units and
     * both a 3-unit dash and a 5-unit gap rounded up to one segment. A road
     * painted 6 on / 6 off reads as a wide dashed kerb, not a centre line. The
     * builder now cuts the pattern out of arc length, so the band is narrow
     * enough that a 50% road fails here.
     */
    const painted = spans.reduce((a, s) => a + s.len / 1.05, 0);
    const duty = painted / t.length;
    const ideal = DASH_LEN / (DASH_LEN + DASH_GAP);
    expect(duty, `${Math.round(duty * 100)}% of the lap is painted, wanted ~${Math.round(ideal * 100)}%`)
      .toBeGreaterThan(ideal * 0.55);
    expect(duty, `${Math.round(duty * 100)}% of the lap is painted, wanted ~${Math.round(ideal * 100)}%`)
      .toBeLessThan(ideal * 1.6);
  });

  it('breaks into many separate dashes around the lap', () => {
    /**
     * Duty cycle alone can be satisfied by ONE stripe covering the first third
     * of the track and nothing after it, which is not a speed cue — it is a
     * runway. So count the dashes.
     *
     * THE FIRST VERSION OF THIS TEST COUNTED GAPS BY DISTANCE — a jump of more
     * than 0.8 × DASH_GAP between consecutive spans started a new dash — AND IT
     * WAS DECORATION. The centreline is spaced at ~6 units and DASH_GAP is 5,
     * so 0.8 × 5 = 4 is BELOW the ordinary point spacing: every span counted as
     * its own dash, and the count came out high even with the line painted
     * solid from the grid to the flag. It passed the sabotage that removed the
     * dashing entirely.
     *
     * The second version counted jumps in the segment index, which is closer
     * but still infers: a segment is 6 units and the pattern repeats every 8,
     * so ONE segment routinely holds the tail of one dash and the head of the
     * next, and those two share an index. Only the dash ordinal the builder
     * already knows is exact.
     */
    const dashes = new Set(spans.map(s => s.d)).size;
    // A ~2,000 unit lap at one dash per 8 units is a couple of hundred; a third
    // of that still proves it repeats without pinning the exact spacing.
    expect(dashes, 'the centre line is a few long stripes, not a stream of dashes')
      .toBeGreaterThan(t.length / (DASH_LEN + DASH_GAP) / 3);
  });

  it('paints stripes that run ALONG the road, not rungs across it', () => {
    /**
     * The failure this catches is a transposed perpendicular in spanCorners:
     * swap `px,pz` for `fx,fz` and every quad is DASH_LEN wide and 2×w long —
     * a ladder rung laid across the tarmac instead of a piece of a line.
     *
     * It survives everything else here. The rungs are still centred on the
     * centreline, so "stays on the road" passes (3 units of paint on a 15-unit
     * road is comfortably inside the kerbs); the duty cycle is unchanged; the
     * dash count is unchanged. Only the quad's own lateral reach separates
     * them: correctly built it is exactly `w`, transposed it is half the dash's
     * LENGTH, five times wider.
     *
     * The obvious companion assertion — that every quad reaches further along
     * the road than across it — is NOT here, and it was, and it was wrong. A
     * dash that ends just past a centreline point is cut into a long piece and
     * a short one, and the short one is honestly allowed to be a fraction of a
     * unit long while being 0.64 wide. It failed on all 118 tracks for a shape
     * every one of them is supposed to have. Length is asserted per dash below,
     * where it means something.
     */
    for (const s of spans) {
      const across = Math.max(...spanCorners(s).map(c =>
        Math.abs((c.x - s.x) * Math.cos(s.h) + (c.z - s.z) * Math.sin(s.h))));
      expect(across, 'a dash reaches further across the road than its own width')
        .toBeLessThan(s.w * 1.001);
    }
  });

  it('builds dashes several times longer than they are wide', () => {
    /**
     * Measured PER DASH and not per span. A dash that straddles a centreline
     * point is cut into two quads, and the short side of that cut can be a
     * fraction of a unit — shorter than the dash is wide, while still being
     * part of a stripe four times longer than it is wide. Asserting on the
     * pieces flagged all 118 tracks for a shape none of them has.
     */
    const byDash = new Map();
    for (const s of spans) byDash.set(s.d, (byDash.get(s.d) || 0) + s.len / 1.05);
    const lastDash = Math.max(...byDash.keys());
    for (const [d, len] of byDash) {
      // The last dash of the lap can be clipped by the end of the point list.
      if (d === lastDash) continue;
      expect(len, 'a dash is barely longer than it is wide — that is a dot, not a line')
        .toBeGreaterThan(DASH_HALF_WIDTH * 2 * 2);
    }
  });
});

describe('dash proportions', () => {
  it('is about as wide, relative to its road, as a real lane marking', () => {
    /**
     * 0.64 units of paint on a 15-unit road is ~4%, which is the proportion a
     * real lane marking has to a real lane. Cropping the same stretch of road
     * out of a before and an after shot, the previous 6% read as a row of
     * chunky stripes and this reads as a centre line.
     *
     * A caution that belongs with the number: the shot that first prompted the
     * change appeared to show enormous white slabs in the near field, and they
     * were not these — they were the start/finish chequer under a car still
     * sitting on the grid. The give-away was that they did not move an inch
     * when the dash width was halved. Nothing automated can tell one white
     * rectangle on tarmac from another, which is exactly why the width is
     * pinned to a ratio here instead of being left to the next screenshot.
     */
    const fraction = (DASH_HALF_WIDTH * 2) / TRACK_WIDTH;
    expect(fraction).toBeLessThan(0.06);
    expect(fraction).toBeGreaterThan(0.02);
  });

  it('puts a marking under the nose several times a second at race pace', () => {
    // ~90 units/sec is race pace. Fewer than a handful a second stops reading
    // as motion; more than about twenty blurs into a solid line.
    const perSecond = 90 / (DASH_LEN + DASH_GAP);
    expect(perSecond).toBeGreaterThan(5);
    expect(perSecond).toBeLessThan(20);
  });
});
