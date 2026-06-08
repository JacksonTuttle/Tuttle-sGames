/**
 * HandRow.jsx — Horizontal scrollable row of cards for Five Crowns hands.
 *
 * When `round` is given, cards are reordered into books/runs/leftovers via
 * `groupHandForDisplay` and a divider (`fc-group-end`) is drawn after each
 * group; otherwise cards render in their given order (used for opponents'
 * face-down hands, where grouping would leak information).
 *
 * Selectable cards require a double-tap to act on (`onCardClick`) — a single
 * tap "arms" the card with a brief highlight so a player scrolling the hand
 * doesn't discard by accident; a second tap on the same card within the
 * window confirms it.
 *
 * When `manualGrouping` is on (and this is the player's own hand), the
 * auto-grouper is bypassed in favor of a player-controlled order: tapping a
 * card selects it (showing a "‹ Move / Move ›" bar below the hand) so it can
 * be nudged one slot at a time, and tapping a gap between cards toggles a
 * divider. Reordering is done via tap + buttons rather than dragging because
 * a drag gesture is indistinguishable from a horizontal scroll swipe on
 * touch — this is purely visual; see `useManualHandOrder`.
 */

import { useEffect, useRef, useState } from 'react';
import PlayingCard from '../PlayingCard';
import { groupHandForDisplay } from '../../pages/games/fivecrowns/utils/gameLogic';
import { useManualHandOrder } from '../../hooks/useManualHandOrder';

const DOUBLE_TAP_MS = 400;
const ARM_TIMEOUT_MS = 2000;

function useDoubleTap(onConfirm) {
  const [armedIdx, setArmedIdx] = useState(null);
  const lastTapRef = useRef({ idx: null, time: 0 });
  const armTimeoutRef = useRef(null);

  useEffect(() => () => clearTimeout(armTimeoutRef.current), []);

  const handleTap = (origIdx) => {
    const now = Date.now();
    const last = lastTapRef.current;
    if (last.idx === origIdx && now - last.time <= DOUBLE_TAP_MS) {
      clearTimeout(armTimeoutRef.current);
      lastTapRef.current = { idx: null, time: 0 };
      setArmedIdx(null);
      onConfirm(origIdx);
      return;
    }
    lastTapRef.current = { idx: origIdx, time: now };
    setArmedIdx(origIdx);
    clearTimeout(armTimeoutRef.current);
    armTimeoutRef.current = setTimeout(() => {
      lastTapRef.current = { idx: null, time: 0 };
      setArmedIdx(null);
    }, ARM_TIMEOUT_MS);
  };

  return { armedIdx, handleTap };
}

function cardSlotClasses(card, { justDrawn, groupEnd, armed }) {
  return [
    justDrawn && card.justDrawn ? 'fc-just-drawn' : '',
    groupEnd ? 'fc-group-end' : '',
    armed ? 'fc-tap-armed' : '',
  ].filter(Boolean).join(' ') || undefined;
}

function GapToggle({ active, onToggle }) {
  return (
    <button
      type="button"
      className={`fc-gap-toggle${active ? ' active' : ''}`}
      onClick={onToggle}
      aria-label={active ? 'Remove group divider' : 'Add group divider'}
      aria-pressed={active}
    />
  );
}

function ManualCardSlot({ origIdx, card, discardable, selected, onTap }) {
  return (
    <div
      className={cardSlotClasses(card, { justDrawn: true, armed: selected })}
      onClick={() => onTap(origIdx)}
    >
      <PlayingCard card={card} selectable={discardable} />
    </div>
  );
}

// Tap a card to select it (shows a "‹ Move / Move ›" bar below the hand);
// tapping the *same* selectable card again within the double-tap window
// confirms the discard — same rule as the auto-grouped hand. Selecting any
// other card (or letting the timeout lapse) clears the selection. A drag
// gesture would be indistinguishable from a horizontal scroll swipe on
// touch, so reordering goes through tap + nudge buttons instead.
function useManualSelection(selectableIndices, onConfirm) {
  const [selectedIdx, setSelectedIdx] = useState(null);
  const lastTapRef = useRef({ idx: null, time: 0 });
  const clearTimeoutRef = useRef(null);

  useEffect(() => () => clearTimeout(clearTimeoutRef.current), []);

  const armClearTimer = () => {
    clearTimeout(clearTimeoutRef.current);
    clearTimeoutRef.current = setTimeout(() => {
      lastTapRef.current = { idx: null, time: 0 };
      setSelectedIdx(null);
    }, ARM_TIMEOUT_MS);
  };

  const handleTap = (origIdx) => {
    const now = Date.now();
    const last = lastTapRef.current;
    if (last.idx === origIdx && now - last.time <= DOUBLE_TAP_MS && selectableIndices.includes(origIdx)) {
      clearTimeout(clearTimeoutRef.current);
      lastTapRef.current = { idx: null, time: 0 };
      setSelectedIdx(null);
      onConfirm(origIdx);
      return;
    }
    lastTapRef.current = { idx: origIdx, time: now };
    setSelectedIdx(origIdx);
    armClearTimer();
  };

  // After a move-button tap, keep the same card selected (so it can be
  // nudged again) without arming it for a same-card discard-confirm.
  const keepSelectionAlive = () => {
    lastTapRef.current = { idx: null, time: 0 };
    armClearTimer();
  };

  return { selectedIdx, handleTap, keepSelectionAlive };
}

function ManualHandRow({ cards, selectableIndices, onCardClick, sizeClass }) {
  const { order, separators, moveCard, toggleSeparator } = useManualHandOrder(cards.length);
  const { selectedIdx, handleTap, keepSelectionAlive } = useManualSelection(selectableIndices, onCardClick);

  const selectedPos = selectedIdx == null ? -1 : order.indexOf(selectedIdx);

  const move = (direction) => {
    const to = selectedPos + direction;
    if (selectedPos === -1 || to < 0 || to >= order.length) return;
    moveCard(selectedPos, to);
    keepSelectionAlive();
  };

  return (
    <div className="fc-manual-hand">
      <div className={`fc-hand ${sizeClass}`}>
        {order.map((origIdx, pos) => (
          <span key={origIdx} style={{ display: 'contents' }}>
            {pos > 0 && (
              <GapToggle active={separators.has(pos - 1)} onToggle={() => toggleSeparator(pos - 1)} />
            )}
            <ManualCardSlot
              origIdx={origIdx}
              card={cards[origIdx]}
              discardable={selectableIndices.includes(origIdx)}
              selected={selectedIdx === origIdx}
              onTap={handleTap}
            />
          </span>
        ))}
      </div>
      {/* Always rendered so the bar's height is always reserved — prevents
          the layout from shifting when a card is selected/deselected, which
          would cause jitter mid-double-tap. */}
      <div className="fc-move-bar" style={{ visibility: selectedIdx != null ? 'visible' : 'hidden' }}>
        <button
          type="button"
          className="fc-move-btn"
          disabled={selectedPos <= 0}
          onClick={() => move(-1)}
          aria-label="Move selected card left"
        >‹ Move</button>
        <button
          type="button"
          className="fc-move-btn"
          disabled={selectedPos === -1 || selectedPos >= order.length - 1}
          onClick={() => move(1)}
          aria-label="Move selected card right"
        >Move ›</button>
      </div>
    </div>
  );
}

export default function HandRow({
  cards, selectableIndices = [], onCardClick, sizeClass = '', round = null, manualGrouping = false,
}) {
  const { armedIdx, handleTap } = useDoubleTap(onCardClick);

  if (manualGrouping && round != null && cards.length > 0) {
    return (
      <ManualHandRow
        cards={cards}
        selectableIndices={selectableIndices}
        onCardClick={onCardClick}
        sizeClass={sizeClass}
      />
    );
  }

  let order = cards.map((_, i) => i);
  let groupEnds = new Set();
  if (round != null && cards.length > 0) {
    const g = groupHandForDisplay(cards, round);
    order = g.order;
    groupEnds = g.groupEnds;
  }
  return (
    <div className={`fc-hand ${sizeClass}`}>
      {order.map((origIdx, pos) => {
        const card = cards[origIdx];
        const selectable = selectableIndices.includes(origIdx);
        return (
          <div
            key={origIdx}
            className={cardSlotClasses(card, {
              justDrawn: true,
              groupEnd: groupEnds.has(pos),
              armed: selectable && armedIdx === origIdx,
            })}
          >
            <PlayingCard
              card={card}
              selectable={selectable}
              onClick={selectable ? () => handleTap(origIdx) : undefined}
            />
          </div>
        );
      })}
    </div>
  );
}
