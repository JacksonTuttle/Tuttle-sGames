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
 *     depending on what the helper said, and only once the reveal is over.
 *
 * ── THE FIXTURE FINDS A REAL WORD, ON A PHONE THAT IS NOT THE HOST ──────────
 *
 * The first version of this file never traced a word, so the expected tally
 * was 0 - the one figure every wrong payout also produces - and its phone was
 * the host, so paying the host's document instead of your own was invisible.
 * The review listed seven sabotages that survived it: paying at the START of
 * the round, paying the room's best score, paying the host, printing the
 * day's total instead of the round's, never clearing the line for the next
 * round, leaking the cap sentence above "Everyone found", never rendering the
 * guest's figure. Every one is a case now. The board is pinned so its top row
 * spells STAR, the grid is given a box (jsdom has none) and a pointer is
 * dragged across it, so the tally is 200 and nothing else on the screen is.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const h = vi.hoisted(() => ({
  room: null, roomCb: null, entries: [], entriesCb: null, me: 'pal', guest: false,
  awards: [], result: { paid: 8, earnedToday: 240, status: 'paid' },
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
  loadDictionary: async () => new Set(['star']),
  awardFunRoundCoins: vi.fn(async (...args) => { h.awards.push(args); return h.result; }),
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
const { FUN_DAILY_COIN_CAP } = await import('../../../pages/games/wordHunt/utils/gameLogic');
const { WORD_HUNT_SECONDS, scoreForWord } = await import('../../../pages/games/wordHunt/utils/gameLogic');

const STAR = scoreForWord('STAR');   // 200
const PLAYERS = [{ uid: 'host', name: 'Host' }, { uid: 'pal', name: 'Pal' }];
const playing = (round = 1) => ({
  code: 'ABCD', hostUid: 'host', phase: 'playing', round, players: PLAYERS,
  ready: {}, loaded: {}, boardSeed: `seed${round}`, go: `go${round}`,
});
const entriesFor = (round) => [
  { uid: 'host', round, done: true, words: ['STAR'] },
  { uid: 'pal', round, done: true, words: ['STAR'] },
];
/** The reveal at its last step: shared STAR, host, pal, winner = 4 steps. */
const revealEnd = (round = 1) => ({
  ...playing(round), phase: 'reveal', revealUids: ['host', 'pal'], revealStep: 3, endedAt: Date.now(),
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

/** The rest of the round, so the buzzer has gone. */
const toTheBuzzer = async () => {
  await act(async () => { await vi.advanceTimersByTimeAsync(WORD_HUNT_SECONDS * 1000); });
};

/** A whole round on this phone: countdown, STAR, buzzer. */
const playRound = async (container) => { await traceStar(container); await toTheBuzzer(); };

const revealText = async (container, round = 1) => {
  h.entries = entriesFor(round);
  await act(async () => { h.entriesCb(h.entries); h.roomCb(revealEnd(round)); });
  // The phone catches the room up a step a second (useRevealCatchUp), so a
  // reveal fed at its last step takes a few seconds to reach the end - one
  // act per second, because a state update made inside a timer is flushed
  // when the act ends, not mid-advance as it is in a browser.
  for (let i = 0; i < 5; i++) await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  return container.textContent;
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  h.awards.length = 0; h.entries = []; h.me = 'pal'; h.guest = false;
  h.result = { paid: 8, earnedToday: 240, status: 'paid' };
});
afterEach(() => vi.useRealTimers());

describe('a friends round pays at the buzzer', () => {
  it('PAYS THIS PHONE\'S OWN TALLY, TO THIS PHONE, AT THE BUZZER, flagged as a friends round', async () => {
    h.room = playing();
    const { container } = await mount();
    await traceStar(container);
    // One second left: found a word, not paid. The first version checked
    // this at mount, before the round had even opened, which is a check the
    // code never ran through.
    await act(async () => { await vi.advanceTimersByTimeAsync(WORD_HUNT_SECONDS * 1000 - 1500); });
    expect(h.awards, 'paid before the buzzer').toEqual([]);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    // 'pal', not the host; 200, not the room's best or a zero.
    expect(h.awards).toEqual([['pal', STAR, { friends: true }]]);
  });

  it('ONCE PER ROUND, however long the phone sits past zero - and again next round', async () => {
    h.room = playing();
    const { container } = await mount();
    await playRound(container);
    await act(async () => { await vi.advanceTimersByTimeAsync(120000); });
    expect(h.awards, 'a phone ticking past zero paid twice').toHaveLength(1);
    // Play again: the room passes through 'loading' and deals round 2.
    await act(async () => { h.roomCb({ ...playing(2), phase: 'loading' }); });
    await act(async () => { h.roomCb(playing(2)); });
    await playRound(container);
    expect(h.awards, 'the second round did not pay').toHaveLength(2);
    expect(h.awards[1]).toEqual(['pal', STAR, { friends: true }]);
  });
});

describe('the reveal says what the round paid', () => {
  const play = async () => {
    h.room = playing();
    const out = await mount();
    await playRound(out.container);
    return out;
  };

  it('SHOWS THE ROUND\'S COINS - not the day\'s total - and the shared allowance', async () => {
    const { container } = await play();
    await revealText(container);
    const lines = [...container.querySelectorAll('.wh-friends-pay .dg-saved')].map(e => e.textContent.trim());
    // The coin mark is an SVG with a "$" in it, hence the loose start.
    expect(lines[0]).toMatch(/\+8 coins$/);
    // The CAP IS READ, not typed. It was typed as "5,000" and raising the
    // allowance failed this case on copy that was perfectly correct — a
    // hard-typed number in an expected string quietly turns a test about the
    // sentence into a test about the number.
    expect(lines[1]).toMatch(new RegExp(
      `25 points earns 1 coin, up to ${FUN_DAILY_COIN_CAP.toLocaleString()} a day `
      + 'across friends rounds and Play for Fun'));
    expect(container.textContent, 'the day\'s running total leaked onto the screen').not.toMatch(/240/);
  });

  it('TELLS A GUEST THE FIGURE AN ACCOUNT WOULD HAVE BEEN PAID, and shows no coins', async () => {
    h.guest = true;
    h.result = { paid: 0, earnedToday: 5000, status: 'none' };
    const { container } = await play();
    const text = await revealText(container);
    expect(text).toMatch(new RegExp(`Guests don.t earn coins . an account would have been paid ${STAR / 25} for this round`));
    expect(text).not.toMatch(/\+\d+ coins/);
  });

  it('SAYS WHEN THE DAY\'S ALLOWANCE IS SPENT, rather than looking broken', async () => {
    h.result = { paid: 0, earnedToday: 5000, status: 'capped' };
    const { container } = await play();
    const text = await revealText(container);
    expect(text).toMatch(new RegExp(`${FUN_DAILY_COIN_CAP.toLocaleString()}-coin fun limit`));
    expect(text).not.toMatch(/\+\d+ coins/);
  });

  it('SAYS WHEN THE PAYOUT WAS REFUSED, and that the score still counts', async () => {
    h.result = { paid: 0, earnedToday: 0, status: 'refused' };
    const { container } = await play();
    expect(await revealText(container)).toMatch(/Couldn.t bank those coins.*score still counts/);
  });

  it('SHOWS NO LINE OF ANY KIND BEFORE THE REVEAL IS OVER', async () => {
    // Not just the coin figure: "that's today's limit" over "Everyone found"
    // gives the round away just as much. Checked on the capped result, so a
    // sentence with no "+N coins" in it is the one being looked for.
    h.result = { paid: 0, earnedToday: 5000, status: 'capped' };
    const { container } = await play();
    h.entries = entriesFor(1);
    await act(async () => { h.entriesCb(h.entries); h.roomCb({ ...revealEnd(), revealStep: 0 }); });
    expect(container.textContent).toMatch(/Everyone found/);
    expect(container.textContent, 'a payout line showed above "Everyone found"')
      .not.toMatch(/coins|fun limit|bank those/);
  });

  it('A REJOINED PHONE\'S OLD CLOCK DIES WHEN THE NEXT ROUND OPENS - it pays round two at round two\'s buzzer', async () => {
    // Found by the payout review: timers were cleared only on unmount, so a
    // phone that joined round one late ran its own 3+90 past the room's
    // buzzer, and when the host dealt again first, that stale chain reached
    // zero mid-round-two - paid round two's half-built tally under round
    // one's number and set the flag, so round two's real buzzer paid nothing.
    const { submitEntry } = await import('../../../pages/games/wordHunt/utils/wordHuntRoomStore');
    submitEntry.mockClear();
    h.room = playing();
    const { container } = await mount();
    await traceStar(container);                  // t = 3.1s into this phone's round one
    await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
    // The host deals round two while this phone's round-one clock has 57s left.
    await act(async () => { h.roomCb({ ...playing(2), phase: 'loading' }); });
    await act(async () => { h.roomCb(playing(2)); });
    await traceStar(container);                  // round two's countdown, then STAR
    // 60s later the stale round-one clock would have hit zero. Nothing may pay yet.
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(h.awards, 'the stale round-one clock paid mid-round-two').toEqual([]);
    expect(submitEntry, 'the stale clock submitted an entry mid-round-two').not.toHaveBeenCalled();
    // Round two's own buzzer: one payout, one entry, both for round two.
    await act(async () => { await vi.advanceTimersByTimeAsync(WORD_HUNT_SECONDS * 1000 - 60000 + 500); });
    expect(h.awards).toEqual([['pal', STAR, { friends: true }]]);
    expect(submitEntry).toHaveBeenCalledTimes(1);
    expect(submitEntry.mock.calls[0][4], 'the entry went in under the wrong round').toBe(2);
  });

  it('CLEARS LAST ROUND\'S LINE WHEN THE NEXT ROUND OPENS', async () => {
    const { container } = await play();
    expect(await revealText(container)).toMatch(/\+8 coins/);
    // Round two is dealt; this phone has not reached its buzzer. A reveal that
    // arrives now (the host's phone can be ahead) must not wear round one's
    // coins under round two's table.
    await act(async () => { h.roomCb({ ...playing(2), phase: 'loading' }); });
    await act(async () => { h.roomCb(playing(2)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
    h.entries = entriesFor(2);
    await act(async () => { h.entriesCb(h.entries); h.roomCb(revealEnd(2)); });
    for (let i = 0; i < 5; i++) await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(container.textContent).toMatch(/Round 2/);
    expect(container.textContent, 'round two\'s reveal never reached its end').toMatch(/Final/);
    expect(container.textContent, 'round one\'s coin line sat under round two\'s table').not.toMatch(/\+8 coins/);
  });
});
