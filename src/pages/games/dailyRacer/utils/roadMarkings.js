/**
 * roadMarkings.js — where the centre-line dashes go.
 *
 * ── WHY THIS IS A SEPARATE FILE FROM THE COMPONENT ──────────────────────────
 *
 * The component that draws these is a `.jsx` in `scene/`, and a component file
 * in this repo must not export anything but components — `react-refresh/
 * only-export-components` is the most common way lint goes above its baseline
 * here. That rule is what put this in `utils/`, but the reason it is WELCOME
 * here is that the interesting part of a road marking is arithmetic, and
 * arithmetic can be checked without a renderer.
 *
 * It matters that it is checked. jsdom has no layout engine and no WebGL, so a
 * marking placed on the grass, or on the wrong side of the road, or one long
 * unbroken stripe instead of dashes, all look identical to the unit suite and
 * identical to lint. The only other way to know is a screenshot of a moving 3D
 * scene, which is slow and hard to assert on. So the placement lives here where
 * it can be measured, and the component below it does nothing but hand the
 * numbers to three.js.
 */

/**
 * Dash length and the gap after it, in track units.
 *
 * A marking every 8 units at ~90 units a second is roughly eleven a second
 * streaming under the nose, which is the point of them: the reported complaint
 * was that racing feels like "the attention span is hard to keep going", and a
 * flat grey ribbon gives the eye nothing to measure speed against. Scenery on
 * the horizon barely moves at speed, so without markings the car reads as
 * hovering rather than travelling.
 */
export const DASH_LEN = 3;
export const DASH_GAP = 5;

/**
 * Half-width of a dash, in track units.
 *
 * The road is 15 units wide, so 0.64 units of paint is about 4% of it — the
 * same proportion a real lane marking has to a real lane.
 *
 * ── WHAT THE FIRST NUMBER WAS, AND WHAT NEARLY JUSTIFIED IT ─────────────────
 *
 * It started at 0.45 (6% of the road). A screenshot taken from inside a race
 * appeared to show that as a white SLAB in the near field, and the value was
 * cut on the strength of it. That reading was WRONG: the car in the shot was
 * still on the grid at 0 km/h, and the slabs under it were the start/finish
 * line's chequered strip, which is genuinely that size and is drawn by
 * TrackMarkers. A second shot after the change showed them completely
 * unaltered, which is what gave it away.
 *
 * The narrower number was kept anyway, on the honest reason rather than the
 * invented one: cropping the same stretch of road out of both shots side by
 * side, 0.45 reads as a row of chunky stripes and 0.32 reads as a centre line.
 * Recorded here because "a screenshot showed X" is only worth writing down if
 * the screenshot actually showed X — and a shot of a stationary car on the grid
 * is not a shot of the road at speed.
 */
export const DASH_HALF_WIDTH = 0.32;

/** Shorter than this and a piece of paint is dropped rather than drawn — see
 *  where it is used. Well under a tenth of DASH_LEN, so no dash visibly loses
 *  ground to it. */
const MIN_SPAN = 0.2;

/**
 * The four corners of one span's quad, in the winding order the renderer wants:
 * near-left, near-right, far-left, far-right.
 *
 * ── WHY THIS IS HERE AND NOT NEXT TO THE RENDERER ───────────────────────────
 *
 * It was next to the renderer, and that made the test that checks the markings
 * stay on the road a test of a COPY of this arithmetic rather than of the
 * arithmetic itself — the test had to re-derive the corners to measure them,
 * and a re-derivation agrees with the original by construction no matter which
 * of the two is wrong. Swapping the perpendicular for the forward vector here
 * paints rungs across the track instead of a line down it, and that mistake was
 * invisible to every check we run while the only copy the test could see was
 * its own.
 *
 * `px, pz` is the road's perpendicular (its right-hand side) and `fx, fz` is
 * forward, matching the convention RoadMesh builds the road ribbon with. If
 * those two ever disagree the paint lands at ninety degrees to the tarmac.
 */
export function spanCorners(s) {
  const px = Math.cos(s.h), pz = Math.sin(s.h);
  const fx = Math.sin(s.h), fz = -Math.cos(s.h);
  const x0 = s.x - fx * s.len / 2, z0 = s.z - fz * s.len / 2;
  const x1 = s.x + fx * s.len / 2, z1 = s.z + fz * s.len / 2;
  return [
    { x: x0 - px * s.w, z: z0 - pz * s.w },
    { x: x0 + px * s.w, z: z0 + pz * s.w },
    { x: x1 - px * s.w, z: z1 - pz * s.w },
    { x: x1 + px * s.w, z: z1 + pz * s.w },
  ];
}

/**
 * The quads that make up the centre line, as plain numbers.
 *
 * Each entry is one flat rectangle of paint: `{x, z}` is its midpoint, `h` the
 * road's heading there, `w` its half-width and `len` how far along the road it
 * runs. `i` is the centreline point it was cut from, which is what lets a
 * caller tell one dash from the next. A dash on a corner is several entries end
 * to end, so the line bends with the track instead of cutting the apex.
 *
 * ── WHY THIS WALKS ARC LENGTH INSTEAD OF COUNTING POINTS ────────────────────
 *
 * The first version emitted whole centreline segments and flipped between paint
 * and gap when the accumulated distance passed DASH_LEN or DASH_GAP. That is
 * simpler, and it silently produced the wrong road: the centreline of every
 * track in the pool is spaced at almost exactly 6 units, so a 3-unit dash and a
 * 5-unit gap BOTH round up to one segment, and what actually got drawn was 6 on
 * / 6 off — a 50% duty cycle, which reads as a wide dashed kerb rather than a
 * centre line, on all 118 tracks.
 *
 * It was invisible from the screenshot (a 6-unit dash and a 3-unit dash both
 * look like "a dash" from the driver's seat) and invisible to any test that
 * only asked whether the line was broken up. Cutting the pattern out of arc
 * length rather than out of the point list is what makes the constants above
 * mean what they say.
 */
export function dashSpans(track) {
  const pts = track.points;
  const period = DASH_LEN + DASH_GAP;
  const spans = [];
  let s0 = 0;              // arc length at the start of this segment
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    if (segLen <= 0) continue;
    const s1 = s0 + segLen;

    // Every painted stretch of the infinite pattern that overlaps this segment.
    // Usually none or one; a segment longer than the period can hold several,
    // so this loops rather than assuming.
    for (let k = Math.floor(s0 / period); k * period < s1; k++) {
      const on0 = Math.max(s0, k * period);
      const on1 = Math.min(s1, k * period + DASH_LEN);
      // A dash that ends a hair past a centreline point leaves a sliver on the
      // far side — a quad a few centimetres long and twice that wide, which is
      // four vertices of pure waste and, being wider than it is long, is a
      // little cross-hatch of paint rather than a piece of a line. The
      // neighbouring quad's 1.05 padding already covers the ground it drops.
      if (on1 - on0 < MIN_SPAN) continue;
      const mid = ((on0 + on1) / 2 - s0) / segLen;   // 0..1 along this segment
      spans.push({
        i,
        // Which dash of the repeating pattern this belongs to. A dash that
        // straddles a centreline point is two spans sharing one `d`, and two
        // dashes can share one `i`, so this is the only exact way to say where
        // one dash ends and the next begins.
        d: k,
        x: a.x + (b.x - a.x) * mid,
        z: a.z + (b.z - a.z) * mid,
        h: track.headings[i],
        w: DASH_HALF_WIDTH,
        // Padded slightly. Two quads cut either side of a centreline point meet
        // exactly at it but hold different headings, so on a corner their outer
        // edges open a visible wedge of grey; overlapping closes it, and the
        // overlap cannot be seen because both quads are the same flat colour.
        len: (on1 - on0) * 1.05,
      });
    }
    s0 = s1;
  }
  return spans;
}
