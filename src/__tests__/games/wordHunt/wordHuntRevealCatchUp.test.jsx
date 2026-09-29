/**
 * wordHuntRevealCatchUp.test.jsx — a phone that falls behind the room plays
 * the steps it missed instead of jumping.
 *
 * "It will show for some people at times, some other times show for everyone,
 * other times show for no one" - the cycling through the words everyone got.
 * The room's step is the truth and the host writes it, but Firestore delivers
 * the LATEST state, not every state: a phone whose connection hiccupped, or
 * that was in the background, receives steps 1, 2 and 3 as one snapshot, and
 * a phone still tallying when the host started builds its list late. Both
 * rendered whatever the room said and never drew the shared words between.
 *
 * Now the step a phone shows trails the room's and catches up one at a time:
 * instantly when one behind, a second per step when further behind. Each of
 * those is a case, plus: the Final table waits for the last step, and a new
 * reveal starts from the first word. Sabotage: render the room's step
 * directly and the first, third and fourth cases fail.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const h = vi.hoisted(() => ({ room: null, roomCb: null, entries: [], entriesCb: null, me: 'pal' }));

vi.mock('../../../firebase', () => ({
  db: {}, auth: { get currentUser() { return { uid: h.me, displayName: h.me }; } },
}));
vi.mock('../../../components/PlayerAvatar', () => ({ default: ({ name }) => <span>{name}</span> }));
vi.mock('../../../components/InviteFriendButton', () => ({ default: () => null }));
vi.mock('../../../components/RoomChat', () => ({ default: () => null }));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../../utils/economy/shop', async (io) => ({ ...(await io()), fetchEquipped: async () => ({}) }));
vi.mock('../../../utils/daily/dailyWordHunt', async (io) => ({
  ...(await io()), loadDictionary: async () => new Set(['star', 'rate']),
  awardFunRoundCoins: async () => ({ paid: 0, earnedToday: 0, status: 'none' }),
}));
vi.mock('../../../utils/sound', async (io) => ({
  ...(await io()), playCardPlaceSound: vi.fn(), playBJWinSound: vi.fn(),
  playCountdownTick: vi.fn(), playRoundEndSound: vi.fn(),
}));
vi.mock('../../../pages/games/wordHunt/utils/wordHuntRoomStore', async (io) => ({
  ...(await io()),
  listenRoom: (code, cb) => { h.roomCb = cb; cb(h.room); return () => {}; },
  listenEntries: (code, cb) => { h.entriesCb = cb; cb(h.entries); return () => {}; },
  markLoaded: vi.fn(), markRevealSeen: vi.fn(), fireGo: vi.fn(), setReady: vi.fn(), markRoundEnded: vi.fn(),
  revealRoom: vi.fn(), closeRoom: vi.fn(), beginRound: vi.fn(), leaveRoom: vi.fn(),
  setRevealStep: vi.fn(async () => {}),
}));
vi.mock('react-router-dom', async (io) => ({ ...(await io()), useNavigate: () => () => {} }));

const { default: Friends } = await import('../../../pages/games/wordHunt/WordHuntFriendsGame');

// Both found RATE and STAR: shared RATE, shared STAR, host, pal, winner = five
// steps, so steps 0 and 1 are the two words everyone got.
const entriesFor = (round) => [
  { uid: 'host', round, done: true, words: ['RATE', 'STAR'] },
  { uid: 'pal', round, done: true, words: ['RATE', 'STAR'] },
];
const PLAYERS = [{ uid: 'host', name: 'Host' }, { uid: 'pal', name: 'Pal' }];
const T0 = new Date('2026-09-17T03:00:00Z').getTime();
const reveal = (over = {}) => ({
  code: 'ABCD', hostUid: 'host', phase: 'reveal', round: 1, players: PLAYERS,
  ready: {}, loaded: { host: true, pal: true }, boardSeed: 'seed',
  revealUids: ['host', 'pal'], revealStep: 0, endedAt: T0, revealSeen: { host: true, pal: true },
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
// One act per second: a state update made inside a timer is flushed when the
// act ends, not mid-advance as in a browser, so a multi-second advance in one
// act would move the shown step once. Real phones flush every timer.
const tick = async (ms) => {
  let left = ms;
  do {
    await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(1000, left)); });
    left -= 1000;
  } while (left > 0);
};
const stage = (c) => c.querySelector('.wh-reveal-stage').textContent;

beforeEach(() => {
  /**
   * ── NO shouldAdvanceTime HERE, AND THAT IS THE WHOLE POINT ────────────────
   *
   * It used to say `{ now: T0, shouldAdvanceTime: true }`, which makes the
   * FAKE clock move with REAL time as well as with the test's own advances.
   * Every assertion below is about which step is on screen, and a step is one
   * second (CATCH_UP_MS), so a second of real time slipping past between two
   * assertions silently advances the reveal by a step. This file passed on
   * its own thousands of times and failed inside a full suite run — "expected
   * 'Only Pal found' to match /Only Host found/", one step ahead of itself,
   * on a machine busy enough to deschedule the worker for a second.
   *
   * Reproduced deliberately before it was changed, by burning 1.2 seconds of
   * real time between two ticks: the same case failed with the same message.
   * With the clock pinned, no amount of real-world delay can move it — the
   * only thing that advances it is advanceTimersByTimeAsync, which is what
   * the test is trying to say in the first place.
   *
   * The other files in this directory still auto-advance. They are about
   * whether something happened, not about which of several one-second states
   * is showing, so real time leaking in cannot change their answer. If one of
   * them ever flakes, this is the first thing to look at.
   */
  vi.useFakeTimers({ now: T0 });
  h.entries = entriesFor(1); h.me = 'pal';
});
afterEach(() => vi.useRealTimers());

describe('a phone that fell behind the room', () => {
  it('PLAYS EVERY STEP IT MISSED, a second each, and the Final table waits for the last', async () => {
    h.room = reveal({ revealStep: 0 });
    const { container } = await mount();
    expect(stage(container)).toMatch(/Everyone foundRATE/);
    // Three steps arrive as one snapshot.
    await act(async () => { h.roomCb(reveal({ revealStep: 3 })); });
    expect(stage(container), 'jumped straight to the room\'s step').toMatch(/RATE/);
    await tick(1000);
    expect(stage(container)).toMatch(/Everyone foundSTAR/);
    await tick(1000);
    expect(stage(container)).toMatch(/Only Host found/);
    await tick(1000);
    expect(stage(container)).toMatch(/Only Pal found/);
    expect(container.textContent, 'the Final table showed before the last step').not.toMatch(/Final/);
    await act(async () => { h.roomCb(reveal({ revealStep: 4 })); });
    await tick(0);
    expect(stage(container)).toMatch(/It is a tie/);
    expect(container.textContent).toMatch(/Final/);
  });

  it('KEEPS PACE WITH THE ROOM when only one behind - no added delay', async () => {
    h.room = reveal({ revealStep: 0 });
    const { container } = await mount();
    await act(async () => { h.roomCb(reveal({ revealStep: 1 })); });
    await tick(0);
    expect(stage(container)).toMatch(/Everyone foundSTAR/);
  });

  it('A PHONE THAT WAS TALLYING starts from the first word when its entries land', async () => {
    h.entries = [entriesFor(1)[0]];                  // its own entry has not echoed back
    h.room = reveal({ revealStep: 3 });
    const { container } = await mount();
    expect(container.textContent).toMatch(/Tallying/);
    h.entries = entriesFor(1);
    await act(async () => { h.entriesCb(h.entries); });
    expect(stage(container), 'built its list late and jumped to the room\'s step').toMatch(/Everyone foundRATE/);
    await tick(1000);
    expect(stage(container)).toMatch(/Everyone foundSTAR/);
    await tick(2000);
    expect(stage(container)).toMatch(/Only Pal found/);
  });

  it('NEVER RUNS AHEAD OF THE ROOM', async () => {
    h.room = reveal({ revealStep: 1 });
    const { container } = await mount();
    await tick(5000);
    expect(stage(container)).toMatch(/Everyone foundSTAR/);
    expect(stage(container)).not.toMatch(/Only/);
  });

  it('STARTS FROM THE FIRST WORD AGAIN for the next round', async () => {
    h.room = reveal({ revealStep: 4 });
    const { container } = await mount();
    await tick(5000);
    expect(stage(container)).toMatch(/It is a tie/);
    h.entries = entriesFor(2);
    await act(async () => { h.entriesCb(h.entries); h.roomCb(reveal({ round: 2, revealStep: 0, endedAt: T0 + 200000 })); });
    expect(stage(container)).toMatch(/Everyone foundRATE/);
  });
});
