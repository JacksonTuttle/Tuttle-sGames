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
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import fs from 'fs';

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
// The score screen renders the leaderboard, which subscribes to friend lists.
// Those reach Firestore directly, so they need stubbing too — the symptom
// otherwise is a bare `collection()` error from three components away.
vi.mock('../../utils/friends', () => ({
  setActiveGame: vi.fn(), clearActiveGame: vi.fn(),
  listenFriendUids: (uid, cb) => { cb([]); return () => {}; },
  listenOutgoingRequests: (uid, cb) => { cb([]); return () => {}; },
  sendFriendRequest: vi.fn(),
}));
vi.mock('../../utils/dailyGolf', async (importOriginal) => {
  // Real course generation and real scoring — only the network is stubbed, so
  // a mistake in getFunHoles or the menu's own arithmetic still shows up here.
  const real = await importOriginal();
  return {
    ...real,
    // The real export is fetchTodayScore. This said fetchTodayGolfScore, so
    // the stub attached to nothing, the real function ran against a stub db,
    // and h.todayScore was never once read — which is how a test named "for
    // somebody who already played today" was quietly testing a player who had
    // not. A mock for a name that does not exist fails silently, every time.
    fetchTodayScore: async () => h.todayScore,
    fetchCourseOverride: async () => null,
    setCourseOverride: async () => {},
    settleDailyPlacements: async () => null,
    settleGolfHoleCoins: async () => {},
    awardFunGolfHole: async () => ({ paid: 45, earnedToday: 45, status: 'paid' }),
    fetchGolfFunEarnedToday: async () => 0,
    resetAllDailyGolfScores: async () => true,
    submitDailyGolfScore: async () => {},
    updateGolfStats: async () => {},
    listenDailyLeaderboard: (dateStr, cb) => { cb([]); return () => {}; },
  };
});

const { default: DailyGolfGame } = await import('../../pages/games/dailyGolf/DailyGolfGame');

beforeEach(() => { h.todayScore = null; });

describe('the mocks actually attach to something', () => {
  // Three of the names in the vi.mock above did not exist on the module. A
  // mock for a name that is not exported fails SILENTLY: the stub attaches to
  // nothing, the real function runs, and a test named "for somebody who
  // already played today" quietly tests a player who has not. Checked rather
  // than eyeballed, because that is a failure with no symptom.
  it('mocks only names the module really exports', async () => {
    const real = await vi.importActual('../../utils/dailyGolf');
    const src = fs.readFileSync('src/__tests__/components/dailyGolfRenders.test.jsx', 'utf8');
    const block = src.slice(src.indexOf("vi.mock('../../utils/dailyGolf'"),
      src.indexOf('const { default: DailyGolfGame }'));
    const mocked = [...block.matchAll(/^ {4}(\w+):/gm)].map(m => m[1]);
    expect(mocked.length).toBeGreaterThan(5);
    const phantom = mocked.filter(k => !(k in real));
    expect(phantom, `these stubs attach to nothing: ${phantom.join(', ')}`).toEqual([]);
  });
});

describe('the Daily Golf screen', () => {
  it('MOUNTS WITHOUT THROWING — the thing the blank screen failed at', async () => {
    const { container } = render(<DailyGolfGame />);
    await waitFor(() => expect(container.textContent).toMatch(/Golf/i));
    expect(container.querySelector('.dg-screen')).toBeTruthy();
  });

  it('reaches the menu, and keeps it about TODAY\'S round', async () => {
    // Practice Round and Play for Fun were stacked under the one attempt that
    // counts, which buried the thing the screen is for. Neither is lost: both
    // are one tap away on the score screen, and Play for Fun has its own
    // button on the Games page.
    render(<DailyGolfGame />);
    await waitFor(() => expect(screen.getByText(/Play Today's Course|Resume Round|View Your Score/)).toBeTruthy());
    expect(screen.queryByText('Play for Fun'), 'the menu still offers it').toBeNull();
    expect(screen.queryByText('Practice Round'), 'the menu still offers it').toBeNull();
    expect(screen.getByText('View Leaderboard')).toBeTruthy();
  });

  it('drops straight into a for-fun round when opened that way', async () => {
    // The Games page's own Play for Fun button routes here. Landing on the
    // daily's menu instead would be a dead end from a button that named the
    // mode — and this is a second entry point into the same component, which
    // is exactly the shape of thing that renders fine one way and throws the
    // other.
    // Waiting on the SCENE rather than on the menu button being absent: an
    // absence is true before the page has finished booting, so waitFor would
    // pass on the first tick and prove nothing.
    render(<DailyGolfGame startInFun />);
    await waitFor(() => expect(screen.getByTestId('scene')).toBeTruthy());
    expect(screen.queryByText('Play for Fun'), 'still on the menu').toBeNull();
  });

  it('does that for somebody who has already played today too', async () => {
    h.todayScore = {
      date: '2026-08-12', uid: 'me', name: 'Me', totalStrokes: 20,
      holeStrokes: [4, 4, 4, 4, 4], totalPar: 18, scoreToPar: 2,
    };
    render(<DailyGolfGame startInFun />);
    await waitFor(() => expect(screen.getByTestId('scene')).toBeTruthy());
  });

  it('still offers both on the SCORE screen, which is where they live now', async () => {
    // This case used to set todayScore and assert on "Play for Fun", and it
    // passed — but boot lands on the MENU either way, so it was checking the
    // menu twice and never once reaching the screen it was named after.
    h.todayScore = {
      date: '2026-08-12', uid: 'me', name: 'Me', totalStrokes: 20,
      holeStrokes: [4, 4, 4, 4, 4], totalPar: 18, scoreToPar: 2,
    };
    render(<DailyGolfGame />);
    await waitFor(() => expect(screen.getByText('View Your Score')).toBeTruthy());
    fireEvent.click(screen.getByText('View Your Score'));
    await waitFor(() => expect(screen.getByText('Play for Fun')).toBeTruthy());
    expect(screen.getByText('Practice Round')).toBeTruthy();
  });
});
