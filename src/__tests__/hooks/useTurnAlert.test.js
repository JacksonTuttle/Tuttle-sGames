import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useTurnAlert } from '../../hooks/useTurnAlert';
import * as preferences from '../../utils/preferences';
import * as sound from '../../utils/sound';

describe('useTurnAlert', () => {
  afterEach(() => vi.restoreAllMocks());

  it('vibrates and plays a chime when it is the player\'s turn and the preference is on', () => {
    vi.spyOn(preferences, 'getTurnAlertEnabled').mockReturnValue(true);
    const playTurnChime = vi.spyOn(sound, 'playTurnChime').mockImplementation(() => {});
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { ...navigator, vibrate });

    renderHook(() => useTurnAlert(true));

    expect(vibrate).toHaveBeenCalledWith(60);
    expect(playTurnChime).toHaveBeenCalledTimes(1);
  });

  it('stays silent when the preference is turned off', () => {
    vi.spyOn(preferences, 'getTurnAlertEnabled').mockReturnValue(false);
    const playTurnChime = vi.spyOn(sound, 'playTurnChime').mockImplementation(() => {});
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { ...navigator, vibrate });

    renderHook(() => useTurnAlert(true));

    expect(vibrate).not.toHaveBeenCalled();
    expect(playTurnChime).not.toHaveBeenCalled();
  });

  it('stays silent when it is not the player\'s turn', () => {
    vi.spyOn(preferences, 'getTurnAlertEnabled').mockReturnValue(true);
    const playTurnChime = vi.spyOn(sound, 'playTurnChime').mockImplementation(() => {});
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { ...navigator, vibrate });

    renderHook(() => useTurnAlert(false));

    expect(vibrate).not.toHaveBeenCalled();
    expect(playTurnChime).not.toHaveBeenCalled();
  });
});
