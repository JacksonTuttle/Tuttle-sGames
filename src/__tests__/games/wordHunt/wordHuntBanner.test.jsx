/**
 * wordHuntBanner.test.jsx — the word under your finger, and a verdict that
 * goes away.
 *
 * "When someone finds a word that isn't a word and they are trying to find
 * another word, the user should be able to see what they are spelling before
 * they let go." And: "play one word hunt and then play another one, the last
 * word you spelt on the previous game will be there waiting."
 *
 * The room's board showed the live trace only while no verdict was up, and
 * its verdict had no timer - so from the first word on you traced blind, and
 * the last verdict was still there when the next round dealt. Cases: the
 * trace beats the verdict; the verdict comes down on its own - which is also
 * what keeps it out of the next round (see the note at the end).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import fs from 'fs';

const h = vi.hoisted(() => ({ room: null, roomCb: null, entries: [], path: [], onWord: null }));

vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'host', displayName: 'Host' } },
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
  listenRoom: (code, cb) => { h.roomCb = cb; cb(h.room); return () => {}; },
  listenEntries: (code, cb) => { cb(h.entries); return () => {}; },
  markLoaded: vi.fn(), markRevealSeen: vi.fn(), fireGo: vi.fn(), setReady: vi.fn(), markRoundEnded: vi.fn(),
  revealRoom: vi.fn(), closeRoom: vi.fn(), beginRound: vi.fn(), leaveRoom: vi.fn(),
  setRevealStep: vi.fn(), recordRoundWins: vi.fn(), submitEntry: vi.fn(async () => {}),
}));
// The trace is the test's: it says what path is under the finger and can
// let go of one, without a layout engine to aim pointer events at.
vi.mock('../../../hooks/useWordTrace', () => ({
  useWordTrace: ({ onWord }) => { h.onWord = onWord; return { path: h.path, handlers: {} }; },
}));
vi.mock('react-router-dom', async (io) => ({ ...(await io()), useNavigate: () => () => {} }));

const { default: Friends } = await import('../../../pages/games/wordHunt/WordHuntFriendsGame');
const { default: WordBanner } = await import('../../../pages/games/wordHunt/components/WordBanner');

const PLAYING = {
  code: 'ABCD', hostUid: 'host', phase: 'playing', round: 1, startAt: 1,
  players: [{ uid: 'host', name: 'Host' }, { uid: 'pal', name: 'Pal' }],
  ready: {}, loaded: {}, boardSeed: 'seed', revealUids: [], revealStep: 0,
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
const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** Re-deliver the room so the screen re-renders with the path the test set. */
const redraw = (room = h.room) => act(async () => { h.roomCb({ ...room }); });
const bannerText = (c) => c.querySelector('.wh-banner')?.textContent ?? null;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  h.room = PLAYING; h.entries = []; h.path = []; h.onWord = null;
});
afterEach(() => vi.useRealTimers());

describe('WordBanner', () => {
  it('IS THE STRIP ON BOTH BOARDS - the solo board carries no copy of its own', () => {
    for (const f of ['src/pages/games/wordHunt/WordHuntGame.jsx', 'src/pages/games/wordHunt/WordHuntFriendsGame.jsx']) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, `${f} does not render WordBanner`).toMatch(/<WordBanner banner=\{banner\} currentWord=\{currentWord\} \/>/);
      expect(src, `${f} still has its own strip markup`).not.toMatch(/wh-banner-area/);
    }
  });

  it('SHOWS THE WORD BEING SPELLED OVER A VERDICT, not under it', () => {
    const { container } = render(<WordBanner banner={{ text: 'XYZ — not a word', kind: 'bad', id: 1 }} currentWord="STA" />);
    expect(bannerText(container)).toBe('STA');
    expect(container.querySelector('.wh-banner.bad')).toBeNull();
  });
  it('shows the verdict once the finger is up, and nothing when there is neither', () => {
    const { container, rerender } = render(<WordBanner banner={{ text: 'STAR +400', kind: 'good', id: 1 }} currentWord="" />);
    expect(bannerText(container)).toBe('STAR +400');
    rerender(<WordBanner banner={null} currentWord="" />);
    expect(container.querySelector('.wh-banner')).toBeNull();
    expect(container.querySelector('.wh-banner-area'), 'the strip keeps its height so the grid does not jump').toBeTruthy();
  });
});

describe('in a room', () => {
  it('THE VERDICT COMES DOWN BY ITSELF, and the next trace shows while it is up', async () => {
    const { container } = await mount();
    await tick(3500);                                     // the 3-2-1
    expect(h.onWord, 'the round never opened').toBeTruthy();
    await act(async () => { h.onWord([0, 1, 2]); });      // three letters, not a word
    expect(bannerText(container)).toMatch(/not a word/);
    h.path = [4, 5];                                      // the next word, mid-trace
    await redraw();
    expect(bannerText(container), 'the verdict hid the word being spelled').not.toMatch(/not a word/);
    expect(bannerText(container)).toHaveLength(2);
    h.path = [];
    await redraw();
    await tick(1500);
    expect(container.querySelector('.wh-banner'), 'the verdict never came down').toBeNull();
  });

  // There is deliberately no "a new round opens with no verdict" case. One
  // was written, and it passed with the round-start reset removed: the 3-2-1
  // before a round is 3s and a verdict lives 1.4s, so by the time the next
  // grid is on screen the timer above has already taken it down. The reset
  // was redundant and went with the test; the timer case is the fix.
});
