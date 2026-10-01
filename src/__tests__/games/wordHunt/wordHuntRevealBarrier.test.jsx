/**
 * wordHuntRevealBarrier.test.jsx — the reveal does not start until everyone
 * is on it.
 *
 * "Multiple times when playing with friends, when showing the words. It just
 * won't show the words at times and will skip right to the end." The step is
 * the room's and only the host writes it (wordHuntRevealSync), but the host's
 * timer began the instant the host's OWN screen reached the reveal, and a
 * phone whose round ran a few seconds behind - every phone's 90 seconds runs
 * from its own go signal - arrived to find the room already on its last step.
 *
 * So the reveal gets the barrier the round start has, and each half of it is
 * a case: every phone marks the reveal seen, once; the host holds the first
 * step while anybody who loaded the round has not; it moves the moment they
 * have, giving step one its whole time from then; it moves anyway after the
 * hold runs out; a leaver mid-round is not waited for; and the screen says
 * who it is waiting for. Sabotage: drop the hold and the second case fails;
 * drop the fallback and the fourth; drop the mark and the first.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const h = vi.hoisted(() => ({ room: null, roomCb: null, entries: [], me: 'host', stepWrites: [], seen: [] }));

vi.mock('../../../firebase', () => ({
  db: {}, auth: { get currentUser() { return { uid: h.me, displayName: h.me }; } },
}));
vi.mock('../../../components/PlayerAvatar', () => ({ default: ({ name }) => <span>{name}</span> }));
vi.mock('../../../components/InviteFriendButton', () => ({ default: () => null }));
vi.mock('../../../components/RoomChat', () => ({ default: () => null }));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../../utils/economy/shop', async (io) => ({ ...(await io()), fetchEquipped: async () => ({}) }));
vi.mock('../../../utils/daily/dailyWordHunt', async (io) => ({
  ...(await io()), loadDictionary: async () => new Set(['star', 'rates', 'tears']),
  awardFunRoundCoins: async () => ({ paid: 0, earnedToday: 0, status: 'none' }),
}));
vi.mock('../../../utils/sound', async (io) => ({
  ...(await io()), playCardPlaceSound: vi.fn(), playBJWinSound: vi.fn(),
  playCountdownTick: vi.fn(), playRoundEndSound: vi.fn(),
}));
vi.mock('../../../pages/games/wordHunt/utils/wordHuntRoomStore', async (io) => ({
  ...(await io()),
  recordRoundWins: vi.fn(),
  listenRoom: (code, cb) => { h.roomCb = cb; cb(h.room); return () => {}; },
  listenEntries: (code, cb) => { cb(h.entries); return () => {}; },
  markLoaded: vi.fn(), fireGo: vi.fn(), setReady: vi.fn(), markRoundEnded: vi.fn(),
  revealRoom: vi.fn(), closeRoom: vi.fn(), beginRound: vi.fn(), leaveRoom: vi.fn(),
  setRevealStep: vi.fn((code, step) => { h.stepWrites.push(step); return Promise.resolve(); }),
  markRevealSeen: vi.fn((code, uid) => { h.seen.push(uid); return Promise.resolve(); }),
}));
vi.mock('react-router-dom', async (io) => ({ ...(await io()), useNavigate: () => () => {} }));

const { default: Friends } = await import('../../../pages/games/wordHunt/WordHuntFriendsGame');
const { REVEAL_HOLD_MS } = await import('../../../pages/games/wordHunt/utils/wordHuntRoom');

// Three players; STAR found by all (a shared step), then a step each, then
// the winner: five steps, so step 0 is the shared word.
const ENTRIES = [
  { uid: 'host', round: 1, done: true, words: ['STAR', 'RATES'] },
  { uid: 'pal', round: 1, done: true, words: ['STAR', 'TEARS'] },
  { uid: 'kid', round: 1, done: true, words: ['STAR'] },
];
const PLAYERS = [{ uid: 'host', name: 'Host' }, { uid: 'pal', name: 'Pal' }, { uid: 'kid', name: 'Kid' }];
const T0 = new Date('2026-09-17T03:00:00Z').getTime();
const reveal = (over = {}) => ({
  code: 'ABCD', hostUid: 'host', phase: 'reveal', round: 1, players: PLAYERS,
  ready: {}, loaded: { host: true, pal: true, kid: true }, boardSeed: 'seed',
  revealUids: ['host', 'pal', 'kid'], revealStep: 0, endedAt: T0, revealSeen: {},
  ...over,
});

const mount = async () => {
  const out = render(
    <MemoryRouter initialEntries={['/word-hunt/friends/lobby/ABCD']}>
      <Routes><Route path="/word-hunt/friends/lobby/:code" element={<Friends />} /></Routes>
    </MemoryRouter>,
  );
  await act(async () => {});
  return out;
};
const tick = async (ms) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

beforeEach(() => {
  vi.useFakeTimers({ now: T0, shouldAdvanceTime: true });
  h.stepWrites.length = 0; h.seen.length = 0; h.entries = ENTRIES; h.me = 'host';
});
afterEach(() => vi.useRealTimers());

describe('the reveal waits for everyone to arrive', () => {
  it('EVERY PHONE MARKS THE REVEAL SEEN, once, the host included', async () => {
    h.me = 'pal';
    h.room = reveal();
    await mount();
    expect(h.seen).toEqual(['pal']);
    // The echo of its own write does not write it again.
    await act(async () => { h.roomCb(reveal({ revealSeen: { pal: true } })); });
    await act(async () => { h.roomCb(reveal({ revealSeen: { pal: true, host: true } })); });
    expect(h.seen).toEqual(['pal']);
    h.me = 'host'; h.seen.length = 0;
    h.room = reveal();
    await mount();
    expect(h.seen).toEqual(['host']);
  });

  it('THE HOST HOLDS THE FIRST STEP while somebody who loaded the round is not here', async () => {
    h.room = reveal({ revealSeen: { host: true, pal: true } });   // kid is still finishing
    const { container } = await mount();
    expect(container.textContent).toMatch(/Everyone found/);
    await tick(5000);
    expect(h.stepWrites, 'the reveal moved on without Kid').toEqual([]);
    expect(container.textContent).toMatch(/Waiting for Kid/);
  });

  it('MOVES ON THE MOMENT THEY ARRIVE, and step one gets its whole time from then', async () => {
    h.room = reveal({ revealSeen: { host: true, pal: true } });
    const { container } = await mount();
    await tick(4000);
    expect(h.stepWrites).toEqual([]);
    await act(async () => { h.roomCb(reveal({ revealSeen: { host: true, pal: true, kid: true } })); });
    expect(container.textContent).not.toMatch(/Waiting for/);
    // A shared step is 1400ms. Not yet...
    await tick(1000);
    expect(h.stepWrites, 'step one was cut short for the last to arrive').toEqual([]);
    await tick(900);
    expect(h.stepWrites).toEqual([1]);
  });

  it('GIVES UP AFTER THE HOLD, so one phone that never arrives cannot hold everybody', async () => {
    h.room = reveal({ revealSeen: { host: true, pal: true } });
    await mount();
    await tick(REVEAL_HOLD_MS - 500);
    expect(h.stepWrites).toEqual([]);
    // The hold ends at endedAt + 8s; then step one runs its own 1400ms. Two
    // advances, because under fake timers the state update the hold timer
    // makes is flushed when the act ends, not mid-advance as in a browser.
    await tick(600);
    expect(h.stepWrites, "the hold ending advanced the step by itself").toEqual([]);
    await tick(1400 + 300);
    expect(h.stepWrites).toEqual([1]);
  });

  it('DOES NOT WAIT FOR A PLAYER WHO LEFT MID-ROUND - their loaded key is gone', async () => {
    h.room = reveal({ loaded: { host: true, pal: true }, revealSeen: { host: true, pal: true } });
    const { container } = await mount();
    expect(container.textContent).not.toMatch(/Waiting for/);
    await tick(1500);
    expect(h.stepWrites).toEqual([1]);
  });

  it('A PHONE THAT IS NOT THE HOST SHOWS THE WAIT TOO, and never itself', async () => {
    h.me = 'pal';
    h.room = reveal({ revealSeen: { host: true } });   // pal's own mark is in flight; kid missing
    const { container } = await mount();
    expect(container.textContent).toMatch(/Waiting for Kid/);
    expect(container.querySelector('.wh-reveal-wait').textContent).not.toMatch(/Pal/);
    await tick(5000);
    expect(h.stepWrites, 'a non-host phone advanced the reveal').toEqual([]);
  });

  it('SAYS NOTHING ONCE THE REVEAL HAS MOVED ON, even if a name is still missing', async () => {
    h.room = reveal({ revealStep: 2, revealSeen: { host: true, pal: true } });
    const { container } = await mount();
    expect(container.textContent).not.toMatch(/Waiting for/);
  });
});
