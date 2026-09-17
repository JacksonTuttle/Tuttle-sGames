/**
 * wordHuntFriendsCoins.test.jsx — a friends round pays, once, at the buzzer,
 * through the for-fun ledger, and the reveal says what it paid.
 *
 * "When playing against friends in word hunt, make it so that you can also
 * earn coins that way too." A room paid nothing for its first months on
 * purpose (see wordHuntRoomStore.js); it pays now through awardFunRoundCoins,
 * which is the Play for Fun write under the Play for Fun daily cap, so the
 * rules needed nothing new. What has to stay true, and each is a case:
 *
 *   - the buzzer pays THIS phone's own tally, with the friends flag, so the
 *     coin log can tell a room round from a solo one;
 *   - once per round, however long the phone sits past zero, and again on
 *     the next round;
 *   - the reveal shows the coins, the guest pitch, the cap, or the refusal,
 *     depending on what the helper said.
 *
 * Sabotage: drop the award call and the first case fails; drop the
 * submittedRef guard around it and the once-per-round case fails; drop the
 * roundPay line from the reveal and every reveal case fails.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const h = vi.hoisted(() => ({
  room: null, roomCb: null, entries: [], me: 'host', guest: false,
  awards: [], result: { paid: 8, earnedToday: 8, status: 'paid' },
}));

vi.mock('../../../firebase', () => ({
  db: {},
  auth: { get currentUser() { return { uid: h.me, displayName: h.me, isAnonymous: h.guest }; } },
}));
vi.mock('../../../components/PlayerAvatar', () => ({ default: ({ name }) => <span>{name}</span> }));
vi.mock('../../../components/InviteFriendButton', () => ({ default: () => null }));
vi.mock('../../../components/RoomChat', () => ({ default: () => null }));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../../utils/economy/shop', async (io) => ({ ...(await io()), fetchEquipped: async () => ({}) }));
vi.mock('../../../utils/daily/dailyWordHunt', async (io) => ({
  ...(await io()),
  loadDictionary: async () => new Set(['STAR']),
  awardFunRoundCoins: vi.fn(async (...args) => { h.awards.push(args); return h.result; }),
}));
vi.mock('../../../utils/sound', async (io) => ({
  ...(await io()), playCardPlaceSound: vi.fn(), playBJWinSound: vi.fn(),
  playCountdownTick: vi.fn(), playRoundEndSound: vi.fn(),
}));
vi.mock('../../../pages/games/wordHunt/utils/wordHuntRoomStore', async (io) => ({
  ...(await io()),
  listenRoom: (code, cb) => { h.roomCb = cb; cb(h.room); return () => {}; },
  listenEntries: (code, cb) => { cb(h.entries); return () => {}; },
  markLoaded: vi.fn(), fireGo: vi.fn(), setReady: vi.fn(), markRoundEnded: vi.fn(),
  revealRoom: vi.fn(), closeRoom: vi.fn(), beginRound: vi.fn(), leaveRoom: vi.fn(),
  submitEntry: vi.fn(async () => {}), setRevealStep: vi.fn(async () => {}),
}));
vi.mock('react-router-dom', async (io) => ({ ...(await io()), useNavigate: () => () => {} }));

const { default: Friends } = await import('../../../pages/games/wordHunt/WordHuntFriendsGame');
const { WORD_HUNT_SECONDS } = await import('../../../pages/games/wordHunt/utils/gameLogic');

const PLAYERS = [{ uid: 'host', name: 'Host' }, { uid: 'pal', name: 'Pal' }];
const playing = (round = 1) => ({
  code: 'ABCD', hostUid: 'host', phase: 'playing', round, players: PLAYERS,
  ready: {}, loaded: {}, boardSeed: `seed${round}`, go: `go${round}`,
});
const reveal = (round = 1) => ({
  ...playing(round), phase: 'reveal', revealUids: ['host', 'pal'], revealStep: 3, endedAt: Date.now(),
});
const ENTRIES = [
  { uid: 'host', round: 1, done: true, words: ['STAR'] },
  { uid: 'pal', round: 1, done: true, words: ['STAR'] },
];

const mount = async () => {
  const out = render(
    <MemoryRouter initialEntries={['/word-hunt/friends/lobby/ABCD']}>
      <Routes><Route path="/word-hunt/friends/lobby/:code" element={<Friends />} /></Routes>
    </MemoryRouter>,
  );
  await act(async () => {});
  return out;
};

/** The 3-2-1 and the whole round, so the buzzer has gone. */
const toTheBuzzer = async () => {
  await act(async () => { await vi.advanceTimersByTimeAsync(3000 + WORD_HUNT_SECONDS * 1000 + 500); });
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  h.awards.length = 0; h.entries = ENTRIES; h.me = 'host'; h.guest = false;
  h.result = { paid: 8, earnedToday: 8, status: 'paid' };
});
afterEach(() => vi.useRealTimers());

describe('a friends round pays at the buzzer', () => {
  it('PAYS THIS PHONE\'S OWN ROUND THROUGH THE FOR-FUN HELPER, flagged as a friends round', async () => {
    h.room = playing();
    await mount();
    expect(h.awards, 'paid before the round was over').toEqual([]);
    await toTheBuzzer();
    expect(h.awards).toEqual([['host', 0, { friends: true }]]);
  });

  it('ONCE PER ROUND, however long the phone sits past zero - and again next round', async () => {
    h.room = playing();
    await mount();
    await toTheBuzzer();
    await act(async () => { await vi.advanceTimersByTimeAsync(120000); });
    expect(h.awards, 'a phone ticking past zero paid twice').toHaveLength(1);
    // Play again: the room passes through 'loading' and deals round 2.
    await act(async () => { h.roomCb({ ...playing(2), phase: 'loading' }); });
    await act(async () => { h.roomCb(playing(2)); });
    await toTheBuzzer();
    expect(h.awards, 'the second round did not pay').toHaveLength(2);
  });
});

describe('the reveal says what the round paid', () => {
  const play = async () => {
    h.room = playing();
    const out = await mount();
    await toTheBuzzer();
    await act(async () => { h.roomCb(reveal()); });
    return out.container.textContent;
  };

  it('SHOWS THE COINS AND THE SHARED ALLOWANCE', async () => {
    const text = await play();
    expect(text).toMatch(/\+8 coins/);
    expect(text).toMatch(/up to 5,000 a day across friends rounds and Play for Fun/);
  });

  it('TELLS A GUEST WHAT AN ACCOUNT WOULD HAVE EARNED, and shows no coins', async () => {
    h.guest = true;
    h.result = { paid: 0, earnedToday: 5000, status: 'none' };
    const text = await play();
    expect(text).toMatch(/Guests don.t earn coins/);
    expect(text).not.toMatch(/\+\d+ coins/);
  });

  it('SAYS WHEN THE DAY\'S ALLOWANCE IS SPENT, rather than looking broken', async () => {
    h.result = { paid: 0, earnedToday: 5000, status: 'capped' };
    const text = await play();
    expect(text).toMatch(/5,000-coin fun limit/);
    expect(text).not.toMatch(/\+\d+ coins/);
  });

  it('SAYS WHEN THE PAYOUT WAS REFUSED, and that the score still counts', async () => {
    h.result = { paid: 0, earnedToday: 0, status: 'refused' };
    const text = await play();
    expect(text).toMatch(/Couldn.t bank those coins/);
  });

  it('SHOWS NOTHING ABOUT COINS BEFORE THE REVEAL IS OVER', async () => {
    h.room = playing();
    const { container } = await mount();
    await toTheBuzzer();
    await act(async () => { h.roomCb({ ...reveal(), revealStep: 0 }); });
    expect(container.textContent, 'a coin line above "Everyone found" gives the round away').not.toMatch(/\+8 coins/);
  });
});
