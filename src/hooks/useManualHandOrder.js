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

import { useEffect, useRef, useState } from 'react';

function identityOrder(length) {
  return Array.from({ length }, (_, i) => i);
}

export function useManualHandOrder(handLength) {
  const [order, setOrder] = useState(() => identityOrder(handLength));
  const [separators, setSeparators] = useState(() => new Set());
  const lastLengthRef = useRef(handLength);

  useEffect(() => {
    if (handLength !== lastLengthRef.current) {
      lastLengthRef.current = handLength;
      setOrder(identityOrder(handLength));
      setSeparators(new Set());
    }
  }, [handLength]);

  const moveCard = (fromPos, toPos) => {
    if (fromPos === toPos) return;
    setOrder(prev => {
      if (fromPos < 0 || toPos < 0 || fromPos >= prev.length || toPos >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromPos, 1);
      next.splice(toPos, 0, moved);
      return next;
    });
  };

  const toggleSeparator = (gapPos) => {
    setSeparators(prev => {
      const next = new Set(prev);
      if (next.has(gapPos)) next.delete(gapPos);
      else next.add(gapPos);
      return next;
    });
  };

  return { order, separators, moveCard, toggleSeparator };
}
