/**
 * useVibrateOnMyTurn.js — Short haptic pulse when it becomes the human player's turn.
 *
 * All four card-game screens give a brief `navigator.vibrate(60)` pulse to draw
 * the player's attention back to the game when their turn starts.
 *
 * @param {boolean} shouldVibrate - True when it just became the human player's turn.
 * @param {any[]} [deps=[]] - Extra values to key the effect on (e.g. round number),
 *   in case `shouldVibrate` alone wouldn't change between consecutive turns.
 */

import { useEffect } from 'react';

export function useVibrateOnMyTurn(shouldVibrate, deps = []) {
  useEffect(() => {
    if (shouldVibrate) navigator.vibrate?.(60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldVibrate, ...deps]);
}
