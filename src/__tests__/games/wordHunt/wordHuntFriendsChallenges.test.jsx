/**
 * wordHuntFriendsChallenges.test.jsx — a friends round counts for the day's
 * challenges.
 *
 * "When playing with friends, it doesn't work with the daily challenges, we
 * need it to also work for it as well." The solo board has always reported
 * its round to the challenge system; a room reported nothing at all, so an
 * evening of Word Hunt with the family moved "find 40 words" and "finish 3
 * Word Hunt rounds" not at all - and "Beat a real person" could only ever be
 * finished at a card table.
 *
 * Cases: the buzzer reports THIS phone's own round with its real words (the
 * same call the solo board makes); it reports once per round and again for
 * the next; winning the room reports a versus win once the standings are
 * final; and losing does not. The fixture traces a real word rather than
 * assuming, for the reason wordHuntFriendsCoins gives: a tally of 0 is the
 * one figure every wrong report also produces.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const h = vi.hoisted(() => ({
  room: null, roomCb: null, entries: [], entriesCb: null, me: 'pal',
  rounds: [], versus: 0,
}));

vi.mock('../../../firebase', () => ({
  db: {}, auth: { get currentUser() { return { uid: h.me, displayName: h.me }; } },
}));
vi.mock('../../../components/PlayerAvatar', () => ({ default: ({ name }) => <span>{name}</span> }));
vi.mock('../../../components/InviteFriendButton', () => ({ default: () => null }));
vi.mock('../../../components/RoomChat', () => ({ default: () => null }));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../../utils/economy/shop', async (io) => ({ ...(await io()), fetchEquipped: async () => ({}) }));
vi.mock('../../../utils/daily/dailyWordHunt', async (io) => ({
  ...(await io()), loadDictionary: async () => new Set(['star']),
  awardFunRoundCoins: async () => ({ paid: 0, earnedToday: 0, status: 'none' }),
}));
vi.mock('../../../utils/daily/challengeHooks', () => ({
  reportWordHuntRound: (uid, points, found) => { h.rounds.push([uid, points, found.map(f => f.word)]); },
  reportVersusWin: () => { h.versus += 1; },
}));
vi.mock('../../../utils/sound', async (io) => ({
  ...(await io()), playCardPlaceSound: vi.fn(), playBJWinSound: vi.fn(),
  playCountdownTick: vi.fn(), playRoundEndSound: vi.fn(),
}));
// A board whose top row is S T A R, whatever the seed.
vi.mock('../../../pages/games/wordHunt/utils/gameLogic', async (io) => ({
  ...(await io()),
  getRandomBoard: () => ['S', 'T', 'A', 'R', 'E', 'E', 'E', 'E', 'E', 'E', 'E', 'E', 'E', 'E', 'E', 'E'],
}));
vi.mock('../../../pages/games/wordHunt/utils/wordHuntRoomStore', async (io) => ({
  ...(await io()),
  listenRoom: (code, cb) => { h.roomCb = cb; cb(h.room); return () => {}; },
  listenEntries: (code, cb) => { h.entriesCb = cb; cb(h.entries); return () => {}; },
  markLoaded: vi.fn(), markRevealSeen: vi.fn(), fireGo: vi.fn(), setReady: vi.fn(), markRoundEnded: vi.fn(),
  revealRoom: vi.fn(), closeRoom: vi.fn(), beginRound: vi.fn(), leaveRoom: vi.fn(),
  submitEntry: vi.fn(async () => {}), setRevealStep: vi.fn(async () => {}),
}));
vi.mock('react-router-dom', async (io) => ({ ...(await io()), useNavigate: () => () => {} }));

const { default: Friends } = await import('../../../pages/games/wordHunt/WordHuntFriendsGame');
const { WORD_HUNT_SECONDS, scoreForWord } = await import('../../../pages/games/wordHunt/utils/gameLogic');

const STAR = scoreForWord('STAR');   // 200
const PLAYERS = [{ uid: 'host', name: 'Host' }, { uid: 'pal', name: 'Pal' }];
const playing = (round = 1) => ({
  code: 'ABCD', hostUid: 'host', phase: 'playing', round, players: PLAYERS,
  ready: {}, loaded: { host: true, pal: true }, boardSeed: `seed${round}`, go: `go${round}`,
  revealSeen: { host: true, pal: true },
});
/** The reveal, settled - the entries themselves are fed separately. */
const revealWith = (round) => ({
  ...playing(round), phase: 'reveal', revealUids: ['host', 'pal'], revealStep: 9, endedAt: 1000 * round,
});
const entriesWith = (round, hostWords, palWords) => [
  { uid: 'host', round, done: true, words: hostWords },
  { uid: 'pal', round, done: true, words: palWords },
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

/** Past the 3-2-1, then drag a finger across the top row: S, T, A, R. */
const traceStar = async (container) => {
  await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
  const grid = container.querySelector('.wh-grid');
  expect(grid, 'no grid on screen after the countdown').toBeTruthy();
  grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 400, right: 400, bottom: 400 });
  const at = (col) => ({ clientX: col * 100 + 50, clientY: 50, pointerId: 1 });
  await act(async () => {
    fireEvent.pointerDown(grid, at(0));
    fireEvent.pointerMove(grid, at(1));
    fireEvent.pointerMove(grid, at(2));
    fireEvent.pointerMove(grid, at(3));
    fireEvent.pointerUp(grid, at(3));
  });
  expect(container.textContent, 'the trace did not find STAR').toMatch(/STAR \+200/);
};
const toTheBuzzer = async () => {
  await act(async () => { await vi.advanceTimersByTimeAsync(WORD_HUNT_SECONDS * 1000); });
};
const playRound = async (container) => { await traceStar(container); await toTheBuzzer(); };

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  h.rounds.length = 0; h.versus = 0; h.entries = []; h.me = 'pal';
});
afterEach(() => vi.useRealTimers());

describe('a friends round counts for the daily challenges', () => {
  it('REPORTS THIS PHONE\'S OWN ROUND AT THE BUZZER, with the words it actually found', async () => {
    h.room = playing();
    const { container } = await mount();
    await traceStar(container);
    expect(h.rounds, 'reported before the round was over').toEqual([]);
    await toTheBuzzer();
    expect(h.rounds).toEqual([['pal', STAR, ['STAR']]]);
  });

  it('REPORTS ONCE PER ROUND, and again for the next one', async () => {
    h.room = playing();
    const { container } = await mount();
    await playRound(container);
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(h.rounds, 'a phone sitting past the buzzer reported twice').toHaveLength(1);
    await act(async () => { h.roomCb({ ...playing(2), phase: 'loading' }); });
    await act(async () => { h.roomCb(playing(2)); });
    await playRound(container);
    expect(h.rounds).toHaveLength(2);
  });

  it('REPORTS BEATING A REAL PERSON, once, when the standings are final', async () => {
    h.room = playing();
    const { container } = await mount();
    await playRound(container);
    // Pal found STAR, Host found nothing: a clear win for this phone.
    h.entries = entriesWith(1, [], ['STAR']);
    await act(async () => { h.entriesCb(h.entries); h.roomCb(revealWith(1)); });
    expect(h.versus).toBe(1);
    // The reveal sits on screen and re-renders; it must not report again.
    await act(async () => { h.roomCb({ ...revealWith(1), revealStep: 10 }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(h.versus, 'a reveal left on screen finished the challenge by itself').toBe(1);
  });

  it('DOES NOT REPORT A WIN WHEN I LOST, or when it was a tie', async () => {
    h.room = playing();
    const { container } = await mount();
    await playRound(container);
    h.entries = entriesWith(1, ['STAR', 'RATES'], ['STAR']);   // Host ahead
    await act(async () => { h.entriesCb(h.entries); h.roomCb(revealWith(1)); });
    expect(h.versus).toBe(0);
    // A tie on the next round is not a win either.
    await act(async () => { h.roomCb({ ...playing(2), phase: 'loading' }); });
    await act(async () => { h.roomCb(playing(2)); });
    await playRound(container);
    h.entries = entriesWith(2, ['STAR'], ['STAR']);
    await act(async () => { h.entriesCb(h.entries); h.roomCb(revealWith(2)); });
    expect(h.versus, 'a tie counted as beating somebody').toBe(0);
  });
});
