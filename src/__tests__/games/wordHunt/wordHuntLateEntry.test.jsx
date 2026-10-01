/**
 * wordHuntLateEntry.test.jsx — the round the host was alone in.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "When playing round 2 or more rounds with someone, it will think that the
 * host is playing like solo when it is tallying it up. Because I obviously
 * lost but it shows I won." With it, a screenshot: a winner card reading
 * JACKSON TUTTLE / 2000 POINTS directly above a final table with Lillian
 * first on 2500.
 *
 * Both halves were reading what they were given. The host opens the reveal
 * SUBMIT_GRACE_MS after its OWN buzzer and names the entries it has
 * (`revealUids`); every phone's ninety seconds runs from its own go signal,
 * and a round dealt straight from the reveal starts phones further apart than
 * one dealt from a lobby — so from round two on, a phone a few seconds behind
 * wrote its entry into a reveal already named without it. The steps, the
 * shared-word attributions and the winner card were then built from the host
 * alone: a room of one, in which the host always wins. The final table reads
 * every entry for the round, so the late one sat in it, contradicting the card
 * above it.
 *
 * Two answers, and a case for each. The VERDICT comes from the table now
 * (roundWinners), so it is right whether or not the entry lands in time; and
 * the host ADOPTS a late entry into the reveal while nothing has been shown
 * yet, so the words are not lost either.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const h = vi.hoisted(() => ({ room: null, entries: [], me: 'host', adopted: [] }));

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
  markLoaded: vi.fn(), markRevealSeen: vi.fn(), fireGo: vi.fn(), setReady: vi.fn(), markRoundEnded: vi.fn(),
  revealRoom: vi.fn(), closeRoom: vi.fn(), beginRound: vi.fn(), leaveRoom: vi.fn(),
  setRevealStep: vi.fn(), recordRoundWins: vi.fn(),
  adoptRevealEntries: vi.fn((code, uids) => { h.adopted.push(uids); return Promise.resolve(); }),
}));
vi.mock('react-router-dom', async (io) => ({ ...(await io()), useNavigate: () => () => {} }));

const { default: Friends } = await import('../../../pages/games/wordHunt/WordHuntFriendsGame');
const { scoreForWord } = await import('../../../pages/games/wordHunt/utils/gameLogic');

/**
 * Round TWO, which is where this happens, and the pal is AHEAD: two words to
 * the host's one. The host's own entry is the only one `revealUids` names —
 * exactly the state the host wrote when its grace ran out with the pal still
 * playing.
 */
const ENTRIES = [
  { uid: 'host', round: 2, done: true, words: ['STAR'] },
  { uid: 'pal', round: 2, done: true, words: ['STAR', 'TEARS'] },
];
const PAL_SCORE = scoreForWord('STAR') + scoreForWord('TEARS');
const REVEAL = {
  code: 'ABCD', hostUid: 'host', phase: 'reveal', round: 2,
  players: [{ uid: 'host', name: 'Host' }, { uid: 'pal', name: 'Pal' }],
  ready: {}, loaded: { host: true, pal: true }, revealSeen: { host: true, pal: true },
  boardSeed: 'seed', revealUids: ['host'], revealStep: 0, endedAt: Date.now(),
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
  h.adopted.length = 0; h.entries = ENTRIES; h.me = 'host'; h.room = null;
});
afterEach(() => vi.useRealTimers());

describe('the winner card and the final table are the same round', () => {
  it('NAMES THE PLAYER WHO ACTUALLY WON, not the one the reveal was built from', async () => {
    // The steps are the host's alone (revealUids names only them), so the
    // reveal is two steps long and the second is the winner card.
    h.room = { ...REVEAL, revealStep: 1 };
    const { container } = await mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    const stage = container.querySelector('.wh-reveal-stage');
    expect(stage.textContent, 'the winner card was not reached').toMatch(/Winner/);
    // The pal is ahead by a word. Before this, the card read the step's own
    // `tied` — computed from a list with one person in it — and crowned the
    // host over a final table that had them second.
    expect(stage.querySelector('.wh-reveal-word').textContent,
      'the host was crowned over the player who beat them').toBe('Pal');
    expect(stage.querySelector('.wh-reveal-points').textContent).toBe(`${PAL_SCORE} points`);
  });

  it('AND CALLS IT A TIE when the late entry draws level', async () => {
    h.entries = [
      { uid: 'host', round: 2, done: true, words: ['STAR', 'TEARS'] },
      { uid: 'pal', round: 2, done: true, words: ['STAR', 'TEARS'] },
    ];
    h.room = { ...REVEAL, revealStep: 1 };
    const { container } = await mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    const stage = container.querySelector('.wh-reveal-stage');
    expect(stage.textContent).toMatch(/It is a tie/);
    expect(stage.querySelector('.wh-reveal-word').textContent).toBe('Host & Pal');
  });
});

describe('the host adopts an entry that arrived after the reveal opened', () => {
  it('ADDS IT TO revealUids while the reveal is still on its first step', async () => {
    h.room = { ...REVEAL, revealStep: 0 };
    await mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(h.adopted[0], "the pal's round was left out of the reveal").toEqual(['host', 'pal']);
  });

  it('BUT NOT ONCE A STEP HAS BEEN SHOWN — that moves every phone\'s counter', async () => {
    // Growing the step list mid-reveal is the "skip to the end and then go
    // back through the words" fault the room-owned counter exists to prevent.
    h.room = { ...REVEAL, revealStep: 1 };
    await mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(h.adopted, 'the list grew under a reveal that had started').toEqual([]);
  });

  it('WRITES NOTHING when every entry is already named', async () => {
    h.room = { ...REVEAL, revealStep: 0, revealUids: ['host', 'pal'] };
    await mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(h.adopted, 'a pointless write on every snapshot of every reveal').toEqual([]);
  });

  it('IS THE HOST\'S WRITE ALONE', async () => {
    // Same reason the step is: two phones writing the same field is two
    // answers, and the rules only trust the host with it anyway.
    h.me = 'pal';
    h.room = { ...REVEAL, revealStep: 0 };
    await mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(h.adopted).toEqual([]);
  });

  it('LEAVES A ROOM THAT NAMES NOBODY ALONE, since it counts every entry already', async () => {
    // The pre-revealUids shape: revealEntries returns everything, so there is
    // nothing late and nothing to adopt.
    h.room = { ...REVEAL, revealStep: 0, revealUids: [] };
    await mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(h.adopted).toEqual([]);
  });
});
