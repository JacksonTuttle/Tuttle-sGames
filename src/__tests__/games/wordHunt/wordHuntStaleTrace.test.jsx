/**
 * wordHuntStaleTrace.test.jsx — a new round deals with no trace on it.
 *
 * "When I started a new game this line was already there, I believe it is
 * from the previous game." A finger still on the grid when the clock hit
 * zero never sends its pointer-up: the grid unmounts for the reveal, so the
 * trace hook keeps the half-drawn path (dragging still true, two tiles
 * lit), and the next round's grid mounts with it already on the board. The
 * round-start effect now resets the trace as it opens the round. This uses
 * the REAL hook and real pointer events against a grid given a size, so the
 * path is built the way a thumb builds it. Sabotage: drop the reset from
 * `open()` and the first case fails.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const h = vi.hoisted(() => ({ room: null, roomCb: null }));

vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'host', displayName: 'Host' } } }));
vi.mock('../../../components/PlayerAvatar', () => ({ default: ({ name }) => <span>{name}</span> }));
vi.mock('../../../components/InviteFriendButton', () => ({ default: () => null }));
vi.mock('../../../components/RoomChat', () => ({ default: () => null }));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../../utils/economy/shop', async (io) => ({ ...(await io()), fetchEquipped: async () => ({}) }));
vi.mock('../../../utils/daily/dailyWordHunt', async (io) => ({ ...(await io()), loadDictionary: async () => new Set(['STAR']) }));
vi.mock('../../../utils/sound', async (io) => ({
  ...(await io()), playCardPlaceSound: vi.fn(), playBJWinSound: vi.fn(), playCountdownTick: vi.fn(), playRoundEndSound: vi.fn(),
}));
vi.mock('../../../pages/games/wordHunt/utils/wordHuntRoomStore', async (io) => ({
  ...(await io()),
  listenRoom: (code, cb) => { h.roomCb = cb; cb(h.room); return () => {}; },
  listenEntries: (code, cb) => { cb([]); return () => {}; },
  markLoaded: vi.fn(), markRevealSeen: vi.fn(), fireGo: vi.fn(), setReady: vi.fn(), markRoundEnded: vi.fn(),
  revealRoom: vi.fn(), closeRoom: vi.fn(), beginRound: vi.fn(), leaveRoom: vi.fn(),
  setRevealStep: vi.fn(), recordRoundWins: vi.fn(), submitEntry: vi.fn(async () => {}),
}));
vi.mock('react-router-dom', async (io) => ({ ...(await io()), useNavigate: () => () => {} }));

const { default: Friends } = await import('../../../pages/games/wordHunt/WordHuntFriendsGame');

const BASE = {
  code: 'ABCD', hostUid: 'host', players: [{ uid: 'host', name: 'Host' }, { uid: 'pal', name: 'Pal' }],
  ready: {}, loaded: {}, boardSeed: 'seed', revealUids: [], revealStep: 0,
};
const playing = (round) => ({ ...BASE, phase: 'playing', round, startAt: round });

const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const deliver = (room) => act(async () => { h.room = room; h.roomCb(room); });
const grid = (c) => c.querySelector('.wh-grid');
const lit = (c) => c.querySelectorAll('.wh-tile.selected').length;

/** A 400x400 grid at the origin, so a point maps to a tile without a layout engine. */
const size = (el) => { el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 400, right: 400, bottom: 400 }); };

const mount = async () => {
  const out = render(
    <MemoryRouter initialEntries={['/word-hunt/friends/lobby/ABCD']}>
      <Routes><Route path="/word-hunt/friends/lobby/:code" element={<Friends />} /></Routes>
    </MemoryRouter>,
  );
  await act(async () => {});
  return out;
};

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); h.room = playing(1); h.roomCb = null; });
afterEach(() => vi.useRealTimers());

describe('a trace left mid-drag when the round ends', () => {
  it('IS NOT ON THE BOARD WHEN THE NEXT ROUND DEALS', async () => {
    const { container } = await mount();
    await tick(3500);                                     // the 3-2-1 of round 1
    expect(grid(container), 'round 1 never dealt').toBeTruthy();
    size(grid(container));
    // Two tiles under the thumb, and the thumb still down.
    fireEvent.pointerDown(grid(container), { clientX: 50, clientY: 50, pointerId: 1 });
    fireEvent.pointerMove(grid(container), { clientX: 150, clientY: 50, pointerId: 1 });
    expect(lit(container), 'the drag did not light the tiles').toBe(2);
    // The clock runs out with the finger down: the room reveals, the grid goes.
    await deliver({ ...BASE, phase: 'reveal', round: 1, endedAt: Date.now() });
    expect(grid(container)).toBeNull();
    // The host deals the next round.
    await deliver({ ...BASE, phase: 'loading', round: 2 });
    await deliver(playing(2));
    await tick(3500);
    expect(grid(container), 'round 2 never dealt').toBeTruthy();
    expect(lit(container), "last round's trace is on the new board").toBe(0);
    expect(grid(container).querySelector('polyline'), "last round's line is drawn on the new board").toBeNull();
  });

  it('and the first drag of the new round starts from nothing', async () => {
    const { container } = await mount();
    await tick(3500);
    size(grid(container));
    fireEvent.pointerDown(grid(container), { clientX: 50, clientY: 50, pointerId: 1 });
    fireEvent.pointerMove(grid(container), { clientX: 150, clientY: 50, pointerId: 1 });
    await deliver({ ...BASE, phase: 'reveal', round: 1, endedAt: Date.now() });
    await deliver({ ...BASE, phase: 'loading', round: 2 });
    await deliver(playing(2));
    await tick(3500);
    size(grid(container));
    // A move with no new down must not extend the dead drag.
    fireEvent.pointerMove(grid(container), { clientX: 250, clientY: 50, pointerId: 1 });
    expect(lit(container), 'a dead drag carried on into the new round').toBe(0);
    fireEvent.pointerDown(grid(container), { clientX: 350, clientY: 350, pointerId: 2 });
    expect(lit(container)).toBe(1);
  });
});
