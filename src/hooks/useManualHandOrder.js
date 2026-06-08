/**
 * useManualHandOrder.js — Player-controlled card order/grouping for a hand.
 *
 * Purely presentational: tracks a custom display order (as original-hand
 * indices) and a set of "gap" positions where the player has placed a
 * divider, so they can arrange their own groupings instead of relying on
 * the auto-grouper. Cards have no stable identity across draws/discards
 * (duplicates exist in the deck), so both reset whenever the hand's length
 * changes — the simplest arrangement that can't drift out of sync with the
 * actual cards.
 */

import { useState } from 'react';

function identityOrder(length) {
  return Array.from({ length }, (_, i) => i);
}

export function useManualHandOrder(handLength) {
  const [state, setState] = useState(() => ({
    length: handLength,
    order: identityOrder(handLength),
    separators: new Set(),
  }));

  // Update synchronously during render when the hand's length changes — an
  // effect would commit one render too late, leaving `order` holding
  // now-out-of-range indices and crashing the card lookup.
  if (state.length !== handLength) {
    // Drawing a card appends exactly one card to the end of the hand array,
    // so we can preserve the player's existing arrangement and just append the
    // new card's index at the end — no reset needed.
    if (handLength === state.length + 1) {
      setState(prev => ({
        length: handLength,
        order: [...prev.order, handLength - 1],
        separators: prev.separators,
      }));
    } else {
      // Hand shrank (discard) or jumped by more than 1: full reset.
      setState({ length: handLength, order: identityOrder(handLength), separators: new Set() });
    }
  }

  const { order, separators } = state;

  const moveCard = (fromPos, toPos) => {
    if (fromPos === toPos) return;
    setState(prev => {
      const { order } = prev;
      if (fromPos < 0 || toPos < 0 || fromPos >= order.length || toPos >= order.length) return prev;
      const next = [...order];
      const [moved] = next.splice(fromPos, 1);
      next.splice(toPos, 0, moved);
      return { ...prev, order: next };
    });
  };

  const toggleSeparator = (gapPos) => {
    setState(prev => {
      const next = new Set(prev.separators);
      if (next.has(gapPos)) next.delete(gapPos);
      else next.add(gapPos);
      return { ...prev, separators: next };
    });
  };

  return { order, separators, moveCard, toggleSeparator };
}
