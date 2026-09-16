/**
 * wordHuntGuestLeaderboard.test.jsx — a guest does not see the leaderboard.
 *
 * "Guests shouldn't be able to see the shop or leaderboards." Word Hunt's
 * menu is the one screen open to guests that offered a daily board: "the
 * leaderboard stays readable for guests on purpose - seeing the board they
 * can't be on is the pitch". The owner wants the pitch instead. So the
 * button is locked for a guest, tapping it opens the account copy, the
 * board is never streamed for them, and openLeaderboard itself refuses -
 * the screen is reached only through it. A member still opens the board.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({ anonymous: false, lbDates: [] }));

vi.mock('../../../firebase', () => ({
  db: {}, auth: { get currentUser() { return { uid: 'me', displayName: 'Me', isAnonymous: h.anonymous }; } },
}));
vi.mock('firebase/auth', () => ({ signOut: async () => {} }));
vi.mock('react-router-dom', async (io) => ({ ...(await io()), useNavigate: () => () => {} }));
vi.mock('../../../utils/social/friends', () => ({
  setActiveGame: vi.fn(), clearActiveGame: vi.fn(),
  // The board itself looks up who is a friend, to mark them.
  listenFriendUids: (uid, cb) => { cb([]); return () => {}; },
  listenOutgoingRequests: (uid, cb) => { cb([]); return () => {}; },
  sendFriendRequest: vi.fn(),
}));
vi.mock('../../../utils/social/admin', () => ({ isAdmin: () => false }));
vi.mock('../../../utils/economy/shop', async (io) => ({ ...(await io()), fetchEquipped: async () => ({}) }));
vi.mock('../../../utils/daily/challengeHooks', () => ({ reportWordHuntRound: vi.fn() }));
vi.mock('../../../utils/daily/dailyWordHunt', async (io) => ({
  ...(await io()),
  loadDictionary: async () => new Set(['STAR']),
  fetchTodayWordHuntScore: async () => null,
  fetchBoardNonce: async () => 0,
  settleDailyWordHuntPlacements: async () => null,
  listenWordHuntLeaderboard: (date, cb) => { h.lbDates.push(date); cb([]); return () => {}; },
}));
vi.mock('../../../utils/sound', async (io) => ({
  ...(await io()), playCardPlaceSound: vi.fn(), playBJWinSound: vi.fn(), playCountdownTick: vi.fn(), playRoundEndSound: vi.fn(),
}));

const { default: WordHuntGame } = await import('../../../pages/games/wordHunt/WordHuntGame');

const atMenu = async () => {
  render(<MemoryRouter><WordHuntGame /></MemoryRouter>);
  for (let i = 0; i < 50 && !screen.queryByText(/Today's Puzzle/); i++) await act(async () => {});
  expect(screen.getByText(/Today's Puzzle/), 'the menu never drew').toBeTruthy();
};

beforeEach(() => { h.anonymous = false; h.lbDates = []; });

describe('the Word Hunt leaderboard for a guest', () => {
  it('IS LOCKED, AND THE TAP OPENS THE PITCH - the board is never streamed', async () => {
    h.anonymous = true;
    await atMenu();
    const btn = screen.getByText(/Leaderboard — Members Only/);
    expect(btn.className, 'the button is not visibly locked').toMatch(/guest-locked/);
    await act(async () => { fireEvent.click(btn); });
    expect(screen.getByText('Create an account to see the leaderboards')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Leaderboard' }), 'the leaderboard screen opened for a guest').toBeNull();
    expect(h.lbDates, 'the board was streamed for a guest').toEqual([]);
  });

  it('a member still opens the board', async () => {
    await atMenu();
    await act(async () => { fireEvent.click(screen.getByText('View Leaderboard')); });
    expect(screen.getByRole('heading', { name: 'Leaderboard' })).toBeTruthy();
    expect(h.lbDates).toHaveLength(1);
    expect(screen.queryByText(/Create an account/)).toBeNull();
  });
});
