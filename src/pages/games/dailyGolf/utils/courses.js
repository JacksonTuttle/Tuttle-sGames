/**
 * Course definitions for Daily Golf — FULL REDESIGN (par 3-5 only).
 * Logical coordinate space: 320 × 580 (width × height), origin top-left.
 *
 * Segment format: { x: centerX, y: centerY, w: width, h: height, elev? }
 *                  elev raises the platform visually (game units, ~8-30)
 * Bunker  format: { cx, cy, r }
 * Water   format: { x: left, y: top, w, h }
 * Green   format: { cx, cy, r }  — circle (smooth rolling, distinct visual)
 * Trees   format: [{ cx, cy, r }] — circular penalty / OB zones (landing only)
 * Wind    format: { dx, dy, label }
 *
 * SPECIAL PADS (act on the rolling ball only — flying shots pass over):
 * Teleporters: [{ from: {x, y, r}, to: {x, y} }] — one-way warp, keeps velocity
 * Boosts:      [{ x, y, r, dx, dy }] — conveyor push per frame while on pad
 * Bouncers:    [{ x, y, r, power }] — launches a moving ball into the air
 *
 * ── PHYSICS THE DESIGNS ARE BUILT ON ─────────────────────────────────────────
 * Max driver carry ≈ 305 units (P6.5, 30° loft, g=0.12). Iron ≈ 208. The putter
 * has no loft, so it can NEVER cross water — every island hop needs a lofted club.
 * A shot landing off every segment = OB: +1 stroke, replay from previous spot.
 * Walls contain a rolling ball, so an island's size IS the landing window.
 *
 * ── PAR CALIBRATION ──────────────────────────────────────────────────────────
 * Par N: an expert reaches putting range (<80 from cup) on shot N-2, then holes
 * out in two putts. Island chains: par = mandatory hops + 2. Hop gaps are
 * 100-200 units; two-hop skips are ≥ 300 (blocked) or land on tiny wind-blown
 * islands (heroic gamble — that's how under-par rounds are earned).
 *
 * MARATHON PAR 5s: holes with 4+ mandatory hops are capped at par 5 by design.
 * Finishing them at par takes flawless play — that's the point.
 */
import { parGraded } from './courses/parGraded.js';
import { marathons } from './courses/marathons.js';
import { generated } from './courses/generated.js';
import { gimmicks } from './courses/gimmicks.js';
import { expansionTwo } from './courses/expansionTwo.js';
import { expansionPool } from './courses/expansionPool.js';

/**
 * THE CATALOGUE, IN ONE PIECE AND IN ORDER.
 *
 * Split across courses/ because six thousand lines in one array is a file
 * nobody reads, only greps — and the sections were already marked out inside
 * it with banners, so the split follows lines somebody had drawn by hand.
 *
 * WHAT MUST NOT CHANGE IS THE ORDER. The daily course is a seeded shuffle over
 * this list, so a hole's POSITION decides which day it appears on.
 * Concatenating in the order the sections were written keeps every past daily
 * exactly as it was played — and courses.test.js pins a fingerprint of the
 * whole catalogue so that stays true. The first attempt at this split dropped
 * a fifty-hole section and the fingerprint is what caught it.
 */
export const HOLES = [
  ...parGraded,
  ...marathons,
  ...generated,
  ...gimmicks,
  ...expansionTwo,
  ...expansionPool,
];
