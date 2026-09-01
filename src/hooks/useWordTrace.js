/**
 * useWordTrace — dragging a path across the Word Hunt grid.
 *
 * ── WHY THIS IS A HOOK AND NOT COPIED INTO THE SECOND SCREEN ────────────────
 *
 * The friends-room mode needs exactly the same tracing as the solo game: the
 * rect maths, the inner hit radius that stops a diagonal drag clipping through
 * a tile it only grazed, backtracking by dragging onto the previous tile, and
 * the no-reuse/adjacency rules. That is the fiddliest code in the game and the
 * part a player notices instantly when it is a few pixels wrong.
 *
 * Copying it would have been quicker and it is precisely the move this repo has
 * already regretted once: the racing screens each had their own joystick until
 * they were pulled into useRacerJoystick, and the reason was that five copies
 * of one control had five slightly different feels. One copy, five callers.
 * Same shape here.
 *
 * ── WHAT IT DELIBERATELY DOES NOT KNOW ──────────────────────────────────────
 *
 * Nothing about scoring, dictionaries, duplicates, coins or rooms. It reports a
 * completed path and the caller decides what that means — the solo game pays
 * coins for it and a friends room does not, and neither of those belongs in a
 * pointer handler.
 */
import { useCallback, useRef, useState } from 'react';
import { GRID, isAdjacent, isValidPath } from '../pages/games/wordHunt/utils/gameLogic';

/**
 * @param {object} opts
 *   gridRef   the element the tiles are laid out in
 *   active    false while the round has not started or has finished
 *   onWord    called with the completed path, once, on release
 *   onTouch   optional: called each time a tile is added (the tick sound)
 * @returns { path, handlers } — spread `handlers` onto the grid element.
 */
export function useWordTrace({ gridRef, active, onWord, onTouch }) {
  const [path, setPath] = useState([]);
  const pathRef = useRef([]);
  const draggingRef = useRef(false);

  const setBoth = useCallback((next) => { pathRef.current = next; setPath(next); }, []);

  const cellAt = useCallback((clientX, clientY) => {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const cw = rect.width / GRID, ch = rect.height / GRID;
    const col = Math.floor((clientX - rect.left) / cw);
    const row = Math.floor((clientY - rect.top) / ch);
    if (col < 0 || col >= GRID || row < 0 || row >= GRID) return null;
    // INNER HIT RADIUS. Without it a fast diagonal drag clips the corner of a
    // tile it never meant to touch, and the word comes out with a letter in it
    // the player did not trace — which reads as the game misreading them.
    const dx = (clientX - rect.left) / cw - (col + 0.5);
    const dy = (clientY - rect.top) / ch - (row + 0.5);
    if (Math.hypot(dx, dy) > 0.42) return null;
    return row * GRID + col;
  }, [gridRef]);

  const onPointerDown = useCallback((e) => {
    if (!active) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    draggingRef.current = true;
    const idx = cellAt(e.clientX, e.clientY);
    if (idx != null) { setBoth([idx]); onTouch?.(); }
  }, [active, cellAt, setBoth, onTouch]);

  const onPointerMove = useCallback((e) => {
    if (!draggingRef.current || !active) return;
    const idx = cellAt(e.clientX, e.clientY);
    if (idx == null) return;
    const p = pathRef.current;
    const last = p[p.length - 1];
    if (idx === last) return;
    if (p.length >= 2 && idx === p[p.length - 2]) { setBoth(p.slice(0, -1)); return; }
    if (!p.includes(idx) && (p.length === 0 || isAdjacent(last, idx))) {
      setBoth([...p, idx]);
      onTouch?.();
    }
  }, [active, cellAt, setBoth, onTouch]);

  const onPointerUp = useCallback(() => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    const p = pathRef.current;
    setBoth([]);
    // VALIDATE THE WHOLE TRACE before handing it on, rather than trusting that
    // three separate handlers kept it legal as it was built. The handlers do
    // enforce adjacency and no-reuse one tile at a time, so a path built
    // through the UI is legal by construction today — but that is an invariant
    // spread across three callbacks, and isValidPath is the one function that
    // states the rule whole. In the solo game it once had twenty assertions
    // against it and NO CALLERS: the tested version was not the one deciding
    // anything.
    if (p.length && isValidPath(p)) onWord?.(p);
  }, [setBoth, onWord]);

  return {
    path,
    reset: useCallback(() => { draggingRef.current = false; setBoth([]); }, [setBoth]),
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
  };
}
