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

  it('resets order and separators when a card is discarded (-1 length)', () => {
    const { result, rerender } = renderHook(({ len }) => useManualHandOrder(len), {
      initialProps: { len: 5 },
    });

    act(() => {
      result.current.moveCard(0, 4);
      result.current.toggleSeparator(1);
    });
    expect(result.current.order).toEqual([1, 2, 3, 4, 0]);

    rerender({ len: 4 }); // discard
    expect(result.current.order).toEqual([0, 1, 2, 3]);
    expect(result.current.separators.size).toBe(0);
  });
});
