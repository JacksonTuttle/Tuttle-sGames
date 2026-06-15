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
 *  lifts with a glow and can be dragged horizontally to a new slot.  Because a
 *  drag gesture is indistinguishable from a horizontal scroll swipe, the hand
 *  container's touchmove is set to non-passive so we can call preventDefault
 *  only while a drag is active — normal swipe-to-scroll works fine otherwise.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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

// ── Balanced row-wrap ────────────────────────────────────────────────────────
//
// .fc-hand-lg / .fc-hand-sm wrap the hand to extra rows once it's too wide for
// one line. Left to the browser, the last row can end up with just 1-2 cards
// (e.g. 7 cards -> 6 + 1), and group dividers (.fc-group-end / .fc-gap-toggle)
// add extra margin that makes a pure width/card-size calculation unreliable.
// Instead, this hook lets the browser do a natural (unforced) wrap, measures
// how many cards actually landed in the first row from their rendered
// positions, and — if the hand needs more than one row — picks a cards-per-row
// count that splits the hand as evenly as possible (e.g. 7 -> 4 + 3) while
// never exceeding what naturally fits. A `.fc-row-break` element is then
// inserted after every `perRow`-th card to force the wrap.

function useBalancedRowBreak(containerRef, cardCount, enabled) {
  const [perRow, setPerRow] = useState(null);
  // Bumped on every resize so the measurement effect re-runs even if perRow
  // is already null (e.g. a prior attempt bailed out due to a zero-width
  // container and setPerRow(null) alone wouldn't trigger a re-run).
  const [retryTick, setRetryTick] = useState(0);

  // Whenever the hand size (or enabled state) changes, drop back to an
  // unforced natural layout so the next pass measures real wrap points
  // rather than ones constrained by a stale perRow.
  useLayoutEffect(() => {
    setPerRow(null);
  }, [cardCount, enabled]);

  // Measure the natural layout and compute a balanced perRow from it.
  useLayoutEffect(() => {
    if (!enabled || perRow !== null) return;
    const el = containerRef.current;
    if (!el || cardCount === 0) return;

    const slots = el.querySelectorAll('.golf-card');
    if (slots.length < cardCount) return;

    // If the container hasn't been given real width yet (e.g. mid-mount,
    // before its flex/grid ancestors have sized it), every card overflows
    // its own "row" and naturalPerRow measures as 1 — which would then get
    // locked in as a forced one-card-per-row layout. Bail and let the
    // ResizeObserver below retry once the container has a real size.
    if (el.getBoundingClientRect().width === 0) return;

    const firstTop = slots[0].getBoundingClientRect().top;
    let naturalPerRow = 0;
    for (const s of slots) {
      if (Math.abs(s.getBoundingClientRect().top - firstTop) < 1) naturalPerRow++;
      else break;
    }
    if (naturalPerRow <= 0 || cardCount <= naturalPerRow) return;

    const numRows = Math.ceil(cardCount / naturalPerRow);
    setPerRow(Math.ceil(cardCount / numRows));
  }, [cardCount, enabled, perRow, retryTick]);

  // Re-measure from scratch on container resize (rotation, window resize, etc).
  useEffect(() => {
    if (!enabled) return;
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setPerRow(null);
      setRetryTick(t => t + 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [enabled]);

  return perRow;
}

function RowBreak() {
  return <div className="fc-row-break" aria-hidden="true" />;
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

function ManualHandRow({ cards, selectableIndices, onCardClick, sizeClass, round }) {
  const { order, separators, moveCard, toggleSeparator, removeCard } = useManualHandOrder(cards.length, round);

  // Double-tap to discard: call removeCard first so our order/separators stay
  // in sync with the new (shorter) hand array in the same React batch.
  const { armedIdx, handleTap } = useDoubleTap((origIdx) => {
    removeCard(origIdx);
    onCardClick(origIdx);
  });

  const handRef = useRef(null);
  const gridRef = useRef(null);
  const perRow = useBalancedRowBreak(gridRef, cards.length, sizeClass === 'fc-hand-lg');
  const longPressRef = useRef(null);
  const dragRef = useRef(null); // { fromPos, origIdx, startX, cardStep, orderLen, toPos }
  const suppressClickRef = useRef(false);

  const [dragFromPos, setDragFromPos] = useState(-1);
  const [dragToPos, setDragToPos] = useState(-1);
  const isDragging = dragFromPos >= 0;

  // Non-passive touchmove handler — only preventDefault once drag is active so
  // the browser can still handle vertical page-scroll during the long-press window.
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

      // Active drag: 2D snap — compute target row + column from displacement
      const fromRow = Math.floor(ds.fromPos / ds.cardsPerRow);
      const fromCol = ds.fromPos % ds.cardsPerRow;
      const numRows = Math.ceil(ds.orderLen / ds.cardsPerRow);
      const targetRow = Math.max(0, Math.min(numRows - 1, Math.round(fromRow + dy / ds.rowHeight)));
      const cardsInRow = targetRow === numRows - 1
        ? ds.orderLen - targetRow * ds.cardsPerRow
        : ds.cardsPerRow;
      const targetCol = Math.max(0, Math.min(cardsInRow - 1, Math.round(fromCol + dx / ds.cardStep)));
      const newToPos = Math.min(ds.orderLen - 1, targetRow * ds.cardsPerRow + targetCol);
      if (newToPos !== ds.toPos) {
        ds.toPos = newToPos;
        setDragToPos(newToPos);
      }
    };

    const onUp = () => {
      clearTimeout(longPressRef.current);
      const ds = dragRef.current;
      dragRef.current = null;
      if (!ds) return;

      if (ds.active) {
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

  // Measure card-slot width, row height, and cards-per-row from the DOM.
  const measureGrid = () => {
    const el = handRef.current;
    if (!el) return { cardStep: 50, rowHeight: 70, cardsPerRow: order.length || 1 };
    const slots = el.querySelectorAll('[data-card-slot]');
    if (slots.length < 2) {
      const w = slots[0] ? slots[0].getBoundingClientRect().width + 6 : 50;
      return { cardStep: w, rowHeight: 70, cardsPerRow: slots.length || 1 };
    }
    const rects = Array.from(slots).map(s => s.getBoundingClientRect());
    const cardStep = rects[1].left - rects[0].left;
    const rowBreak = rects.findIndex((r, i) => i > 0 && r.top > rects[0].top + rects[0].height * 0.5);
    const cardsPerRow = rowBreak === -1 ? rects.length : rowBreak;
    const rowHeight = rowBreak === -1 ? rects[0].height + 8 : rects[rowBreak].top - rects[0].top;
    return { cardStep, rowHeight, cardsPerRow };
  };

  const handlePointerDown = (origIdx, pos, e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (dragRef.current) return;

    dragRef.current = {
      fromPos: pos, origIdx,
      startX: e.clientX, startY: e.clientY,
      active: false, toPos: pos,
      cardStep: 50, rowHeight: 70, cardsPerRow: order.length || 1,
      orderLen: order.length,
    };

    longPressRef.current = setTimeout(() => {
      const ds = dragRef.current;
      if (!ds) return;
      const { cardStep, rowHeight, cardsPerRow } = measureGrid();
      ds.active = true;
      ds.cardStep = cardStep;
      ds.rowHeight = rowHeight;
      ds.cardsPerRow = cardsPerRow;
      ds.orderLen = order.length;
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
          const slotClass = [
            cardSlotClasses(card, { justDrawn: true, armed: !isDragging && armedIdx === origIdx }),
            isDraggedCard ? 'fc-drag-card' : '',
          ].filter(Boolean).join(' ') || undefined;

          return (
            <span key={origIdx} style={{ display: 'contents' }}>
              {pos > 0 && !isDragging && (
                <GapToggle
                  active={separators.has(pos - 1)}
                  onToggle={() => toggleSeparator(pos - 1)}
                />
              )}
              <div
                data-card-slot
                className={slotClass}
                onPointerDown={(e) => handlePointerDown(origIdx, pos, e)}
                onClick={() => handleCardClick(origIdx)}
              >
                <PlayingCard
                  card={card}
                  selectable={!isDragging && selectableIndices.includes(origIdx)}
                />
              </div>
              {perRow && !isDragging && (pos + 1) % perRow === 0 && pos !== displayOrder.length - 1 && <RowBreak />}
            </span>
          );
        })}
      </div>
    </div>
  );
}

// ── Public HandRow ───────────────────────────────────────────────────────────

export default function HandRow({
  cards, selectableIndices = [], onCardClick, sizeClass = '', round = null, manualGrouping = false,
}) {
  const { armedIdx, handleTap } = useDoubleTap(onCardClick);
  const gridRef = useRef(null);
  const perRow = useBalancedRowBreak(gridRef, cards.length, sizeClass === 'fc-hand-lg' || sizeClass === 'fc-hand-sm');

  if (manualGrouping && round != null && cards.length > 0) {
    return (
      <ManualHandRow
        cards={cards}
        selectableIndices={selectableIndices}
        onCardClick={onCardClick}
        sizeClass={sizeClass}
        round={round}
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
              />
            </div>
            {perRow && (pos + 1) % perRow === 0 && pos !== order.length - 1 && <RowBreak />}
          </span>
        );
      })}
    </div>
  );
}
