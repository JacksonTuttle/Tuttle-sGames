import { useState, useRef } from 'react';

function identityOrder(length) {
  return Array.from({ length }, (_, i) => i);
}

export function useManualHandOrder(handLength) {
  const [state, setState] = useState(() => ({
    length: handLength,
    order: identityOrder(handLength),
    separators: new Set(),
  }));

  // Track the handLength seen on the previous render so we can distinguish
  // "handLength genuinely grew" (draw) from "state.length just shrank because
  // removeCard was called but the game hasn't re-rendered with the shorter hand
  // yet" (which looks like handLength grew by +1 from state's perspective).
  const prevHandLengthRef = useRef(handLength);

  if (state.length !== handLength) {
    const prev = prevHandLengthRef.current;

    if (handLength > prev) {
      // handLength genuinely increased — draw.  Only append when +1; any
      // larger jump means the round changed, so reset.
      if (handLength === prev + 1 && handLength === state.length + 1) {
        setState(s => ({
          length: handLength,
          order: [...s.order, handLength - 1],
          separators: s.separators,
        }));
      } else {
        setState(s => ({
          length: handLength,
          order: identityOrder(handLength),
          separators: new Set([...s.separators].filter(p => p < handLength - 1)),
        }));
      }
    } else if (handLength < prev) {
      // handLength genuinely shrank.  removeCard should have already updated
      // state.length; if the lengths still mismatch the state is stale → reset.
      if (handLength !== state.length) {
        setState(s => ({
          length: handLength,
          order: identityOrder(handLength),
          separators: new Set([...s.separators].filter(p => p < handLength - 1)),
        }));
      }
      // If state.length === handLength the game state caught up after removeCard
      // — no action needed.
    }
    // If handLength === prev: only state.length changed (removeCard was just
    // called but the game hasn't re-rendered yet) — do nothing.
  }

  prevHandLengthRef.current = handLength;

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

  // Called from ManualHandRow when the player discards the card at origIdx.
  // Removes it from the display order and adjusts separator gap-positions so
  // the player's manual grouping survives the discard without a full reset.
  const removeCard = (origIdx) => {
    setState(prev => {
      const pos = prev.order.indexOf(origIdx);
      if (pos === -1) return prev;

      // Remove origIdx; shift all indices that came after it in the cards array.
      const newOrder = prev.order
        .filter(oi => oi !== origIdx)
        .map(oi => (oi > origIdx ? oi - 1 : oi));

      // Remap separator gap-positions (a gapPos sits between display positions
      // gapPos and gapPos+1):
      //   gapPos < pos   → unchanged
      //   gapPos === pos → separator was just after removed card; merge to pos-1
      //   gapPos > pos   → shift left by 1
      const newSeps = new Set();
      for (const gapPos of prev.separators) {
        if (gapPos < pos) {
          newSeps.add(gapPos);
        } else if (gapPos === pos) {
          if (pos > 0) newSeps.add(pos - 1);
        } else {
          newSeps.add(gapPos - 1);
        }
      }

      return { length: prev.length - 1, order: newOrder, separators: newSeps };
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

  return { order, separators, moveCard, toggleSeparator, removeCard };
}
