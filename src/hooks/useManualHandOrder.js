import { useState, useRef } from 'react';

function identityOrder(length) {
  return Array.from({ length }, (_, i) => i);
}

export function useManualHandOrder(handLength, round = null) {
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

  // Track the round seen on the previous render. A new round deals a fresh
  // hand that is also +1 longer than the previous round's hand (round N deals
  // N+2 cards), which has the exact same length-delta signature as a mid-round
  // draw. Without this check, a round change gets misclassified as a draw and
  // the old round's order/separators carry over onto the brand-new hand.
  const prevRoundRef = useRef(round);

  let effective = state;

  if (round !== prevRoundRef.current) {
    prevRoundRef.current = round;
    effective = { length: handLength, order: identityOrder(handLength), separators: new Set() };
    if (state.length !== handLength || state.order.length !== handLength || state.separators.size > 0) {
      setState(effective);
    }
    prevHandLengthRef.current = handLength;
  } else if (state.length !== handLength) {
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

  const { order, separators } = effective;

  const moveCard = (fromPos, toPos) => {
    if (fromPos === toPos) return;
    setState(prev => {
      const { order, separators } = prev;
      if (fromPos < 0 || toPos < 0 || fromPos >= order.length || toPos >= order.length) return prev;

      // Separators are stored as gap positions (between display positions
      // gapPos and gapPos+1), but a reorder shifts which cards sit at each
      // position. Convert to the origIdx pairs each divider sits between
      // first, so it "travels" with its two cards rather than staying
      // pinned to a numeric gap that now falls between different cards.
      const pairs = new Set();
      for (const gapPos of separators) {
        const a = order[gapPos], b = order[gapPos + 1];
        if (a !== undefined && b !== undefined) pairs.add(a < b ? `${a}_${b}` : `${b}_${a}`);
      }

      const next = [...order];
      const [moved] = next.splice(fromPos, 1);
      next.splice(toPos, 0, moved);

      const newSeparators = new Set();
      for (let gapPos = 0; gapPos < next.length - 1; gapPos++) {
        const a = next[gapPos], b = next[gapPos + 1];
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        if (pairs.has(key)) newSeparators.add(gapPos);
      }

      return { ...prev, order: next, separators: newSeparators };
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
