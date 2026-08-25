/**
 * dragMove.js — the geometry of dragging a building around the base.
 *
 * ── WHY THIS IS A SEPARATE FILE ─────────────────────────────────────────────
 *
 * Everything here is arithmetic on a pointer position, and arithmetic is the
 * half of a drag that can be tested. The other half — pointer capture, which
 * element the listener sits on, what a browser does when a finger leaves the
 * grid — cannot be, in jsdom or anywhere near it. Keeping them apart means the
 * part that decides WHERE A BUILDING LANDS is covered by ordinary unit tests,
 * and BaseGrid is left with wiring thin enough to read.
 *
 * ── THE PROBLEM THIS IS ACTUALLY SOLVING ────────────────────────────────────
 *
 * Moving a building was: tap it, tap Move, tap the destination. Three taps and
 * a Firestore write each time, and rearranging a base means doing it to
 * everything. The feedback was "I think I'm going to lose it if I have to click
 * move 80 times", which is the correct reaction.
 *
 * ── AND WHY THE BUILDING DOES NOT SIT UNDER YOUR FINGER ─────────────────────
 *
 * The board is 14 cells across in a box that caps at 460px and is usually the
 * width of a phone. That puts a cell at about 26px. A fingertip covers about
 * 45px. So a 1x1 building being dragged is COMPLETELY HIDDEN by the thumb
 * dragging it, and so is the square it is about to land on — which is the one
 * thing the player is trying to look at.
 *
 * So the building rides ABOVE the finger by DRAG_LIFT cells. This is what every
 * mobile base-builder does, and the reason is the same in all of them: on a
 * touch screen the interesting point is not where you are touching, it is where
 * you can see. Do not "fix" this by dropping the lift to zero — it has been
 * looked at on a 390px screen, and at zero the ghost is invisible under the
 * thumb for exactly the buildings there are most of.
 */

/**
 * How far the finger must travel before this is a drag rather than a tap.
 *
 * A tap must still SELECT a building — that is how upgrading and removing are
 * reached — so the two gestures start identically and are told apart by
 * distance. Six CSS pixels is under the slop of a deliberate tap (a thumb rolls
 * a couple of pixels on every press) and well under any movement meant as a
 * drag.
 */
export const DRAG_START_PX = 6;

/**
 * How far above the finger the dragged building rides, in cells.
 *
 * ── 2.5 IS MEASURED, NOT GUESSED, AND IT IS NOT GENEROUS ────────────────────
 *
 * It started at 1.25, which reasoning said was plenty: a cell is ~26px, a
 * fingertip is ~45px across, so about a cell and a quarter should clear it.
 * Screenshotted at 390px with a fingertip drawn on the board, the building was
 * MORE THAN HALF BEHIND THE FINGER — only a corner of the outline showed.
 *
 * Two things the arithmetic had not accounted for. The grab point: hold a
 * building near its top edge and grabDy is ~0, so nothing but the lift is
 * holding it clear. And the rounding to whole cells, which can put the ghost
 * half a cell lower than the lift asked for.
 *
 * Swept over every finger position and grab point at a 26px cell, the worst
 * case buries this much of a 1x1:
 *
 *     lift 1.75  →  16px of 26   (most of it)
 *     lift 2.00  →   9px of 26
 *     lift 2.50  →   0px         — never touched
 *
 * So 2.5, and dragMove.test.js pins that clearance rather than the number, so
 * the property survives somebody tuning the constant. Do not lower it without
 * drawing a fingertip on a screenshot again; the reasoning that produced 1.25
 * was perfectly sound and perfectly wrong.
 */
export const DRAG_LIFT = 2.5;

/** True once the finger has moved far enough to mean a drag. */
export function startedDragging(dx, dy) {
  return Math.hypot(dx, dy) >= DRAG_START_PX;
}

/**
 * Pointer position in GRID CELLS (fractional), from a client point and the
 * grid's own bounding box.
 *
 * Read off the live rect by the caller rather than a remembered size, for the
 * same reason BaseGrid's tap handler does: a rotation or a keyboard opening
 * resizes the board mid-gesture, and a stale width puts every drop in the wrong
 * column with nothing on screen looking wrong.
 */
export function pointerCell(clientX, clientY, rect, grid) {
  if (!rect || !rect.width || !rect.height) return { x: 0, y: 0 };
  return {
    x: ((clientX - rect.left) / rect.width) * grid,
    y: ((clientY - rect.top) / rect.height) * grid,
  };
}

/**
 * Where a dragged building's top-left corner goes.
 *
 * `grabDx`/`grabDy` are where inside the building the finger first landed, in
 * cells, and they are kept for the whole gesture: grab a 3x3 by its bottom-right
 * corner and it keeps hanging off your finger by that much, instead of jumping
 * so its origin is under your thumb. Without it, picking up anything larger than
 * 1x1 makes it leap a cell or two the instant you move, which reads as the grid
 * snatching the building away from you.
 *
 * CLAMPED so the whole footprint stays on the board. Dragging off the left edge
 * should slide along it, not refuse — a building half off the grid is not a
 * position anybody meant, and letting the ghost go there turns the edge of the
 * board into a wall of red.
 */
export function dragOrigin({ px, py, grabDx = 0, grabDy = 0, size = 1, grid, lift = DRAG_LIFT }) {
  const max = grid - size;
  const clamp = (v) => Math.max(0, Math.min(max, v));
  return {
    x: clamp(Math.round(px - grabDx)),
    y: clamp(Math.round(py - grabDy - lift)),
  };
}
