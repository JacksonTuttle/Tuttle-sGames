/**
 * leftAndIdle.test.jsx — a room stops waiting on people who have gone, and
 * closes itself when nobody is using it.
 *
 * ── TWO REPORTS, AND THE FIRST TWO ARE ONE BUG ──────────────────────────────
 *
 * "If people join Word Hunt and then some people leave, it will still expect
 * them to ready up before starting the next match. So if I start a game with
 * 5 people and play the first round, at the end of the first round one person
 * leaves, we can not start another game til all 5 ready up... but we don't
 * have 5 anymore."
 *
 * "The tallying up the words error is still there. If the tallying up the
 * words is displaying for too long, it will not show everyone's score and
 * only show the one person's score."
 *
 * Both come out of `leaveRoom`, because a member may write `players` only
 * while the phase is `lobby` — and the end of a round is `reveal`. So the
 * leaver stayed on the roster with their ready key deleted (the gate waits on
 * a ghost for ever), AND their entry was deleted out from under a reveal that
 * had already been built from it (every other phone is suddenly missing a
 * NAMED entry, says TALLYING, gives up after the grace and rebuilds from one
 * player).
 *
 * "Can we make it so that if a Word Hunt game is idle for more than 5 minutes
 * to close the room?"
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const h = vi.hoisted(() => ({ room: null, writes: [], deletes: [] }));

vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'pal' } } }));
vi.mock('firebase/firestore', async (io) => ({
  ...(await io()),
  // `doc` is called both ways here: doc(db, 'wordHuntRooms', code) and
  // doc(entriesRef(code), uid), where the first argument is already a ref.
  // A mock that only understood the first produced a path of 'e' and made
  // the assertion below look like a code change.
  doc: (first, ...segs) => ({ path: [first?.path, ...segs].filter(Boolean).join('/') }),
  collection: (_db, ...segs) => ({ path: segs.join('/') }),
  getDoc: async () => ({ exists: () => h.room !== null, data: () => h.room }),
  updateDoc: async (ref, data) => { h.writes.push({ path: ref.path, data }); },
  deleteDoc: async (ref) => { h.deletes.push(ref.path); },
  getDocs: async () => ({ docs: [] }),
  setDoc: async () => {}, onSnapshot: () => () => {},
  serverTimestamp: () => 'NOW', deleteField: () => 'DELETE',
}));
vi.mock('../../../utils/social/setLobbyReady', () => ({ setLobbyReady: async () => true }));
vi.mock('../../../utils/errorLog', () => ({ logClientError: vi.fn() }));

const { leaveRoom } = await import('../../../pages/games/wordHunt/utils/wordHuntRoomStore');
const { allReady, revealReady } = await import('../../../pages/games/wordHunt/utils/wordHuntRoom');
const { useIdleRoomClose, idleState, roomActivityKey, IDLE_CLOSE_MS, IDLE_WARN_MS } =
  await import('../../../hooks/useIdleRoomClose');

const FIVE = ['a', 'b', 'c', 'd', 'e'].map(uid => ({ uid, name: uid.toUpperCase() }));
const roomAt = (phase, over = {}) => ({
  code: 'ABCD', hostUid: 'a', phase, round: 1, players: FIVE,
  ready: {}, loaded: {}, left: {}, ...over,
});

beforeEach(() => { h.writes = []; h.deletes = []; h.room = roomAt('reveal'); });

describe('somebody leaves between rounds', () => {
  it('MARKS THEMSELVES LEFT, which is a write the rules allow in any phase', async () => {
    /**
     * The roster write below it only lands in the lobby. This is the one that
     * reaches the room from a reveal, which is where people actually leave.
     *
     * Sabotage: drop the `left` key from leaveRoom and this fails.
     */
    await leaveRoom('ABCD', 'e', false);
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0].data['left.e'], 'the leaver did not say they had gone').toBe(true);
    expect(h.writes[0].data['ready.e']).toBe('DELETE');
  });

  it('AND THE GATE THEN STOPS WAITING ON THEM', () => {
    /**
     * The report, in one line. The screen filters `players` through `left`,
     * so this is the shape every consumer sees afterwards: four people, four
     * ready, go.
     */
    const left = { e: true };
    const here = FIVE.filter(p => left[p.uid] !== true);
    const ready = { a: true, b: true, c: true, d: true };
    expect(allReady(FIVE, ready), 'the unfiltered roster is the bug').toBe(false);
    expect(allReady(here, ready), 'the room still could not start').toBe(true);
  });

  it('KEEPS THEIR ENTRY WHEN THE ROUND IS BEING REVEALED', async () => {
    /**
     * The second report. The reveal is built from the entries the host NAMED;
     * deleting one of them leaves every other phone missing a named entry
     * that is never coming back — TALLYING, then a rebuild from whatever is
     * left, which is one player playing alone.
     *
     * Sabotage: make the delete unconditional again and this fails.
     */
    h.room = roomAt('reveal');
    await leaveRoom('ABCD', 'e', false);
    expect(h.deletes, 'the reveal lost an entry it was built from').toEqual([]);
  });

  it('and still takes it when the room is NOT revealing', async () => {
    // The other half: a leaver mid-round or in the lobby has no round on
    // record, and leaving their entry behind would put a player who is not
    // there into the next reveal.
    for (const phase of ['lobby', 'loading', 'playing']) {
      h.deletes = [];
      h.room = roomAt(phase);
      await leaveRoom('ABCD', 'e', false);
      expect(h.deletes, phase).toEqual(['wordHuntRooms/ABCD/entries/e']);
    }
  });

  it('AND THE REVEAL STOPS WAITING FOR A NAMED PLAYER WHO HAS GONE', () => {
    /**
     * revealReady has always had this guard — "a named uid no longer in
     * `players` is dropped from the wait" — and it could never fire, because
     * the leaver was never taken off `players`. Filtering by `left` is what
     * finally reaches it.
     */
    const named = ['a', 'e'];
    const entries = [{ uid: 'a' }];           // e's entry never arrived
    expect(revealReady({ revealUids: named, entries, players: FIVE }),
      'the room would say TALLYING for ever').toBe(false);
    const here = FIVE.filter(p => p.uid !== 'e');
    expect(revealReady({ revealUids: named, entries, players: here })).toBe(true);
  });
});

describe('an idle room', () => {
  const START = 1_800_000_000_000;

  it('CLOSES AFTER FIVE MINUTES, and warns for the last one', () => {
    expect(IDLE_CLOSE_MS).toBe(5 * 60 * 1000);
    expect(IDLE_WARN_MS).toBe(60 * 1000);
    const at = (ms) => idleState({ lastActiveAt: START, now: START + ms });
    expect(at(0)).toMatchObject({ warn: false, expired: false });
    expect(at(4 * 60 * 1000 - 1).warn, 'warned before the last minute').toBe(false);
    expect(at(4 * 60 * 1000).warn, 'did not warn with a minute left').toBe(true);
    expect(at(IDLE_CLOSE_MS - 1)).toMatchObject({ warn: true, expired: false, secondsLeft: 1 });
    expect(at(IDLE_CLOSE_MS)).toMatchObject({ expired: true });
  });

  it('says nothing at all with no clock to measure from', () => {
    expect(idleState({ lastActiveAt: null, now: START }))
      .toMatchObject({ warn: false, expired: false, secondsLeft: null });
  });

  it('TREATS READYING UP AS ACTIVITY, which is what a waiting lobby does', () => {
    /**
     * The activity key is the whole definition of "idle", and a lobby where
     * people are pressing buttons is not idle. Sabotage: leave `ready` out of
     * roomActivityKey and a room full of people readying up closes under them.
     */
    const base = roomAt('lobby');
    expect(roomActivityKey({ ...base, ready: { a: true } }))
      .not.toBe(roomActivityKey(base));
    expect(roomActivityKey({ ...base, players: FIVE.slice(1) }))
      .not.toBe(roomActivityKey(base));
    expect(roomActivityKey({ ...base, left: { e: true } }))
      .not.toBe(roomActivityKey(base));
    expect(roomActivityKey({ ...base, phase: 'playing' }))
      .not.toBe(roomActivityKey(base));
    // And the same room twice is the same key, or every snapshot would read
    // as activity and the clock would never run down at all.
    expect(roomActivityKey({ ...base })).toBe(roomActivityKey(base));
  });

  it('ONLY THE HOST COUNTS, and only between rounds', () => {
    /**
     * Only the host may delete a room, so only the host runs the clock —
     * everybody else would warn about something they cannot do. And a round
     * is ninety seconds: counting through one could only close a room that is
     * being played.
     */
    vi.useFakeTimers();
    try {
      const mount = (props) => renderHook(() => useIdleRoomClose(props));
      for (const props of [
        { isHost: false, room: roomAt('lobby'), code: 'ABCD', onClose: vi.fn() },
        { isHost: true, room: roomAt('playing'), code: 'ABCD', onClose: vi.fn() },
        { isHost: true, room: roomAt('loading'), code: 'ABCD', onClose: vi.fn() },
        { isHost: true, room: roomAt('lobby'), code: null, onClose: vi.fn() },
      ]) {
        const { result } = mount(props);
        act(() => { vi.advanceTimersByTime(IDLE_CLOSE_MS + 5000); });
        expect(props.onClose, JSON.stringify({ h: props.isHost, p: props.room?.phase }))
          .not.toHaveBeenCalled();
        expect(result.current.warn).toBe(false);
      }
    } finally { vi.useRealTimers(); }
  });

  it('CLOSES THE ROOM ONCE, not once a second while the delete is in flight', () => {
    /**
     * ── AND THE CALLER IS NOT TRUSTED TO MEMOISE ──────────────────────────
     *
     * The first version of this passed a stable `onClose` and PASSED WITH THE
     * GUARD REMOVED, which made it decoration: once `expired` is true it
     * stays true, so with stable deps the effect never re-runs on its own and
     * nothing was being proved.
     *
     * A fresh `onClose` on every render is the realistic mistake — an inline
     * arrow instead of a useCallback — and that is what the guard is for. The
     * interval keeps ticking through the close's round trip, so without it
     * this is a delete a second for as long as the screen is up.
     *
     * Sabotage: drop `|| closedRef.current` and this fails.
     */
    vi.useFakeTimers();
    try {
      const closes = [];
      const { rerender } = renderHook(
        () => useIdleRoomClose({
          isHost: true, room: roomAt('reveal'), code: 'ABCD',
          onClose: () => closes.push(Date.now()),   // a new identity every render
        }),
      );
      act(() => { vi.advanceTimersByTime(IDLE_CLOSE_MS + 10_000); });
      rerender();
      act(() => { vi.advanceTimersByTime(5_000); });
      expect(closes, 'the room was deleted again on every render').toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });

  it('AND ACTIVITY PUTS THE CLOCK BACK', () => {
    // A room that is being used must never close. The key changing is the
    // signal, and here it is somebody readying up at four and a half minutes.
    vi.useFakeTimers();
    try {
      const onClose = vi.fn();
      const { rerender } = renderHook(
        ({ room }) => useIdleRoomClose({ isHost: true, room, code: 'ABCD', onClose }),
        { initialProps: { room: roomAt('lobby') } },
      );
      act(() => { vi.advanceTimersByTime(4.5 * 60 * 1000); });
      rerender({ room: roomAt('lobby', { ready: { b: true } }) });
      act(() => { vi.advanceTimersByTime(2 * 60 * 1000); });
      expect(onClose, 'a room somebody was using closed under them').not.toHaveBeenCalled();
      act(() => { vi.advanceTimersByTime(4 * 60 * 1000); });
      expect(onClose, 'and then it never closed at all').toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
});
