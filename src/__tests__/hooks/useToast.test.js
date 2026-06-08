import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useToast } from '../../hooks/useToast';

describe('useToast', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('starts with an empty message', () => {
    const { result } = renderHook(() => useToast());
    expect(result.current.toast).toBe('');
  });

  it('shows the message immediately when showToast is called', () => {
    const { result } = renderHook(() => useToast(2500));
    act(() => result.current.showToast('Saved!'));
    expect(result.current.toast).toBe('Saved!');
  });

  it('auto-dismisses the message after durationMs', () => {
    const { result } = renderHook(() => useToast(2500));
    act(() => result.current.showToast('Saved!'));
    act(() => vi.advanceTimersByTime(2499));
    expect(result.current.toast).toBe('Saved!');
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.toast).toBe('');
  });

  it('restarts the dismiss timer when shown again before it expires', () => {
    const { result } = renderHook(() => useToast(2500));
    act(() => result.current.showToast('First'));
    act(() => vi.advanceTimersByTime(2000));
    act(() => result.current.showToast('Second'));
    act(() => vi.advanceTimersByTime(2000));
    expect(result.current.toast).toBe('Second'); // still visible — timer was reset
    act(() => vi.advanceTimersByTime(500));
    expect(result.current.toast).toBe('');
  });
});
