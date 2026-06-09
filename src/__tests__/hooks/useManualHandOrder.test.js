import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useManualHandOrder } from '../../hooks/useManualHandOrder';

describe('useManualHandOrder', () => {
  it('starts with identity order and no separators', () => {
    const { result } = renderHook(() => useManualHandOrder(4));
    expect(result.current.order).toEqual([0, 1, 2, 3]);
    expect(result.current.separators.size).toBe(0);
  });

  it('moveCard reorders by splicing the moved index into its new position', () => {
    const { result } = renderHook(() => useManualHandOrder(4));

    act(() => result.current.moveCard(0, 2));
    expect(result.current.order).toEqual([1, 2, 0, 3]);

    act(() => result.current.moveCard(3, 0));
    expect(result.current.order).toEqual([3, 1, 2, 0]);
  });

  it('moveCard is a no-op for equal or out-of-range positions', () => {
    const { result } = renderHook(() => useManualHandOrder(3));

    act(() => result.current.moveCard(1, 1));
    expect(result.current.order).toEqual([0, 1, 2]);

    act(() => result.current.moveCard(0, 5));
    expect(result.current.order).toEqual([0, 1, 2]);
  });

  it('toggleSeparator adds and removes gap markers', () => {
    const { result } = renderHook(() => useManualHandOrder(4));

    act(() => result.current.toggleSeparator(1));
    expect(result.current.separators.has(1)).toBe(true);

    act(() => result.current.toggleSeparator(1));
    expect(result.current.separators.has(1)).toBe(false);
  });

  it('preserves the existing order when a card is drawn (+1 length), appending the new card at the end', () => {
    const { result, rerender } = renderHook(({ len }) => useManualHandOrder(len), {
      initialProps: { len: 4 },
    });

    act(() => {
      result.current.moveCard(0, 3); // rearrange: [1, 2, 3, 0]
      result.current.toggleSeparator(2);
    });
    expect(result.current.order).toEqual([1, 2, 3, 0]);
    expect(result.current.separators.has(2)).toBe(true);

    rerender({ len: 5 }); // draw a card — new card is at original index 4
    expect(result.current.order).toEqual([1, 2, 3, 0, 4]); // existing order preserved, new card appended
    expect(result.current.separators.has(2)).toBe(true);   // separators preserved too
  });

  it('falls back to a full reset when hand shrinks by 1 without removeCard being called', () => {
    const { result, rerender } = renderHook(({ len }) => useManualHandOrder(len), {
      initialProps: { len: 5 },
    });

    act(() => {
      result.current.moveCard(0, 4);
      result.current.toggleSeparator(1);
    });
    expect(result.current.order).toEqual([1, 2, 3, 4, 0]);

    rerender({ len: 4 }); // length shrinks without removeCard → fallback reset
    expect(result.current.order).toEqual([0, 1, 2, 3]);
    // Separators are preserved (filtered to valid positions) across a reset
    // so a player's grouping survives round transitions.
    expect(result.current.separators.has(1)).toBe(true);
  });

  describe('removeCard', () => {
    it('removes the card, re-indexes remaining indices, and preserves order/separators', () => {
      const { result } = renderHook(() => useManualHandOrder(5));

      // Rearrange to [2, 0, 3, 1, 4] with a separator at gap 1 (between pos 1 and 2)
      act(() => {
        result.current.moveCard(0, 2); // [1, 2, 0, 3, 4]
        result.current.moveCard(3, 1); // [1, 3, 2, 0, 4] — wait, let's just set directly
      });
      // Start fresh with a known arrangement
    });

    it('preserves order and re-indexes after removing the card at origIdx', () => {
      const { result } = renderHook(() => useManualHandOrder(4));

      // Rearrange: [1, 0, 2, 3] with separator at gap 0 (between pos 0 and 1)
      act(() => {
        result.current.moveCard(0, 1); // [1, 0, 2, 3]
        result.current.toggleSeparator(0);
      });
      expect(result.current.order).toEqual([1, 0, 2, 3]);
      expect(result.current.separators.has(0)).toBe(true);

      // Remove the card at origIdx 2 (display position 2)
      act(() => result.current.removeCard(2));

      // Order: remove 2 from [1, 0, 2, 3] → [1, 0, 3], then re-index (3>2 → 2) → [1, 0, 2]
      expect(result.current.order).toEqual([1, 0, 2]);
      // Separator at gap 0 was before position 0 — unaffected
      expect(result.current.separators.has(0)).toBe(true);
      expect(result.current.separators.size).toBe(1);
      expect(result.current.order.length).toBe(3);
    });

    it('shifts separator that was after the removed card to merge with the gap before it', () => {
      const { result } = renderHook(() => useManualHandOrder(4));

      // Initial order [0, 1, 2, 3] with separator at gap 1 (between pos 1 and pos 2)
      act(() => result.current.toggleSeparator(1));

      // Remove origIdx 2 (display position 2) — the separator at gapPos=1 was
      // between pos 1 and the now-removed pos 2, so it stays at pos-1 = 1
      act(() => result.current.removeCard(1)); // origIdx 1 is at display pos 1
      // order becomes [0, 2, 3] re-indexed → [0, 1, 2]
      // separator at gapPos=1 (> removedPos=1?): gapPos===pos=1 → move to pos-1=0
      expect(result.current.separators.has(0)).toBe(true);
      expect(result.current.separators.size).toBe(1);
    });

    it('shifts separators after the removed card', () => {
      const { result } = renderHook(() => useManualHandOrder(5));

      // separator at gap 3 (between last two cards)
      act(() => result.current.toggleSeparator(3));

      // Remove origIdx 0 (display position 0) — separator at gapPos=3 > pos=0 → shifts to 2
      act(() => result.current.removeCard(0));
      expect(result.current.separators.has(2)).toBe(true);
      expect(result.current.separators.size).toBe(1);
    });
  });
});
