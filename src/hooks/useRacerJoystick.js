import { useCallback, useEffect, useRef } from 'react';

/**
 * useRacerJoystick — the driving controls for every racing screen, in one
 * place: Daily Racer, its walkthrough, Grand Prix, and Grand Prix vs AI.
 *
 * ── WHY THIS WAS PULLED OUT OF DailyRacerGame ───────────────────────────────
 *
 * Because the walkthrough shipped with DIFFERENT CONTROLS, and the owner's
 * first reaction to it was that the tutorial "is nothing like the actual
 * game". It was: the real thing is a chase camera behind the car and a
 * drag-anywhere joystick, and the practice lap was a top-down SVG map with
 * three tap buttons. Every other walkthrough in this app practises on the real
 * thing — the real dealer, the real dictionary, the real physics — and this
 * one had quietly substituted a different game that happened to share a
 * simulation.
 *
 * The fix is not "make the tutorial's buttons more joystick-like". It is that
 * there should only be one set of controls, so a tutorial cannot drift from
 * the game by construction. Hence a hook rather than a copied effect.
 *
 * ── AND THERE WERE THREE COPIES OF IT ───────────────────────────────────────
 *
 * Extracting it for Daily Racer turned up the same effect written out again in
 * GrandPrixRace and a third time in GrandPrixAIGame — same JOY_R, same
 * clamping, same jump-start guard, drifting independently. It lives in hooks/
 * rather than under one game's folder now, because it belongs to all of them.
 *
 * ── WHAT THE CONTROL ACTUALLY IS ────────────────────────────────────────────
 *
 * Press anywhere in `wrapRef` and a joystick appears under the finger. Drag up
 * for throttle, down for brake and then reverse, sideways to steer. Both axes
 * are analogue — the distance from where the finger landed IS the amount, out
 * to JOY_R pixels.
 *
 * Arrow keys and WASD do the same thing on a desktop.
 *
 * ── JUMP STARTS ARE IMPOSSIBLE, AND THAT IS LOAD-BEARING ────────────────────
 *
 * A press made before the lights go out never counts, and holding a key
 * through the lights does not either: `joyValid` only arms on a pointerdown
 * that happens when the phase is already 'racing', and `earlyKeys` remembers
 * keys that were down too soon and ignores them until released. Without both,
 * the fastest strategy would be to hold the throttle during the countdown.
 */
export const JOY_R = 58;

/**
 * Returns `isHeld()` — whether a finger is currently down on the stick.
 *
 * The countdown needs it: when the lights go out it wipes the inputs, and if
 * somebody was ALREADY holding, that is a jump start and they get told so. The
 * game used to read the hook's internal ref directly; handing back a reader
 * keeps the refs private without losing the one fact outside code needs.
 *
 * A bare useCallback rather than an object, because a fresh `{ isHeld }` every
 * render would land in the caller's useCallback dependency list and churn it.
 */
export function useRacerJoystick({ active, wrapRef, rsRef, joyBaseRef, joyKnobRef }) {
  const joyOriginRef = useRef(null);
  const joyValidRef = useRef(false);

  useEffect(() => {
    if (!active) return undefined;
    const el = wrapRef.current;
    if (!el) return undefined;

    const apply = (dx, dy) => {
      const len = Math.hypot(dx, dy);
      const k = len > JOY_R ? JOY_R / len : 1;
      const cx = dx * k, cy = dy * k;
      if (joyKnobRef.current) joyKnobRef.current.style.transform = `translate(${cx}px, ${cy}px)`;
      if (rsRef.current && joyValidRef.current) {
        rsRef.current.steer = Math.max(-1, Math.min(1, cx / JOY_R));
        rsRef.current.throttle = Math.max(-1, Math.min(1, -cy / JOY_R));
      }
    };
    const down = (e) => {
      const x = e.clientX, y = e.clientY;
      joyOriginRef.current = { x, y };
      // Presses made before lights-out never count — release and press again
      joyValidRef.current = rsRef.current?.phase === 'racing' || rsRef.current?.phase === 'finished';
      if (joyBaseRef.current) {
        joyBaseRef.current.style.display = 'flex';
        joyBaseRef.current.style.left = `${x}px`;
        joyBaseRef.current.style.top = `${y}px`;
      }
      apply(0, 0);
    };
    const move = (e) => {
      const o = joyOriginRef.current;
      if (!o) return;
      apply(e.clientX - o.x, e.clientY - o.y);
    };
    const up = () => {
      joyOriginRef.current = null;
      joyValidRef.current = false;
      if (joyBaseRef.current) joyBaseRef.current.style.display = 'none';
      if (rsRef.current) { rsRef.current.steer = 0; rsRef.current.throttle = 0; }
    };

    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);

    // Desktop keys as a bonus
    const keys = { l: false, r: false, u: false, d: false };
    const earlyKeys = new Set();
    const key = (e, on) => {
      if (on && rsRef.current?.phase !== 'racing') { earlyKeys.add(e.code); return; }
      if (on && earlyKeys.has(e.code)) return;     // held through the lights
      if (!on) earlyKeys.delete(e.code);
      if (e.code === 'ArrowUp' || e.code === 'KeyW') keys.u = on;
      if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.d = on;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.l = on;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.r = on;
      if (rsRef.current) {
        rsRef.current.throttle = (keys.u ? 1 : 0) - (keys.d ? 1 : 0);
        rsRef.current.steer = (keys.r ? 1 : 0) - (keys.l ? 1 : 0);
      }
    };
    const kd = (e) => key(e, true);
    const ku = (e) => key(e, false);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);

    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    };
  }, [active, wrapRef, rsRef, joyBaseRef, joyKnobRef]);

  return useCallback(() => joyOriginRef.current != null, []);
}
