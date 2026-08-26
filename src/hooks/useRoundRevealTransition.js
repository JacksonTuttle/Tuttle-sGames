/**
 * useRoundRevealTransition.js — Pauses on the revealed final hand, then advances
 * the game phase from 'roundReveal' to 'roundEnd'.
 *
 * All four card-game screens flip the last hand face-up, let the player see it
 * for a beat, and then show the round-end modal. In vs-AI mode this is a local
 * `setGs` update; in multiplayer it's a host-only Firestore write — so the
 * transition itself is passed in as `onTransition` rather than baked into the hook.
 *
 * `onTransition` is read from a ref at fire time, so the latest version always
 * runs (no stale closures) without re-arming the timer on every render.
 *
 * @param {boolean} shouldRun - True when the round-reveal pause should be running
 *   (e.g. `gs?.phase === 'roundReveal'`, plus `isHost` for multiplayer screens).
 * @param {() => void} onTransition - Called once after `delayMs` to advance the phase.
 * @param {number} [delayMs=1500]
 */

import { useEffect, useRef } from 'react';

export function useRoundRevealTransition(shouldRun, onTransition, delayMs = 1500) {
  const onTransitionRef = useRef(onTransition);
  // Updated from an effect, not from the render body. Assigning to a ref while
  // rendering is a write from a render React is allowed to throw away, and the
  // ref is already seeded with the first onTransition by useRef above — so the
  // timer below always has something to call even on the very first commit.
  useEffect(() => { onTransitionRef.current = onTransition; });

  useEffect(() => {
    if (!shouldRun) return;
    const t = setTimeout(() => onTransitionRef.current(), delayMs);
    return () => clearTimeout(t);
  }, [shouldRun, delayMs]);
}
