/**
 * placement.js — where a prop is allowed to stand.
 *
 * The seeded random the scenery is laid out with, and the clearance test that
 * keeps it off the racing line. Shared by scenery.jsx and vegas.jsx, and kept
 * out of both because two copies of a placement rule means props that drift
 * onto the track in one theme and not the other.
 */
import { TRACK_WIDTH, WALL_GAP } from '../utils/tracks';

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
