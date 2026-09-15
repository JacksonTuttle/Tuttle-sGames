/**
 * gameInvitesFresh.test.jsx — the invite hook tells its caller when the
 * LISTENER delivers, and only then.
 *
 * GlobalGameToast pops an invite from this callback. The toast's own test
 * mocks the hook, so it proves the toast and not the plumbing; this drives
 * the real hook. Two things: a delivery from the listener reaches onFresh
 * with the valid list; the five-second re-check does NOT, or the same invite
 * would pop again every five seconds for a minute.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const h = vi.hoisted(() => ({ cb: null, fresh: [] }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../utils/social/friends', () => ({
  listenGameInvites: (uid, cb) => { h.cb = cb; return () => {}; },
  dismissGameInvite: vi.fn(async () => {}),
}));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(), getDoc: vi.fn(async () => ({ exists: () => true, data: () => ({ status: 'waiting' }) })),
}));

const { useGameInvites } = await import('../../hooks/useGameInvites');

const INV = { id: 'i1', game: 'golf', roomCode: 'ABCD', fromName: 'B', createdAt: null };

beforeEach(() => { vi.useFakeTimers(); h.cb = null; h.fresh = []; });
afterEach(() => vi.useRealTimers());

describe('useGameInvites onFresh', () => {
  it('FIRES ON A LISTENER DELIVERY with the valid list, and not on the periodic re-check', async () => {
    const { result } = renderHook(() => useGameInvites('me', (list) => h.fresh.push(list)));
    await act(async () => { h.cb([INV]); });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(h.fresh, 'the listener delivery never reached onFresh').toHaveLength(1);
    expect(h.fresh[0].map(i => i.id)).toEqual(['i1']);
    expect(result.current.map(i => i.id)).toEqual(['i1']);
    await act(async () => { await vi.advanceTimersByTimeAsync(16000); });
    expect(h.fresh, 'the re-check re-announced the same invite').toHaveLength(1);
  });

  it('fires again for the next delivery, with whatever is valid then', async () => {
    renderHook(() => useGameInvites('me', (list) => h.fresh.push(list)));
    await act(async () => { h.cb([INV]); });
    await act(async () => { h.cb([INV, { ...INV, id: 'i2' }]); });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(h.fresh.map(l => l.length)).toEqual([1, 2]);
  });
});
