/**
 * golfForFunGuest.test.jsx — a guest can play golf for fun, and the screen
 * sends nothing on their behalf.
 *
 * The ads promise mini golf, so the for-fun round is open to guests
 * (App.jsx). The rules let a guest write only the `guest` flag on their own
 * document, so every coin, placement, challenge and presence write the
 * screen makes for a member has to be skipped for a guest - sent, each one
 * is refused into the error log. Cases: the route is outside the daily
 * gate; a guest lands in the round; none of those writes are made; the
 * score screen offers an account instead of the daily menu; a member still
 * gets everything.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import fs from 'fs';

const h = vi.hoisted(() => ({ guest: false, calls: [], nav: [] }));

vi.mock('../../../pages/games/dailyGolf/DailyGolfScene', () => ({ default: () => <div data-testid="scene" /> }));
vi.mock('react-router-dom', () => ({ useNavigate: () => (to) => h.nav.push(to) }));
vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../../utils/social/guest', async (io) => ({ ...(await io()), isGuest: () => h.guest }));
vi.mock('../../../utils/social/friends', () => ({
  setActiveGame: vi.fn(() => { h.calls.push('setActiveGame'); }), clearActiveGame: vi.fn(),
  listenFriendUids: (uid, cb) => { cb([]); return () => {}; },
  listenOutgoingRequests: (uid, cb) => { cb([]); return () => {}; },
  sendFriendRequest: vi.fn(),
}));
vi.mock('../../../utils/daily/challengeHooks', async (io) => ({
  ...(await io()), reportGolfHole: vi.fn(() => { h.calls.push('reportGolfHole'); }),
}));
vi.mock('../../../utils/golf/dailyGolf', async (io) => {
  const real = await io();
  return {
    ...real,
    fetchTodayScore: async () => null,
    fetchCourseOverride: async () => null,
    setCourseOverride: async () => {},
    settleDailyPlacements: async () => { h.calls.push('settleDailyPlacements'); return null; },
    settleGolfHoleCoins: async () => { h.calls.push('settleGolfHoleCoins'); },
    awardFunGolfHole: async () => ({ paid: 45, earnedToday: 45, status: 'paid' }),
    fetchGolfFunEarnedToday: async () => { h.calls.push('fetchGolfFunEarnedToday'); return 0; },
    resetAllDailyGolfScores: async () => true,
    submitDailyGolfScore: async () => {},
    updateGolfStats: async () => {},
    listenDailyLeaderboard: (dateStr, cb) => { cb([]); return () => {}; },
  };
});

const { default: DailyGolfGame } = await import('../../../pages/games/dailyGolf/DailyGolfGame');

beforeEach(() => { h.guest = false; h.calls = []; h.nav = []; });

describe('the route', () => {
  it('IS OUTSIDE THE DAILY GUEST GATE, and the daily itself is still inside it', () => {
    const app = fs.readFileSync('src/App.jsx', 'utf8');
    const gateStart = app.indexOf('<Route element={<GuestGate need="daily" />}>');
    expect(gateStart).toBeGreaterThan(0);
    const before = app.slice(0, gateStart);
    const gated = app.slice(gateStart);
    expect(before, 'golf-for-fun is not before the daily gate').toContain('path="/golf-for-fun"');
    expect(gated, 'golf-for-fun is still inside the daily gate').not.toContain('path="/golf-for-fun"');
    expect(gated).toContain('path="/daily-golf"');
    expect(gated).toContain('path="/weekly-golf"');
  });

  it('the Games page button for it no longer asks for an account', () => {
    const src = fs.readFileSync('src/pages/GamesPage.jsx', 'utf8');
    expect(src).toMatch(/onClick=\{go\("\/golf-for-fun"\)\}/);
    expect(src).not.toMatch(/go\("\/golf-for-fun", "daily"\)/);
  });
});

describe('a guest in the for-fun round', () => {
  it('LANDS IN THE ROUND, and the screen makes none of the member writes', async () => {
    h.guest = true;
    render(<DailyGolfGame startInFun />);
    await waitFor(() => expect(screen.getByTestId('scene')).toBeTruthy());
    await act(async () => {});
    expect(h.calls, 'a write was sent for a guest, which the rules refuse').toEqual([]);
  });

  it('a member on the same round still gets placements, presence and the allowance', async () => {
    render(<DailyGolfGame startInFun />);
    await waitFor(() => expect(screen.getByTestId('scene')).toBeTruthy());
    await act(async () => {});
    expect(h.calls).toContain('settleDailyPlacements');
    expect(h.calls).toContain('fetchGolfFunEarnedToday');
    expect(h.calls).toContain('setActiveGame');
  });

  it('LEAVING THE ROUND TAKES A GUEST HOME, not to the daily menu they cannot play', async () => {
    h.guest = true;
    render(<DailyGolfGame startInFun />);
    await waitFor(() => expect(screen.getByTestId('scene')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /back/i }));
    await act(async () => {});
    const leave = screen.queryByText('Leave');
    if (leave) fireEvent.click(leave);
    await act(async () => {});
    expect(h.nav).toContain('/home');
    expect(screen.queryByText('Play for Fun'), 'the daily menu was shown to a guest').toBeNull();
  });
});
