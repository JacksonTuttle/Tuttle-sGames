/**
 * wordHuntRevealSync.test.jsx — the reveal is the room's, not each phone's.
 *
 * "On some people's screens it will show them the words and other times it
 * will just skip to the end and then go back through the words. I want it to
 * be relived all at the same time for everyone."
 *
 * Three things make that true, and each is a case here: every phone renders
 * the step the ROOM says (not a counter of its own); only the HOST's timer
 * writes the next step; and a phone still missing one of the named entries
 * shows "tallying" rather than a shorter list. Sabotage: give every phone
 * back its own timer and the non-host case fails; index from local state and
 * the first case fails.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const h = vi.hoisted(() => ({ room: null, entries: [], me: 'host', stepWrites: [] }));

vi.mock('../../../firebase', () => ({
  db: {}, auth: { get currentUser() { return { uid: h.me, displayName: h.me }; } },
}));
vi.mock('../../../components/PlayerAvatar', () => ({ default: ({ name }) => <span>{name}</span> }));
vi.mock('../../../components/InviteFriendButton', () => ({ default: () => null }));
vi.mock('../../../components/RoomChat', () => ({ default: () => null }));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../../utils/economy/shop', async (io) => ({ ...(await io()), fetchEquipped: async () => ({}) }));
vi.mock('../../../utils/daily/dailyWordHunt', async (io) => ({
  ...(await io()), loadDictionary: async () => new Set(['RATES', 'STAR', 'TEARS']),
}));
vi.mock('../../../utils/sound', async (io) => ({
  ...(await io()), playCardPlaceSound: vi.fn(), playBJWinSound: vi.fn(),
  playCountdownTick: vi.fn(), playRoundEndSound: vi.fn(),
}));
vi.mock('../../../pages/games/wordHunt/utils/wordHuntRoomStore', async (io) => ({
  ...(await io()),
  listenRoom: (code, cb) => { cb(h.room); return () => {}; },
  listenEntries: (code, cb) => { cb(h.entries); return () => {}; },
  markLoaded: vi.fn(), fireGo: vi.fn(), setReady: vi.fn(), markRoundEnded: vi.fn(),
  revealRoom: vi.fn(), closeRoom: vi.fn(), beginRound: vi.fn(), leaveRoom: vi.fn(),
  setRevealStep: vi.fn((code, step) => { h.stepWrites.push(step); return Promise.resolve(); }),
}));
vi.mock('react-router-dom', async (io) => ({ ...(await io()), useNavigate: () => () => {} }));

const { default: Friends } = await import('../../../pages/games/wordHunt/WordHuntFriendsGame');

// Two players; "STAR" found by both (a shared step), "RATES" by the host only
// and "TEARS" by the pal only (a player step each), then the winner.
const ENTRIES = [
  { uid: 'host', round: 1, done: true, words: ['STAR', 'RATES'] },
  { uid: 'pal', round: 1, done: true, words: ['STAR', 'TEARS'] },
];
const REVEAL = {
  code: 'ABCD', hostUid: 'host', phase: 'reveal', round: 1,
  players: [{ uid: 'host', name: 'Host' }, { uid: 'pal', name: 'Pal' }],
  ready: {}, loaded: {}, boardSeed: 'seed', revealUids: ['host', 'pal'], revealStep: 0,
};

const mount = async () => {
  const out = render(
    <MemoryRouter initialEntries={['/word-hunt/friends/lobby/ABCD']}>
      <Routes><Route path="/word-hunt/friends/lobby/:code" element={<Friends />} /></Routes>
    </MemoryRouter>,
  );
  await act(async () => {});
  return out;
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  h.stepWrites.length = 0; h.entries = ENTRIES; h.me = 'host';
});
afterEach(() => vi.useRealTimers());

describe('the reveal step comes from the room', () => {
  it('RENDERS THE STEP THE ROOM SAYS, on a phone that is not the host', async () => {
    h.me = 'pal';
    h.room = { ...REVEAL, revealStep: 1 };
    const { container } = await mount();
    // Step 0 is the shared word; step 1 is the first player's own words.
    expect(container.textContent).not.toMatch(/Everyone found/);
    expect(container.textContent).toMatch(/RATES|TEARS/);
  });

  it('A PHONE THAT IS NOT THE HOST WRITES NOTHING, however long it waits', async () => {
    h.me = 'pal';
    h.room = { ...REVEAL, revealStep: 0 };
    await mount();
    await act(async () => { vi.advanceTimersByTime(10000); });
    expect(h.stepWrites, 'a non-host phone advanced the reveal on its own').toEqual([]);
  });

  it('THE HOST WRITES THE NEXT STEP TO THE ROOM when the step\'s time is up', async () => {
    h.me = 'host';
    h.room = { ...REVEAL, revealStep: 0 };
    await mount();
    await act(async () => { vi.advanceTimersByTime(1500); });
    expect(h.stepWrites).toEqual([1]);
  });

  it('SAYS "TALLYING" while a named entry has not arrived, instead of a shorter list', async () => {
    h.me = 'pal';
    h.entries = [ENTRIES[0]];              // the pal's own entry has not echoed back yet
    h.room = { ...REVEAL, revealStep: 0 };
    const { container } = await mount();
    expect(container.textContent).toMatch(/Tallying/);
    expect(container.textContent).not.toMatch(/Everyone found/);
  });
});
