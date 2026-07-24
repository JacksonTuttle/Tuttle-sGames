/**
 * HandRow.jsx — Card row for Five Crowns player and opponent hands.
 *
 * Three rendering modes:
 *  1. Plain (no round): cards in given order, no grouping, no interaction.
 *  2. Auto-grouped (round given, manualGrouping=false): groupHandForDisplay
 *     reorders into books/runs/leftovers; double-tap a selectable card to discard.
 *  3. Manual-grouping (manualGrouping=true): player controls order via long-press
 *     drag; tap gap toggles between cards to add/remove visual group dividers;
 *     double-tap a selectable card to discard.
 *
 * Press-and-hold drag (manual mode only):
 *  Hold a card for ~400 ms without moving (the long-press window).  The card
 *  lifts with a glow and can be dragged to a new slot in any row.  The manual
 *  hand wrapper has touch-action: none (see FiveCrowns.css .fc-manual-hand) so
 *  iOS Safari never claims a touch on a card as its own pan/scroll gesture —
 *  every touch here is interpreted by this component (tap, double-tap, or
 *  long-press-drag). The non-passive touchmove + preventDefault below is a
 *  belt-and-suspenders backstop for browsers that don't fully honor touch-action.
 */

import { useEffect, useRef, useState } from 'react';
import PlayingCard from '../PlayingCard';
import { groupHandForDisplay } from '../../pages/games/fivecrowns/utils/gameLogic';
import { useManualHandOrder } from '../../hooks/useManualHandOrder';

const DOUBLE_TAP_MS = 400;
const ARM_TIMEOUT_MS = 2000;
const LONG_PRESS_MS = 400;
const DRAG_CANCEL_PX = 8; // cancel long-press if finger moves this far first

// ── Double-tap to confirm ────────────────────────────────────────────────────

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

// ── Slot class builder ───────────────────────────────────────────────────────

function cardSlotClasses(card, { justDrawn, groupEnd, armed }) {
  return [
    justDrawn && card?.justDrawn ? 'fc-just-drawn' : '',
    groupEnd ? 'fc-group-end' : '',
    armed ? 'fc-tap-armed' : '',
  ].filter(Boolean).join(' ') || undefined;
}

// ── Gap toggle ───────────────────────────────────────────────────────────────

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

// ── Manual hand with long-press drag ────────────────────────────────────────

function ManualHandRow({ cards, selectableIndices, onCardClick, sizeClass, round, cardBack }) {
  const { order, separators, moveCard, toggleSeparator, removeCard } = useManualHandOrder(cards.length, round);

  // Double-tap to discard: call removeCard first so our order/separators stay
  // in sync with the new (shorter) hand array in the same React batch.
  const { armedIdx, handleTap } = useDoubleTap((origIdx) => {
    removeCard(origIdx);
    onCardClick(origIdx);
  });

  const handRef = useRef(null);
  const gridRef = useRef(null);
  const floatRef = useRef(null);
  const longPressRef = useRef(null);
  const dragRef = useRef(null); // { fromPos, origIdx, startX, cardStep, orderLen, toPos }
  const suppressClickRef = useRef(false);

  const [dragFromPos, setDragFromPos] = useState(-1);
  const [dragToPos, setDragToPos] = useState(-1);
  const isDragging = dragFromPos >= 0;

  // Non-passive touchmove backstop — touch-action: none on .fc-manual-hand
  // already stops native scroll/zoom, but preventDefault here covers browsers
  // that don't fully honor it once a drag is active.
  useEffect(() => {
    const el = handRef.current;
    if (!el) return;
    const onTouchMove = (e) => {
      if (dragRef.current?.active) e.preventDefault();
    };
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => el.removeEventListener('touchmove', onTouchMove);
  }, []);

  // Global pointermove / pointerup for drag tracking.
  useEffect(() => {
    const onMove = (e) => {
      const ds = dragRef.current;
      if (!ds) return;
      const dx = e.clientX - ds.startX;
      const dy = e.clientY - ds.startY;

      if (!ds.active) {
        // Pre-drag: cancel long-press if finger moves (user is scrolling)
        if (Math.abs(dx) > DRAG_CANCEL_PX || Math.abs(dy) > DRAG_CANCEL_PX) {
          clearTimeout(longPressRef.current);
          dragRef.current = null;
        }
        return;
      }

      // Make the enlarged floating card follow the pointer directly (no
      // React re-render needed for smooth 60fps tracking).
      if (floatRef.current) {
        floatRef.current.style.left = `${e.clientX - ds.offsetX}px`;
        floatRef.current.style.top = `${e.clientY - ds.offsetY}px`;
      }

      // Active drag: find which slot the pointer is over by measuring the
      // live DOM each move — works for any number of rows since it doesn't
      // assume a fixed cards-per-row. Slots are in displayOrder order and
      // include the gap placeholder, so a slot's index === its target
      // position in `order`.
      const slots = handRef.current?.querySelectorAll('[data-card-slot]');
      if (slots && slots.length > 0) {
        const rects = Array.from(slots).map(s => s.getBoundingClientRect());
        const rows = [];
        rects.forEach((r, i) => {
          let row = rows.find(row => Math.abs(row.top - r.top) < r.height / 2);
          if (!row) { row = { top: r.top, height: r.height, items: [] }; rows.push(row); }
          row.items.push({ idx: i, rect: r });
        });

        let targetRow = rows[0];
        let bestDist = Infinity;
        for (const row of rows) {
          const dist = Math.abs(e.clientY - (row.top + row.height / 2));
          if (dist < bestDist) { bestDist = dist; targetRow = row; }
        }

        targetRow.items.sort((a, b) => a.rect.left - b.rect.left);
        let newToPos = targetRow.items[targetRow.items.length - 1].idx + 1;
        for (const item of targetRow.items) {
          if (e.clientX < item.rect.left + item.rect.width / 2) { newToPos = item.idx; break; }
        }
        newToPos = Math.max(0, Math.min(ds.orderLen - 1, newToPos));
        if (newToPos !== ds.toPos) {
          ds.toPos = newToPos;
          setDragToPos(newToPos);
        }
      }
    };

    const onUp = () => {
      clearTimeout(longPressRef.current);
      const ds = dragRef.current;
      dragRef.current = null;
      if (!ds) return;

      if (ds.active) {
        if (floatRef.current) floatRef.current.style.display = 'none';
        if (ds.fromPos !== ds.toPos) moveCard(ds.fromPos, ds.toPos);
        setDragFromPos(-1);
        setDragToPos(-1);
        // Prevent the tap that fires right after pointerup from arming a discard
        suppressClickRef.current = true;
        setTimeout(() => { suppressClickRef.current = false; }, 100);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [moveCard]);

  const handlePointerDown = (origIdx, pos, e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (dragRef.current) return;

    dragRef.current = {
      fromPos: pos, origIdx,
      startX: e.clientX, startY: e.clientY,
      active: false, toPos: pos,
      orderLen: order.length,
      rect: e.currentTarget.getBoundingClientRect(),
    };

    longPressRef.current = setTimeout(() => {
      const ds = dragRef.current;
      if (!ds) return;
      ds.active = true;
      ds.offsetX = ds.startX - ds.rect.left;
      ds.offsetY = ds.startY - ds.rect.top;
      if (floatRef.current) {
        floatRef.current.style.width = `${ds.rect.width}px`;
        floatRef.current.style.height = `${ds.rect.height}px`;
        floatRef.current.style.left = `${ds.rect.left}px`;
        floatRef.current.style.top = `${ds.rect.top}px`;
        floatRef.current.style.display = 'block';
      }
      setDragFromPos(pos);
      setDragToPos(pos);
    }, LONG_PRESS_MS);
  };

  const handleCardClick = (origIdx) => {
    if (suppressClickRef.current || isDragging) return;
    if (!selectableIndices.includes(origIdx)) return;
    handleTap(origIdx);
  };

  // Visual preview: render order as if the drag has already been committed.
  const displayOrder = isDragging
    ? (() => {
        const arr = [...order];
        const [moved] = arr.splice(dragFromPos, 1);
        arr.splice(dragToPos, 0, moved);
        return arr;
      })()
    : order;

  // The origIdx of the card currently being dragged (for styling)
  const draggedOrigIdx = isDragging ? order[dragFromPos] : -1;

  return (
    <div className={`fc-manual-hand${isDragging ? ' fc-drag-mode' : ''}`} ref={handRef}>
      <div className={`fc-hand ${sizeClass}`} ref={gridRef}>
        {displayOrder.map((origIdx, pos) => {
          const card = cards[origIdx];
          // Guard: during the single render pass where the hook's order array
          // still contains an index that the new (shorter) cards prop doesn't
          // have, skip that slot — the hook will reset on the next render.
          if (!card) return null;
          const isDraggedCard = origIdx === draggedOrigIdx;
          const slotClass = cardSlotClasses(card, { justDrawn: true, armed: !isDragging && armedIdx === origIdx });

          return (
            <span key={origIdx} style={{ display: 'contents' }}>
              {pos > 0 && !isDragging && (
                <GapToggle
                  active={separators.has(pos - 1)}
                  onToggle={() => toggleSeparator(pos - 1)}
                />
              )}
              {isDraggedCard && isDragging ? (
                <div data-card-slot className="fc-drag-gap" aria-hidden="true" />
              ) : (
                <div
                  data-card-slot
                  className={slotClass}
                  onPointerDown={(e) => handlePointerDown(origIdx, pos, e)}
                  onClick={() => handleCardClick(origIdx)}
                >
                  <PlayingCard
                    card={card}
                    selectable={!isDragging && selectableIndices.includes(origIdx)}
                    cardBack={cardBack}
                  />
                </div>
              )}
            </span>
          );
        })}
      </div>
      <div className="fc-drag-floating" ref={floatRef}>
        {draggedOrigIdx >= 0 && <PlayingCard card={cards[draggedOrigIdx]} cardBack={cardBack} />}
      </div>
    </div>
  );
}

// ── Public HandRow ───────────────────────────────────────────────────────────

export default function HandRow({
  cards, selectableIndices = [], onCardClick, sizeClass = '', round = null, manualGrouping = false, cardBack,
}) {
  const { armedIdx, handleTap } = useDoubleTap(onCardClick);
  const gridRef = useRef(null);

  if (manualGrouping && round != null && cards.length > 0) {
    return (
      <ManualHandRow
        cards={cards}
        selectableIndices={selectableIndices}
        onCardClick={onCardClick}
        sizeClass={sizeClass}
        round={round}
        cardBack={cardBack}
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
    <div className={`fc-hand ${sizeClass}`} ref={gridRef}>
      {order.map((origIdx, pos) => {
        const card = cards[origIdx];
        const selectable = selectableIndices.includes(origIdx);
        return (
          <span key={origIdx} style={{ display: 'contents' }}>
            <div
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
                cardBack={cardBack}
              />
            </div>
          </span>
        );
      })}
    </div>
  );
}
