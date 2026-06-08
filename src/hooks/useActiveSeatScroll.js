/**
 * useActiveSeatScroll.js — Centers the active opponent's seat in view.
 *
 * All four card-game screens scroll the currently-acting opponent's seat into
 * the center of the AI zone so the player can always see whose turn it is
 * without manually scrolling. Attach `ref` to that seat's element.
 *
 * @param {React.RefObject<HTMLElement>} ref - Ref on the active opponent seat element.
 * @param {boolean} shouldScroll - True when the active seat should be scrolled into view.
 * @param {any[]} [deps=[]] - Extra values that should re-trigger the scroll
 *   (e.g. the acting player's id — `shouldScroll` alone can stay `true` across
 *   consecutive opponent turns).
 */

import { useEffect } from 'react';

export function useActiveSeatScroll(ref, shouldScroll, deps = []) {
  useEffect(() => {
    if (shouldScroll) {
      ref.current?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldScroll, ...deps]);
}
