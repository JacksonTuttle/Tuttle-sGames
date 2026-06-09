/**
 * useAITurnTimer.js — Fires a callback after a short delay when it's an AI's turn.
 *
 * Mirrors the `setTimeout(executeAITurn, 900)` pattern used by all four card-game
 * screens (vs-AI and multiplayer, both games) so the AI appears to "think" briefly
 * before acting. The timer is cleared on cleanup/re-trigger.
 *
 * @param {boolean} shouldFire - True when it's currently an AI's turn to act.
 * @param {() => void} onFire - Called once after `delayMs` while `shouldFire` stays true.
 * @param {any[]} [deps=[]] - Extra values that should re-arm the timer (e.g. the
 *   acting player's id and the round number — `shouldFire` alone can stay `true`
 *   across consecutive AI turns, so callers must list whatever changes between them).
 * @param {number} [delayMs=1500]
 */

import { useEffect, useRef } from 'react';

export function useAITurnTimer(shouldFire, onFire, deps = [], delayMs = 900) {
  const timerRef = useRef(null);

  useEffect(() => {
    if (shouldFire) timerRef.current = setTimeout(onFire, delayMs);
    return () => clearTimeout(timerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldFire, onFire, delayMs, ...deps]);
}
