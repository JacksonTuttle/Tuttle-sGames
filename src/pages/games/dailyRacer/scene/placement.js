/**
 * placement.js — where a prop is allowed to stand.
 *
 * The seeded random the scenery is laid out with, and the clearance test that
 * keeps it off the racing line. Shared by scenery.jsx and vegas.jsx, and kept
 * out of both because two copies of a placement rule means props that drift
 * onto the track in one theme and not the other.
 */
import { TRACK_WIDTH, WALL_GAP } from '../utils/tracks';
import { STAND_LENGTH } from './constants';

// ── SCENERY — mountains, grandstands and trees instead of flat grass ─────────
export function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Deterministic per-track seed so every track gets its own scenery layout
// instead of all sharing the exact same arrangement.
export function trackSeed(name, salt) {
  let h = salt >>> 0;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 2654435761);
  return (h ^ (h >>> 16)) >>> 0;
}

// How far (x, z) is from the nearest wall ANYWHERE along the track — not
// just at the point it was offset from. Now that tracks loop back to the
// start, a spot that's clear of its own local segment can still be close to
// (or inside) a completely different part of the lap, which is why trees and
// grandstands could end up sitting on the road. Positive = clear everywhere.
export function trackClearance(track, x, z) {
  let best = Infinity;
  const pts = track.points, widths = track.widths, gaps = track.wallGaps;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - x, pts[i].z - z);
    const footprint = (widths?.[i] ?? TRACK_WIDTH) / 2 + (gaps?.[i] ?? WALL_GAP);
    const c = d - footprint;
    if (c < best) best = c;
  }
  return best;
}

// ── GRANDSTANDS ─────────────────────────────────────────────────────────────
//
// Where the stands go, as plain indices and sides. It is here rather than in
// scenery.jsx for the same reason the centre-line dashes are in a utils file:
// a prop that lands on the road, or two props standing inside each other, look
// identical to jsdom and identical to lint, and the only other witness is a
// screenshot of a 3D scene taken from a car that may not even drive past it.
//
// FOURTEEN TARGETS, WAS SEVEN. Every theme already switched grandstands on, so
// the emptiness was never a theme flag — it was that seven stands spread round
// a whole lap leave most of the road with nothing beside it, and a road with
// nothing beside it is the "boring background" that was reported.
const STAND_TARGETS = [
  0.02, 0.09, 0.16, 0.23, 0.30, 0.37, 0.44,
  0.51, 0.58, 0.65, 0.72, 0.79, 0.86, 0.93,
];

/** How far the tightest corner of a stand at (idx, dir) is from any wall. */
export function standClearance(track, idx, dir, width) {
  const p = track.points[idx];
  const h = track.headings[idx];
  const cosH = Math.cos(h), sinH = Math.sin(h);
  const toWorld = (lx, lz) => ({
    x: p.x + lx * cosH - lz * sinH,
    z: p.z + lx * sinH + lz * cosH,
  });
  const nearOff = dir * (width / 2 + 5);
  const farOff = dir * (width / 2 + 5 + 5 * 1.7);
  let worst = Infinity;
  for (const off of [nearOff, farOff]) {
    for (const lz of [-STAND_LENGTH / 2, 0, STAND_LENGTH / 2]) {
      const w = toWorld(off, lz);
      worst = Math.min(worst, trackClearance(track, w.x, w.z));
    }
  }
  return worst;
}

/**
 * The stands for one track: `{ idx, dir, seed }`, in target order.
 *
 * ── WHY THE SEPARATION CHECK EXISTS ─────────────────────────────────────────
 *
 * Each target searches a window of ±28 centreline points — about 168 units —
 * for the first spot whose whole footprint clears the track, and takes it. With
 * seven targets that window was smaller than the gap between targets, so two
 * stands could not reach each other however far they drifted.
 *
 * Doubling the targets did not double the collisions with the ROAD (clearance
 * still decides that), but it did make the targets ~117 units apart against a
 * search window of 168 — so two neighbours whose own neighbourhoods are blocked
 * can now drift toward each other and land within a stand's length, which
 * renders as two grandstands standing inside one another. Nothing else in the
 * repo would have caught that: the geometry is valid, the clearance is fine,
 * and it is only wrong when you look at it.
 */
export function standPlacements(track) {
  const n = track.points.length;
  const rand = seededRand(trackSeed(track.name, 0x1234abcd));
  const out = [];
  STAND_TARGETS.forEach((f, i) => {
    const center = Math.min(n - 1, Math.round(f * n));
    let best = null;
    for (let d = 0; d <= 28 && !best; d += 4) {
      for (const off of d === 0 ? [0] : [-d, d]) {
        const idx = Math.min(n - 1, Math.max(0, center + off));
        // Alternate which side each stand prefers so they don't all pile up on
        // the same side of the track when both sides are clear.
        for (const dir of i % 2 === 0 ? [1, -1] : [-1, 1]) {
          if (standClearance(track, idx, dir, track.widths?.[idx] ?? TRACK_WIDTH) <= 3) continue;
          if (tooCloseToAStand(track, out, idx, dir)) continue;
          best = { idx, dir };
          break;
        }
        if (best) break;
      }
    }
    if (!best) return;   // no clear spot found near this target — just skip it
    out.push({ idx: best.idx, dir: best.dir, seed: Math.floor(rand() * 1e6) + i * 777 });
  });
  return out;
}

/** Would a stand here stand inside one already placed on the same side? */
function tooCloseToAStand(track, placed, idx, dir) {
  const p = track.points[idx];
  for (const s of placed) {
    if (s.dir !== dir) continue;    // opposite sides of the road never collide
    const q = track.points[s.idx];
    // A little over a stand's length, so they read as two buildings with a gap
    // rather than one long wall with a seam in it.
    if (Math.hypot(q.x - p.x, q.z - p.z) < STAND_LENGTH * 1.2) return true;
  }
  return false;
}
