import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useActiveSeatScroll } from '../../hooks/useActiveSeatScroll';

describe('useActiveSeatScroll', () => {
  it('scrolls the active seat into view when shouldScroll is true', () => {
    const scrollIntoView = vi.fn();
    const ref = { current: { scrollIntoView } };
    renderHook(() => useActiveSeatScroll(ref, true));
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  });

  it('does nothing when shouldScroll is false', () => {
    const scrollIntoView = vi.fn();
    const ref = { current: { scrollIntoView } };
    renderHook(() => useActiveSeatScroll(ref, false));
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('scrolls again when a dep changes while shouldScroll stays true', () => {
    const scrollIntoView = vi.fn();
    const ref = { current: { scrollIntoView } };
    const { rerender } = renderHook(
      ({ dep }) => useActiveSeatScroll(ref, true, [dep]),
      { initialProps: { dep: 'p1' } }
    );
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    rerender({ dep: 'p2' });
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('tolerates a ref with no current element', () => {
    const ref = { current: null };
    expect(() => renderHook(() => useActiveSeatScroll(ref, true))).not.toThrow();
  });
});
