import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useWinStreaks } from '../../hooks/useWinStreaks';
import * as winStreak from '../../utils/winStreak';

describe('useWinStreaks', () => {
  afterEach(() => vi.restoreAllMocks());

  it('fetches and maps a streak for each human player', async () => {
    vi.spyOn(winStreak, 'fetchWinStreak').mockImplementation(async (uid) => (uid === 'a' ? 3 : 0));

    const { result } = renderHook(() => useWinStreaks([
      { uid: 'a', name: 'Alice' },
      { uid: 'b', name: 'Bob' },
    ]));

    await waitFor(() => expect(result.current).toEqual({ a: 3, b: 0 }));
  });

  it('skips AI seats', async () => {
    const fetchWinStreak = vi.spyOn(winStreak, 'fetchWinStreak').mockResolvedValue(1);

    const { result } = renderHook(() => useWinStreaks([
      { uid: 'a', name: 'Alice' },
      { uid: 'ai_0', name: 'AI 1', isAI: true },
    ]));

    await waitFor(() => expect(result.current).toEqual({ a: 1 }));
    expect(fetchWinStreak).toHaveBeenCalledTimes(1);
    expect(fetchWinStreak).toHaveBeenCalledWith('a');
  });

  it('returns an empty map when there are no human players', () => {
    const { result } = renderHook(() => useWinStreaks([{ uid: 'ai_0', name: 'AI 1', isAI: true }]));
    expect(result.current).toEqual({});
  });
});
