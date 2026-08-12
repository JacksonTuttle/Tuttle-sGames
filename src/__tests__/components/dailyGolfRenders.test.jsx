/**
 * dailyGolfRenders.test.jsx — the Golf screen actually renders.
 *
 * THIS FILE EXISTS BECAUSE OF A BLANK SCREEN I SHIPPED.
 *
 * Play for Fun added a `useCallback` whose dependency array named `initHole`,
 * a `const` declared 90 lines further down the component. A dependency array
 * is evaluated where it is WRITTEN, so that is a temporal-dead-zone
 * ReferenceError on every single render — Daily Golf was blank for everybody.
 *
 * Nothing caught it, and the reasons are worth writing down:
 *   · it is valid syntax, so the build passed;
 *   · eslint's rules-of-hooks does not model declaration order;
 *   · and the tests I wrote for the feature READ THE FILE AS TEXT. They
 *     checked that the right strings were present, which they were. A grep
 *     cannot see a crash.
 *
 * So this renders the component. It asserts very little about what is on
 * screen on purpose — the point is not to pin the layout, it is that mounting
 * the page does not throw. Any error inside it fails this test, which is the
 * one thing the rest of the Golf suite could never do.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ todayScore: null }));

// The 3D scene needs WebGL, which jsdom has none of. Everything else — the
// menu, the buttons, the callbacks and their dependency arrays — is ordinary
// React and runs for real.
vi.mock('../../pages/games/dailyGolf/DailyGolfScene', () => ({
  default: () => <div data-testid="scene" />,
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../utils/dailyGolf', async (importOriginal) => {
  // Real course generation and real scoring — only the network is stubbed, so
  // a mistake in getFunHoles or the menu's own arithmetic still shows up here.
  const real = await importOriginal();
  return {
    ...real,
    fetchTodayGolfScore: async () => h.todayScore,
    fetchDailyGolfLeaderboard: async () => [],
    fetchCourseOverride: async () => null,
    setCourseOverride: async () => {},
    settleDailyPlacements: async () => null,
    settleGolfHoleCoins: async () => {},
    awardFunGolfHole: async () => ({ paid: 45, earnedToday: 45, status: 'paid' }),
    fetchGolfFunEarnedToday: async () => 0,
    resetAllDailyGolfScores: async () => true,
    submitDailyGolfScore: async () => {},
    updateGolfStats: async () => {},
    listenDailyGolfLeaderboard: () => () => {},
  };
});

const { default: DailyGolfGame } = await import('../../pages/games/dailyGolf/DailyGolfGame');

beforeEach(() => { h.todayScore = null; });

describe('the Daily Golf screen', () => {
  it('MOUNTS WITHOUT THROWING — the thing the blank screen failed at', async () => {
    const { container } = render(<DailyGolfGame />);
    await waitFor(() => expect(container.textContent).toMatch(/Golf/i));
    expect(container.querySelector('.dg-screen')).toBeTruthy();
  });

  it('reaches the menu and offers Play for Fun', async () => {
    // Not just "it rendered something": the menu is what a player lands on,
    // and the new button has to be on it.
    render(<DailyGolfGame />);
    await waitFor(() => expect(screen.getByText('Play for Fun')).toBeTruthy());
    expect(screen.getByText('Practice Round')).toBeTruthy();
  });

  it('still renders for somebody who already played today', async () => {
    // A different screen with its own copy of the new props — and the one an
    // existing player would have hit first.
    h.todayScore = {
      date: '2026-08-12', uid: 'me', name: 'Me', totalStrokes: 20,
      holeStrokes: [4, 4, 4, 4, 4], totalPar: 18, scoreToPar: 2,
    };
    render(<DailyGolfGame />);
    await waitFor(() => expect(screen.getByText('Play for Fun')).toBeTruthy());
  });
});
