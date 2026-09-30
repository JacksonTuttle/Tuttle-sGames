/**
 * useReady — a beat before a timed trial starts its clock.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "This one feels broken", with a screenshot of Close the ring mid-close on
 * the Great Voyage. Nothing was broken; it was unplayable, which is worse
 * because it looks like the game working.
 *
 * That trial's entire life on that road is 1,240 milliseconds, it started the
 * instant it appeared, and it gives ONE moment — miss it and a life is gone.
 * So the sequence was: the trial arrives, the player reads "Tap as the ring
 * closes on the mark", looks up, and it is already over. The instruction and
 * the clock were racing each other and the clock always won.
 *
 * It was not only the ring. Three tumblers drops its first pin in 725ms on the
 * same road, and Against the current and Fish not crabs both start moving on
 * mount. Every one of them asked the player to already know what they were
 * about to be asked.
 *
 * ── WHY A SHARED BEAT RATHER THAN SLOWER TRIALS ─────────────────────────────
 *
 * Slowing each one down would have bought reading time by making every trial
 * easier, including for the player who already knows it — and the difficulty
 * is supposed to follow the road, not the tutorial. A beat costs the same
 * second to everybody once, leaves the trial's own timing exactly as tuned,
 * and is visible, so it reads as the game getting ready rather than as lag.
 *
 * ONE SECOND, because that is about how long the blurb above takes to read and
 * it is short enough that a player on their fifth capture is not made to wait.
 */
import { useState, useEffect } from 'react';

export const READY_MS = 1000;

/** False until the beat has passed. Every timed trial gates its clock on it. */
export function useReady(ms = READY_MS) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return ready;
}
