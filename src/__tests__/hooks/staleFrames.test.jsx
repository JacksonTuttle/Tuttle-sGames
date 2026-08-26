/**
 * staleFrames.test.jsx — nothing on screen ever belongs to the previous user.
 *
 * ── THE SHAPE OF THE BUG ────────────────────────────────────────────────────
 *
 * Three hooks stream per-account data and each one used to clear itself like
 * this:
 *
 *   useEffect(() => {
 *     if (!uid) { setThings([]); return; }        // <- a frame too late
 *     return listen(uid, setThings);
 *   }, [uid]);
 *
 * An effect runs AFTER the render it reacts to. So when `uid` changes, the
 * order is: React renders with the new uid and the OLD data, paints that, and
 * only then does the effect clear it. For one frame the app is showing one
 * person's friends, invites or win streaks under another person's name.
 *
 * On a sign-out that is a privacy leak. On an account switch it is worse than
 * a leak, because HomePage pops a toast for anything new in the invite list —
 * so the incoming account could be told "so-and-so invited you to Blackjack"
 * about an invite that was never theirs.
 *
 * The fix is to stop syncing and start deriving: the data carries the uid it
 * was fetched for, and reads as empty until those agree. Nothing has to RUN
 * for that to be true, so there is no frame in which it is false.
 *
 * ── WHY THESE TESTS RECORD EVERY RENDER ─────────────────────────────────────
 *
 * This is the part worth reading before editing them.
 *
 * The obvious test — rerender with a new uid, then assert the result is empty
 * — PASSES WITH THE FIX REMOVED, and passing is all it would ever do.
 * Testing Library wraps a rerender in act(), which flushes effects before the
 * assertion runs, so by the time the test looks, the old code has already
 * caught up. The test would be measuring the state after the bad frame instead
 * of the bad frame.
 *
 * The bad frame is the whole bug. So these tests capture what the hook returned
 * on EVERY render, paired with the uid it was asked about, and assert that no
 * such pair ever disagreed. That is the property, stated directly, and it fails
 * on the old code because the old code's first render is exactly the pair it
 * forbids.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));

const h = vi.hoisted(() => ({ friends: {}, incoming: {}, outgoing: {}, invites: {}, streaks: {} }));

vi.mock('../../utils/social/friends', () => ({
  listenFriendUids: (uid, cb) => { cb(h.friends[uid] || []); return () => {}; },
  listenIncomingRequests: (uid, cb) => { cb(h.incoming[uid] || []); return () => {}; },
  listenOutgoingRequests: (uid, cb) => { cb(h.outgoing[uid] || []); return () => {}; },
  listenGameInvites: (uid, cb) => { cb(h.invites[uid] || []); return () => {}; },
  dismissGameInvite: () => Promise.resolve(),
}));
vi.mock('../../utils/winStreak', () => ({
  fetchWinStreak: (uid) => Promise.resolve(h.streaks[uid] ?? 0),
}));
// useGameInvites verifies each invite's room before showing it. Every room is
// still open here, so nothing is filtered and the list under test is the list
// the listener produced.
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  getDoc: () => Promise.resolve({ exists: () => true, data: () => ({ status: 'waiting' }) }),
}));

import { useFriendStatus } from '../../hooks/useFriendStatus';
import { useGameInvites } from '../../hooks/useGameInvites';
import { useWinStreaks } from '../../hooks/useWinStreaks';

/**
 * Renders a hook while writing down every (key, result) pair it produced.
 *
 * `read` turns a result into something comparable — usually a list of ids — so
 * a mismatch reads as "while asking about b, it answered with a's things".
 */
function recordRenders(hook, read, firstKey) {
  const seen = [];
  const { rerender } = renderHook(({ key }) => {
    const value = hook(key);
    seen.push({ key, got: read(value) });
    return value;
  }, { initialProps: { key: firstKey } });
  return { seen, rerender };
}

/** Every recorded frame where the answer belonged to somebody else. */
function wrongFrames(seen, owns) {
  return seen
    .filter(({ key, got }) => got.some(item => !owns(key, item)))
    .map(({ key, got }) => `asked about "${key}", answered with [${got.join(', ')}]`);
}

beforeEach(() => {
  h.friends = { a: ['a-pal-1', 'a-pal-2'], b: ['b-pal-1'] };
  h.incoming = { a: [{ fromUid: 'a-req' }], b: [{ fromUid: 'b-req' }] };
  h.outgoing = { a: [], b: [] };
  h.invites = {
    a: [{ id: 'a-inv', game: 'blackjack', roomCode: 'AAAA', createdAt: null }],
    b: [{ id: 'b-inv', game: 'blackjack', roomCode: 'BBBB', createdAt: null }],
  };
  h.streaks = { 'a-pal-1': 4, 'b-pal-1': 7 };
});

/** Things belonging to account `key` are the ones prefixed with it. */
const ownedBy = (key, item) => String(item).startsWith(`${key}-`);

describe('useFriendStatus', () => {
  it('NEVER ANSWERS FOR THE PREVIOUS ACCOUNT while switching to another', async () => {
    const { seen, rerender } = recordRenders(
      useFriendStatus, v => [...v.friendUids, ...v.pendingUids], 'a',
    );
    await act(async () => { rerender({ key: 'b' }); });
    expect(seen.length, 'nothing was recorded — the capture is broken')
      .toBeGreaterThan(1);
    expect(wrongFrames(seen, ownedBy)).toEqual([]);
  });

  it('IS EMPTY THE INSTANT THE USER SIGNS OUT, not a frame later', async () => {
    const { seen, rerender } = recordRenders(
      useFriendStatus, v => [...v.friendUids, ...v.pendingUids], 'a',
    );
    await act(async () => { rerender({ key: null }); });
    // Signed out owns nothing at all, so any answer after the switch is wrong.
    expect(wrongFrames(seen, (key, item) => key !== null && ownedBy(key, item))).toEqual([]);
  });

  it('still reports the friends and requests it is asked for', async () => {
    // The guard against "fixing" this by returning empty for ever.
    const { result } = renderHook(() => useFriendStatus('a'));
    await act(async () => {});
    expect(result.current.friendUids).toEqual(['a-pal-1', 'a-pal-2']);
    expect([...result.current.pendingUids]).toEqual(['a-req']);
  });
});

describe('useGameInvites', () => {
  it('NEVER OFFERS THE PREVIOUS ACCOUNT\'S INVITES to whoever signs in next', async () => {
    const { seen, rerender } = recordRenders(
      useGameInvites, list => list.map(i => i.id), 'a',
    );
    await act(async () => { rerender({ key: 'b' }); });
    expect(seen.length).toBeGreaterThan(1);
    expect(wrongFrames(seen, ownedBy)).toEqual([]);
  });

  it('still reports the invites it is asked for', async () => {
    const { result } = renderHook(() => useGameInvites('a'));
    await act(async () => {});
    expect(result.current.map(i => i.id)).toEqual(['a-inv']);
  });
});

describe('useWinStreaks', () => {
  it('NEVER BADGES A NEW PLAYER WITH THE LAST ONE\'S STREAK', async () => {
    // The lobby draws a 🔥 next to anyone on a run. When somebody sat down, the
    // map still keyed the seat that had left, and for a frame the badge landed
    // on the wrong person.
    const { seen, rerender } = recordRenders(
      players => useWinStreaks(players), map => Object.keys(map),
      [{ uid: 'a-pal-1' }],
    );
    await act(async () => { rerender({ key: [{ uid: 'b-pal-1' }] }); });
    expect(seen.length).toBeGreaterThan(1);
    expect(wrongFrames(seen, (players, uid) => players.some(p => p.uid === uid))).toEqual([]);
  });

  it('still reports the streaks it is asked for', async () => {
    const { result } = renderHook(() => useWinStreaks([{ uid: 'a-pal-1' }]));
    await act(async () => {});
    expect(result.current).toEqual({ 'a-pal-1': 4 });
  });
});
