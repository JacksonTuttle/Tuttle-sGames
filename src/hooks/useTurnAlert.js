/**
 * useTurnAlert.js — Vibration + sound cue when it becomes the player's turn,
 * gated by the user's "Turn alert" preference (Settings page).
 *
 * Combines the existing `useVibrateOnMyTurn` primitive with a synthesized
 * chime (`playTurnChime`) so all four card-game screens get both cues from
 * a single call site, and a single place to honor the on/off preference.
 *
 * @param {boolean} shouldAlert - True when it just became the player's turn.
 * @param {any[]} [deps=[]] - Extra values to key the effect on (e.g. round number).
 */

import { useEffect } from 'react';
import { useVibrateOnMyTurn } from './useVibrateOnMyTurn';
import { getTurnAlertEnabled } from '../utils/preferences';
import { playTurnChime } from '../utils/sound';

export function useTurnAlert(shouldAlert, deps = []) {
  const enabled = getTurnAlertEnabled();

  useVibrateOnMyTurn(shouldAlert && enabled, deps);

  useEffect(() => {
    if (shouldAlert && enabled) playTurnChime();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldAlert, enabled, ...deps]);
}
