/**
 * useWinConfetti.js — Fires a confetti burst once when the local player wins
 * a finished game. Guarded by a ref so it celebrates exactly once per game-over,
 * even though `shouldCelebrate` stays true across re-renders.
 */
import { useEffect, useRef } from 'react';
import confetti from 'canvas-confetti';

export function useWinConfetti(shouldCelebrate) {
  const firedRef = useRef(false);

  useEffect(() => {
    if (shouldCelebrate && !firedRef.current) {
      firedRef.current = true;
      try {
        confetti({ particleCount: 140, spread: 80, origin: { y: 0.6 } });
      } catch {
        // confetti is decoration — a canvas that will not initialise must not
        // take the win screen down with it
      }
    } else if (!shouldCelebrate) {
      firedRef.current = false;
    }
  }, [shouldCelebrate]);
}
