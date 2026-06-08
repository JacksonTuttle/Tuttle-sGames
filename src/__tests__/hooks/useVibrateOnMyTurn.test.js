import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useVibrateOnMyTurn } from '../../hooks/useVibrateOnMyTurn';

describe('useVibrateOnMyTurn', () => {
  afterEach(() => vi.restoreAllMocks());

  it('pulses the vibration motor when it becomes the player\'s turn', () => {
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { ...navigator, vibrate });
    renderHook(() => useVibrateOnMyTurn(true));
    expect(vibrate).toHaveBeenCalledWith(60);
  });

  it('does not vibrate when it is not the player\'s turn', () => {
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { ...navigator, vibrate });
    renderHook(() => useVibrateOnMyTurn(false));
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('tolerates browsers without the Vibration API', () => {
    vi.stubGlobal('navigator', { ...navigator, vibrate: undefined });
    expect(() => renderHook(() => useVibrateOnMyTurn(true))).not.toThrow();
  });
});
