/**
 * wordHuntShare.test.jsx — the share line says where you placed.
 *
 * "Sharing the word hunt at times doesn't display the place the person is on
 * the leaderboard." The standing came from the leaderboard screen's own
 * entries, which exist only while that screen is open; a share from the
 * menu or the results screen had none and dropped the line. Today's entries
 * are streamed as soon as there is a score, so the line is there on the
 * first tap - and the tap itself stays synchronous, which iOS requires.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({ lbCb: null, lbDates: [], shared: [] }));

vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me' } } }));
vi.mock('react-router-dom', async (io) => ({ ...(await io()), useNavigate: () => () => {} }));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../../utils/social/admin', () => ({ isAdmin: () => false }));
vi.mock('../../../utils/economy/shop', async (io) => ({ ...(await io()), fetchEquipped: async () => ({}) }));
vi.mock('../../../utils/daily/challengeHooks', () => ({ reportWordHuntRound: vi.fn() }));
vi.mock('../../../utils/daily/dailyWordHunt', async (io) => ({
  ...(await io()),
  loadDictionary: async () => new Set(['STAR']),
  fetchTodayWordHuntScore: async () => ({ date: 'today', points: 500, words: 4 }),
  fetchBoardNonce: async () => 0,
  settleDailyWordHuntPlacements: async () => null,
  listenWordHuntLeaderboard: (date, cb) => { h.lbDates.push(date); h.lbCb = cb; return () => {}; },
}));
vi.mock('../../../utils/sound', async (io) => ({
  ...(await io()), playCardPlaceSound: vi.fn(), playBJWinSound: vi.fn(), playCountdownTick: vi.fn(), playRoundEndSound: vi.fn(),
}));

const { default: WordHuntGame } = await import('../../../pages/games/wordHunt/WordHuntGame');

// Me at the TOP, not the middle: a middle place reads the same whichever
// way the board is sorted, and Word Hunt ranks high-is-better.
const ENTRIES = [
  { uid: 'a', name: 'A', points: 300 },
  { uid: 'me', name: 'Me', points: 500 },
  { uid: 'b', name: 'B', points: 100 },
];

beforeEach(() => {
  h.lbCb = null; h.lbDates = []; h.shared = [];
  navigator.share = vi.fn((payload) => { h.shared.push(payload); return Promise.resolve(); });
});

describe('sharing a Word Hunt score from the menu', () => {
  it('QUOTES YOUR PLACE without the leaderboard screen ever having been opened', async () => {
    render(<MemoryRouter><WordHuntGame /></MemoryRouter>);
    for (let i = 0; i < 50 && !screen.queryByText(/Share Score/); i++) await act(async () => {});
    expect(h.lbCb, "today's board was not being streamed for the share").toBeTruthy();
    await act(async () => { h.lbCb(ENTRIES); });
    fireEvent.click(screen.getByText(/Share Score/));
    expect(h.shared).toHaveLength(1);
    expect(h.shared[0].text, 'no place in the share text').toMatch(/1st of 3/);
    expect(h.shared[0].text).toMatch(/500 points/);
  });

  it("streams TODAY'S board, whatever day the leaderboard screen last showed", async () => {
    render(<MemoryRouter><WordHuntGame /></MemoryRouter>);
    for (let i = 0; i < 50 && !screen.queryByText(/Share Score/); i++) await act(async () => {});
    const { todayDateStr } = await import('../../../utils/daily/dailyWordHunt');
    expect(h.lbDates).toContain(todayDateStr());
  });
});
