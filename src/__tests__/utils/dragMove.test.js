/**
 * dragMove.test.js — where a dragged building actually lands.
 *
 * The gesture itself (pointer capture, which element hears the move, what a
 * browser does when a finger leaves the grid) is not testable here and lives in
 * BaseGrid. Everything below is the arithmetic that decides the drop, which is
 * the half that can be wrong quietly: a drag that works and puts the building
 * one square off looks exactly like a drag that works.
 */
import { describe, it, expect } from 'vitest';
import {
  DRAG_START_PX, DRAG_LIFT, startedDragging, pointerCell, dragOrigin,
} from '../../utils/warfare/dragMove';

const GRID = 14;
/** A 364px board — a 390px phone once the screen padding is off it. */
const rect = { left: 10, top: 50, width: 364, height: 364 };
const CELL = 364 / GRID; // 26px

describe('telling a drag from a tap', () => {
  it('ignores the wobble of a deliberate tap', () => {
    // A thumb rolls a pixel or two on every press. If that started a drag,
    // tapping a building to upgrade it would move it instead — and the move
    // would be to the square it is already on, so nothing would look wrong.
    expect(startedDragging(0, 0)).toBe(false);
    expect(startedDragging(3, 2)).toBe(false);
  });

  it('starts on a real drag, in any direction', () => {
    expect(startedDragging(DRAG_START_PX, 0)).toBe(true);
    expect(startedDragging(0, -DRAG_START_PX)).toBe(true);
    expect(startedDragging(-20, 14)).toBe(true);
  });

  it('measures distance, not the larger axis', () => {
    // A diagonal drag of 5,5 is 7.07 away and is a drag. Comparing the axes
    // separately would call it a tap, which makes diagonal drags — the ones
    // that move a building furthest — the ones that do not start.
    expect(startedDragging(5, 5)).toBe(true);
  });
});

describe('pointerCell', () => {
  it('turns a client point into fractional cells', () => {
    expect(pointerCell(10, 50, rect, GRID)).toEqual({ x: 0, y: 0 });
    const mid = pointerCell(10 + 182, 50 + 182, rect, GRID);
    expect(mid.x).toBeCloseTo(7);
    expect(mid.y).toBeCloseTo(7);
  });

  it('survives a board with no size instead of returning NaN', () => {
    // A grid measured before layout has a zero-width rect. NaN coordinates
    // would flow into dragOrigin, out through Math.round, and be written to
    // Firestore as a building at NaN — which layoutOf drops on the next read,
    // so the building would simply vanish.
    expect(pointerCell(100, 100, { left: 0, top: 0, width: 0, height: 0 }, GRID))
      .toEqual({ x: 0, y: 0 });
    expect(pointerCell(100, 100, null, GRID)).toEqual({ x: 0, y: 0 });
  });
});

describe('where it lands', () => {
  /** Press the middle of a 1x1 sitting at (5,5), then drag to a client point. */
  const from55 = (clientX, clientY, size = 1) => {
    const press = pointerCell(10 + 5.5 * CELL, 50 + 5.5 * CELL, rect, GRID);
    const at = pointerCell(clientX, clientY, rect, GRID);
    return dragOrigin({
      px: at.x, py: at.y,
      grabDx: press.x - 5, grabDy: press.y - 5,
      size, grid: GRID,
    });
  };

  it('RIDES ABOVE THE FINGER, because the finger covers the building', () => {
    // The whole reason DRAG_LIFT exists: a cell is ~26px here and a fingertip
    // is about 45px, so a 1x1 under the thumb is invisible along with the
    // square it is about to land on. Dropping straight back where it started
    // must therefore land HIGHER than where the finger is.
    const same = from55(10 + 5.5 * CELL, 50 + 5.5 * CELL);
    // Sideways it has not moved at all — the lift is vertical only, and a drag
    // that shifted a building a column just for being picked up would make
    // straightening a wall impossible.
    expect(same.x).toBe(5);
    // Stated as "above", not as an arithmetic re-derivation of DRAG_LIFT. The
    // rounding happens once at the end, so `5 - Math.round(DRAG_LIFT)` is a
    // different sum from `Math.round(5 - DRAG_LIFT)` and only looks like the
    // same one — it is off by a cell at exactly the half-cell values, which is
    // how this test first failed against correct code.
    expect(same.y, 'the building is level with the finger or below it — it is '
      + 'under the thumb and so is the square it would land on').toBeLessThan(5);
  });

  it('keeps the grip you took, so a big building does not leap', () => {
    // Grab a 3x3 by its bottom-right corner and it stays hanging off the finger
    // by that much. Without the grab offset the origin snaps under the thumb
    // and a 3x3 jumps two cells the instant you move it.
    const press = pointerCell(10 + 7.9 * CELL, 50 + 7.9 * CELL, rect, GRID);
    const held = dragOrigin({
      px: press.x, py: press.y,
      grabDx: press.x - 5, grabDy: press.y - 5,   // grabbed at (2.9, 2.9) inside it
      size: 3, grid: GRID,
    });
    expect(held.x, 'the building leapt sideways when it was picked up').toBe(5);
    expect(held.y).toBeLessThan(5);
  });

  it('slides along the edges instead of refusing them', () => {
    // Dragged hard into the top-left. A footprint hanging off the board is not
    // a position anybody meant, and letting the ghost go there turns the edge
    // into a wall of red where the player is trying to tuck a wall in.
    const corner = from55(rect.left - 200, rect.top - 200);
    expect(corner).toEqual({ x: 0, y: 0 });
  });

  it('keeps a big footprint fully on the board at the far edges', () => {
    // The clamp is on the ORIGIN and has to account for the size, or a 3x3
    // dragged into the bottom-right lands at 13 and hangs two cells off — which
    // layoutOf discards on read, so the building disappears on refresh.
    const far = dragOrigin({
      px: 99, py: 99, grabDx: 0, grabDy: 0, size: 3, grid: GRID,
    });
    expect(far).toEqual({ x: GRID - 3, y: GRID - 3 });
  });

  /**
   * ── THE PROPERTY THE LIFT EXISTS FOR ───────────────────────────────────────
   *
   * Pins the CLEARANCE rather than the constant, because the constant is a
   * tuning knob and the clearance is the requirement. DRAG_LIFT was 1.25 on the
   * reasoning that a cell is 26px and a fingertip is 45px, so a cell and a
   * quarter clears it. Screenshotted with a fingertip drawn on the board, more
   * than half the building was behind the finger.
   *
   * What the reasoning missed is in this sweep: the grab point (hold a building
   * by its top edge and grabDy is 0, so only the lift is holding it clear) and
   * the rounding to whole cells, which can give back half of what the lift won.
   */
  it('NEVER LEAVES THE BUILDING UNDER THE FINGERTIP', () => {
    // A fingertip is about 45px across; at a 26px cell that is 0.87 cells of
    // radius. The ghost's bottom edge has to stay above the top of that circle.
    const FINGERTIP = 22.5 / CELL;
    let worst = 0;
    let worstAt = null;
    for (let py = 4; py <= 12; py += 0.05) {
      for (const grabDy of [0, 0.25, 0.5, 0.75, 0.99]) {
        const o = dragOrigin({ px: 5, py, grabDx: 0.5, grabDy, size: 1, grid: GRID });
        const overlap = (o.y + 1) - (py - FINGERTIP);
        if (overlap > worst) { worst = overlap; worstAt = { py: +py.toFixed(2), grabDy }; }
      }
    }
    expect(worst, 'a dragged building is hidden under the finger dragging it by '
      + `${(worst * CELL).toFixed(0)}px of its ${CELL.toFixed(0)}px — worst at `
      + `${JSON.stringify(worstAt)}. The player cannot see what they are placing `
      + 'or the square it would land on. Raise DRAG_LIFT and screenshot it.')
      .toBeLessThanOrEqual(0);
  });

  it('lands on whole cells', () => {
    const o = from55(10 + 3.3 * CELL, 50 + 9.7 * CELL);
    expect(Number.isInteger(o.x)).toBe(true);
    expect(Number.isInteger(o.y)).toBe(true);
  });

  it('moves cell for cell with the finger', () => {
    // The lift is a constant offset, so what matters is that the building
    // tracks the finger EXACTLY: three cells right and two down on the finger
    // is three right and two down on the ghost. Measured as a delta between two
    // positions, which cancels the lift out entirely and is the only form of
    // this assertion that does not quietly re-implement dragOrigin.
    const a = from55(10 + 5.5 * CELL, 50 + 5.5 * CELL);
    const b = from55(10 + 8.5 * CELL, 50 + 7.5 * CELL);
    expect(b.x - a.x).toBe(3);
    expect(b.y - a.y).toBe(2);
  });
});
