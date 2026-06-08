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
 * auto-grouper is bypassed in favor of a player-controlled order: cards can
 * be dragged to reorder, and tapping a gap between cards toggles a divider.
 * This is purely visual — see `useManualHandOrder`.
 */

import { useEffect, useRef, useState } from 'react';
import {
  DndContext, closestCenter, PointerSensor, useSensor, useSensors,
} from '@dnd-kit/core';
import {
  SortableContext, horizontalListSortingStrategy, useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import PlayingCard from '../PlayingCard';
import { groupHandForDisplay } from '../../pages/games/fivecrowns/utils/gameLogic';
import { useManualHandOrder } from '../../hooks/useManualHandOrder';

const DOUBLE_TAP_MS = 400;
const ARM_TIMEOUT_MS = 900;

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

function SortableCardSlot({ origIdx, card, selectable, armed, onTap }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: origIdx });
  // Lock the slide to the horizontal axis — .fc-hand clips vertical overflow
  // (overflow-y: hidden, for the horizontal scroller), and dnd-kit's sortable
  // transform can include a small vertical component that gets clipped.
  const slideTransform = transform ? CSS.Transform.toString({ ...transform, y: 0, scaleY: 1 }) : '';
  const style = {
    // The "lift" scale has to ride along on the same transform property as
    // dnd-kit's slide offset — an inline transform always wins over the
    // .fc-card-lifted class's, so a separate `transform: scale(...)` there
    // would simply be discarded.
    transform: [slideTransform, isDragging ? 'scale(1.08)' : ''].filter(Boolean).join(' ') || undefined,
    transition,
    // Allow native horizontal panning to pass through (matches .fc-hand) —
    // a 'none' value here would swallow quick scroll swipes as drags.
    touchAction: 'pan-x',
  };
  const classes = [cardSlotClasses(card, { justDrawn: true, armed }), isDragging ? 'fc-card-lifted' : '']
    .filter(Boolean).join(' ') || undefined;
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={classes}
      {...attributes}
      {...listeners}
    >
      <PlayingCard
        card={card}
        selectable={selectable}
        onClick={selectable ? () => onTap(origIdx) : undefined}
      />
    </div>
  );
}

function ManualHandRow({ cards, selectableIndices, onCardClick, sizeClass }) {
  const { order, separators, moveCard, toggleSeparator } = useManualHandOrder(cards.length);
  const { armedIdx, handleTap } = useDoubleTap(onCardClick);
  // Long-press to "pick up" a card before it becomes draggable (rather than
  // activating on the first sub-pixel of movement) — a quick horizontal swipe
  // just scrolls the hand. The held card lifts with a glow (.fc-card-lifted)
  // once the press registers, so the player gets a clear "now it's grabbed"
  // cue instead of guessing whether the gesture took.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { delay: 350, tolerance: 6 } }));

  const handleDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    const from = order.indexOf(active.id);
    const to = order.indexOf(over.id);
    if (from === -1 || to === -1) return;
    moveCard(from, to);
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={order} strategy={horizontalListSortingStrategy}>
        <div className={`fc-hand ${sizeClass}`}>
          {order.map((origIdx, pos) => (
            <span key={origIdx} style={{ display: 'contents' }}>
              {pos > 0 && (
                <GapToggle active={separators.has(pos - 1)} onToggle={() => toggleSeparator(pos - 1)} />
              )}
              <SortableCardSlot
                origIdx={origIdx}
                card={cards[origIdx]}
                selectable={selectableIndices.includes(origIdx)}
                armed={selectableIndices.includes(origIdx) && armedIdx === origIdx}
                onTap={handleTap}
              />
            </span>
          ))}
        </div>
      </SortableContext>
    </DndContext>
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
