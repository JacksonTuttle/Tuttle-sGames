/**
 * readyUpTwice.test.jsx — one tap readies you up, and a second one while it is
 * still going does not take it back.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "When playing Word Hunt, anyone that joins the host tends to having to ready
 * up twice for them actually to be ready on the host's screen."
 *
 * ── WHAT IT IS NOT, EACH RULED OUT BY MEASUREMENT ───────────────────────────
 *
 * Not the rules: every ready write the lobbies send is allowed, proved against
 * the emulator (firestoreRules.test.js, 'readying up').
 *
 * Not the write path: the real client code — createRoom, joinRoomByCode,
 * setReady — was run against the emulator as two separate clients, including
 * with the join and the ready racing each other, and one press lands every
 * time.
 *
 * Not the host's rendering: the lobby was mounted as the host and handed a
 * snapshot in which the joiner readies, and the roster pill and the Start
 * button both follow it.
 *
 * ── WHAT IT IS ──────────────────────────────────────────────────────────────
 *
 * THE BUTTON IS A TOGGLE, AND FIRESTORE ECHOES A WRITE LOCALLY BEFORE IT
 * SENDS IT. So the sequence a player actually performs is:
 *
 *   1. tap — the write goes out, and the local echo turns this phone's button
 *      over within a frame
 *   2. the HOST's screen has not moved yet, because that is a round trip away
 *   3. tap again, meaning "did that work?" — and the handler reads the echoed
 *      `true` and writes FALSE
 *   4. tap a third time, which finally sticks
 *
 * From the chair that is "I have to ready up twice". In the document it is
 * ready, un-ready, ready. It lands on JOINERS because they are the ones
 * watching the host's screen and waiting to be let into the round.
 *
 * The fix is that a press while one is already in flight does nothing — it
 * cannot be "queue the opposite", which is the bug. Deliberately un-readying
 * still works, because the guard lifts the moment the write lands.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const h = vi.hoisted(() => ({ room: null, cb: null, calls: [], latency: 0 }));

vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'pal', displayName: 'Pal' } },
}));
vi.mock('../../../components/PlayerAvatar', () => ({ default: ({ name }) => <span>{name}</span> }));
vi.mock('../../../components/InviteFriendButton', () => ({ default: () => null }));
vi.mock('../../../components/RoomChat', () => ({ default: () => null }));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../../utils/economy/shop', async (io) => ({ ...(await io()), fetchEquipped: async () => ({}) }));
vi.mock('../../../utils/daily/dailyWordHunt', async (io) => ({
  ...(await io()), loadDictionary: async () => new Set(['RATES']),
}));
vi.mock('../../../utils/sound', async (io) => ({
  ...(await io()), playCardPlaceSound: vi.fn(), playBJWinSound: vi.fn(),
  playCountdownTick: vi.fn(), playRoundEndSound: vi.fn(),
}));
vi.mock('../../../pages/games/wordHunt/utils/wordHuntRoomStore', async (io) => ({
  ...(await io()),
  listenRoom: (code, cb) => { h.cb = cb; cb(h.room, false); return () => {}; },
  listenEntries: (code, cb) => { cb([]); return () => {}; },
  markLoaded: vi.fn(), markRevealSeen: vi.fn(), fireGo: vi.fn(),
  markRoundEnded: vi.fn(), revealRoom: vi.fn(), closeRoom: vi.fn(),
  beginRound: vi.fn(), leaveRoom: vi.fn(), nextRound: vi.fn(),
}));

/**
 * The write, with the behaviour that makes this bug possible: Firestore
 * applies a mutation to the LOCAL CACHE at once and fires the listener with
 * `hasPendingWrites`, so this phone sees itself ready a frame after the tap
 * and long before the server — or the host — knows anything. A stub that
 * simply resolved would hide the whole fault.
 */
vi.mock('../../../utils/social/setLobbyReady', () => ({
  setLobbyReady: async (coll, id, uid, ready) => {
    h.calls.push({ uid, ready });
    h.room = { ...h.room, ready: { ...h.room.ready, [uid]: ready } };
    h.cb?.(h.room, true);                                   // the local echo
    await new Promise(r => setTimeout(r, h.latency));
    h.cb?.(h.room, false);                                  // acknowledged
    return true;
  },
}));
vi.mock('react-router-dom', async (io) => ({ ...(await io()), useNavigate: () => () => {} }));

const { default: Friends } = await import('../../../pages/games/wordHunt/WordHuntFriendsGame');

const mount = async () => {
  const out = render(
    <MemoryRouter initialEntries={['/word-hunt/friends/lobby/ABCD']}>
      <Routes><Route path="/word-hunt/friends/lobby/:code" element={<Friends />} /></Routes>
    </MemoryRouter>,
  );
  await act(async () => {});
  return out;
};
/** By class, not by its words — the label is one of the things that changes. */
const readyBtn = (c) => c.querySelector('.wh-ready-btn');
const tap = async (c) => { await act(async () => { fireEvent.click(readyBtn(c)); await Promise.resolve(); }); };
const settle = async () => { await act(async () => { await new Promise(r => setTimeout(r, 500)); }); };

beforeEach(() => {
  h.calls = [];
  h.latency = 300;
  h.room = {
    code: 'ABCD', hostUid: 'host', phase: 'lobby', round: 1,
    players: [{ uid: 'host', name: 'Host' }, { uid: 'pal', name: 'Pal' }],
    ready: { host: true }, loaded: {},
  };
});

describe('a joiner readying up', () => {
  it('IS READY AFTER ONE TAP', async () => {
    // The control. Every case below is about a second tap, and all of them
    // would pass against a button that did nothing at all.
    const { container } = await mount();
    await tap(container);
    await settle();
    expect(h.calls).toEqual([{ uid: 'pal', ready: true }]);
    expect(h.room.ready.pal).toBe(true);
  });

  it('IS STILL READY AFTER A SECOND TAP MADE WHILE THE FIRST IS IN FLIGHT', async () => {
    /**
     * The report. Tap, see nothing move on the host's screen because that is
     * a round trip away, tap again — and without the guard the handler reads
     * the LOCAL ECHO of the first write and sends the opposite.
     *
     * Sabotage: drop `inFlight` from useRoomReady and this fails with
     * `ready: false` in the room and a second call carrying `false`.
     */
    const { container } = await mount();
    await tap(container);
    await tap(container);
    await settle();
    expect(h.calls, 'the second tap sent the opposite of the first')
      .toEqual([{ uid: 'pal', ready: true }]);
    expect(h.room.ready.pal, 'two taps left the player NOT ready').toBe(true);
  });

  it('SAYS SAVING WHILE IT IS IN FLIGHT, which is the honest label', async () => {
    // The echo makes this phone's copy say ready immediately. Showing the
    // finished state for it is what made the second tap feel necessary.
    const { container } = await mount();
    await tap(container);
    expect(readyBtn(container).textContent).toBe('Saving…');
    await settle();
    expect(readyBtn(container).textContent).toBe("✓ You're ready");
  });

  it('AND CAN STILL UN-READY DELIBERATELY, once the first press has landed', async () => {
    /**
     * The half that keeps the guard honest. It must hold a press only while
     * one is on its way — a guard that outlived the write would be a player
     * who readied up by accident and cannot take it back, which is worse than
     * the bug.
     */
    const { container } = await mount();
    await tap(container);
    await settle();
    await tap(container);
    await settle();
    expect(h.calls).toEqual([{ uid: 'pal', ready: true }, { uid: 'pal', ready: false }]);
    expect(h.room.ready.pal).toBe(false);
  });

  it('and a tap that fails does not leave the button deaf', async () => {
    // The guard is released in a `finally`. Without that, one refused write
    // would mean the player could never ready up again without reloading.
    const { container } = await mount();
    await tap(container);
    await settle();
    await tap(container);
    await settle();
    await tap(container);
    await settle();
    expect(h.calls, 'the button stopped responding').toHaveLength(3);
  });
});
