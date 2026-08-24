/**
 * ballPhaseWiring.test.jsx — the ball-phase handler is actually PLUGGED IN.
 *
 * ── WHY THIS FILE EXISTS ────────────────────────────────────────────────────
 *
 * `ballPhase.test.js` tests the handler hard: it saves under the right key, it
 * reads its refs at call time, it picks the next club, it commits nothing
 * before the first shot. Every one of those passes with the handler wired to
 * NOTHING.
 *
 * Measured, not guessed. Deleting `onBallPhase(phase)` from the scene's
 * `onPhaseChange` in BOTH DailyGolfGame and WeeklyGolfGame left the whole
 * suite green — 5,948 tests, no failures. In that state a round is never
 * saved, "Resume Round" has nothing to resume, the auto-club never fires and
 * the yardage readout never moves. Nothing on any screen would look wrong
 * until somebody reloaded mid-round and lost it.
 *
 * The gap is structural rather than careless: the handler fires when the ball
 * comes to rest inside a WebGL scene, jsdom has no WebGL, and every render
 * test in this repo therefore mocks that scene out with a `<div />`. A mock
 * that renders a div never calls `onPhaseChange`, so the wire between the
 * component and the handler is the one part no test could reach.
 *
 * ── WHAT THIS DOES INSTEAD ──────────────────────────────────────────────────
 *
 * The scene mock CAPTURES the `onPhaseChange` prop it is handed and this file
 * calls it. That exercises the real wire: the component builds the real
 * handler, passes it down, and the phase change runs it against the real
 * persistence layer. It fails if either caller is unwired.
 *
 * IT ALSO PINS THE SAVE KEY, which is the other thing nothing checked. The key
 * was THE ONE TOKEN that differed between the two copies of this screen before
 * they were merged, so it is the single most likely thing to be wrong now they
 * share a factory — and a wrong key is not a crash. It is a round that saves
 * successfully to somewhere nothing ever loads from, or worse, a tournament
 * round resumed as the weekly course and posted to the wrong board.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, screen, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ onPhase: null, gsRef: null, saved: [] }));

/**
 * The scene, as a component that keeps the callback instead of drawing.
 *
 * Captured on RENDER rather than on mount so the handler under test is the
 * current one — the components rebuild it on every render, and a stale
 * closure captured once at mount is exactly the bug ballPhase.test.js's
 * "reads its refs at call time" case is about.
 */
vi.mock('../../../pages/games/dailyGolf/DailyGolfScene', () => ({
  default: (props) => {
    h.onPhase = props.onPhaseChange;
    // The scene owns the game state; the handler reads `gsRef.current` at call
    // time. Taking the REAL ref rather than passing a fixture in is what makes
    // this end-to-end: the component built that state from its own course.
    h.gsRef = props.gsRef;
    return <div data-testid="scene" />;
  },
}));

vi.mock('../../../pages/games/dailyGolf/utils/persistence', async (io) => ({
  ...(await io()),
  saveProgress: (...a) => { h.saved.push(a); },
  loadProgress: () => null,
}));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../../utils/social/guest', async (io) => ({ ...(await io()), isGuest: () => false }));
vi.mock('../../../utils/social/friends', () => ({
  setActiveGame: vi.fn(), clearActiveGame: vi.fn(),
  listenFriendUids: (uid, cb) => { cb([]); return () => {}; },
  listenOutgoingRequests: (uid, cb) => { cb([]); return () => {}; },
  sendFriendRequest: vi.fn(),
}));
vi.mock('../../../hooks/useMyPhotoURL', () => ({ useMyPhotoURL: () => [null] }));
vi.mock('../../../utils/sound', () => ({
  playGolfHitSound: vi.fn(), playGolfSplashSound: vi.fn(),
  playGolfCupSound: vi.fn(), playGolfWallSound: vi.fn(), playTurnChime: vi.fn(),
}));
vi.mock('../../../utils/daily/challengeHooks', () => ({
  reportGolfHole: vi.fn(), reportGolfRound: vi.fn(),
}));
vi.mock('../../../utils/economy/shop', async (io) => ({ ...(await io()), fetchEquipped: async () => ({}) }));
vi.mock('../../../utils/golf/dailyGolf', async (io) => {
  const real = await io();
  return {
    ...real,
    fetchTodayScore: async () => null,
    fetchCourseOverride: async () => null,
    fetchWeeklyCourseOverride: async () => null,
    setCourseOverride: async () => {},
    settleDailyPlacements: async () => null,
    settleWeeklyPlacements: async () => null,
    settleGolfHoleCoins: async () => {},
    awardFunGolfHole: async () => ({ paid: 45, earnedToday: 45, status: 'paid' }),
    fetchGolfFunEarnedToday: async () => 0,
    submitDailyGolfScore: async () => {},
    submitWeeklyGolfScore: async () => {},
    fetchWeeklyBest: async () => null,
    updateGolfStats: async () => {},
    listenDailyLeaderboard: (d, cb) => { cb([]); return () => {}; },
    listenWeeklyLeaderboard: (w, cb) => { cb([]); return () => {}; },
  };
});
vi.mock('../../../utils/golf/golfTournamentStore', async (io) => ({
  ...(await io()),
  fetchRound: async () => [],
  fetchMyCard: async () => null,
  postRound: async () => ({ attempts: 1 }),
  forfeitAttempt: async () => {},
}));

const { default: DailyGolfGame } = await import('../../../pages/games/dailyGolf/DailyGolfGame');
const { default: WeeklyGolfGame } = await import('../../../pages/games/dailyGolf/WeeklyGolfGame');
const { todayDateStr, thisWeekStr } = await import('../../../utils/golf/dailyGolf');
const { tournamentIdFor, todayStr } = await import('../../../utils/golf/golfTournamentStore');
const { roundOn } = await import('../../../utils/golf/golfTournament');
const { roundSaveKey } = await vi.importActual('../../../pages/games/dailyGolf/utils/persistence');

/**
 * Get to the play screen and hand back the captured phase callback.
 *
 * The button text differs per screen and per state, so the caller names it.
 * Waits on the SCENE rather than on the button disappearing: the menu can be
 * gone for a moment while the course is still being built, and a callback
 * captured then is the one from the render before the round started.
 */
const play = async (el, buttonText = null) => {
  const { container } = render(el);
  // A TOURNAMENT ROUND OPENS ITSELF. There is no menu to tap through when the
  // player is in the round and has no half-finished card — the screen goes
  // straight to the first tee — so `buttonText` is null for that one and this
  // waits on the scene rather than on a button that never appears.
  if (buttonText) {
    await waitFor(() => {
      const btn = [...container.querySelectorAll('button')]
        .find(b => buttonText.test(b.textContent || ''));
      expect(btn, `no button matching ${buttonText}`).toBeTruthy();
    }, { timeout: 4000 });
    const btn = [...container.querySelectorAll('button')]
      .find(b => buttonText.test(b.textContent || ''));
    await act(async () => { btn.click(); });
  }
  await waitFor(() => expect(screen.queryByTestId('scene'),
    'never reached a course').toBeTruthy(), { timeout: 4000 });
  await act(async () => {});
  expect(h.onPhase, 'the scene was never handed a phase callback').toBeTruthy();
  return h.onPhase;
};

/**
 * Play a shot and let the ball stop.
 *
 * The stroke count is bumped on the state the COMPONENT built rather than a
 * fixture swapped in for it, because "nothing is saved before the first shot"
 * is a real rule of the handler and a fixture would let this pass while the
 * component's own state was never reached at all.
 */
const comeToRest = async (onPhase) => {
  expect(h.gsRef?.current, 'the screen never built a game state').toBeTruthy();
  h.gsRef.current.strokes = 1;
  await act(async () => { onPhase('idle'); });
};

beforeEach(() => { h.onPhase = null; h.saved = []; window.localStorage.clear(); });

describe('the daily round', () => {
  it('WIRES THE BALL-PHASE HANDLER TO THE SCENE AT ALL', async () => {
    // THE TEST THAT WAS MISSING. Cutting `onBallPhase(phase)` out of the
    // scene's onPhaseChange left the entire suite green — no saves, no
    // auto-club, no yardage, and nothing on screen to say so.
    const onPhase = await play(<DailyGolfGame />, /Play Today|Resume Round/);
    expect(typeof onPhase, 'onPhaseChange is not callable').toBe('function');
  });

  it('SAVES THE ROUND UNDER TODAY’S DATE when the ball stops', async () => {
    // And the key, which is the one token that differed between the two copies
    // of this screen before they shared a factory. A wrong key does not crash:
    // it saves to somewhere nothing ever loads from, so "Resume Round" simply
    // stops appearing and no test notices.
    const onPhase = await play(<DailyGolfGame />, /Play Today|Resume Round/);
    await comeToRest(onPhase);
    expect(h.saved.length, 'the ball came to rest and nothing was saved')
      .toBeGreaterThan(0);
    expect(h.saved.at(-1)[0], 'the daily saved under the wrong key')
      .toBe(todayDateStr());
  });
});

describe('the weekly round', () => {
  it('SAVES UNDER THE WEEK’S KEY, not the day’s', async () => {
    const onPhase = await play(<WeeklyGolfGame />, /Play This Week|Resume Round|Play Again/);
    await comeToRest(onPhase);
    expect(h.saved.length, 'the ball came to rest and nothing was saved')
      .toBeGreaterThan(0);
    expect(h.saved.at(-1)[0]).toBe(`week_${thisWeekStr()}`);
  });
});

describe('the tournament round', () => {
  it('SAVES UNDER THE TOURNAMENT AND THE ROUND, not the week', async () => {
    // The case with the most to lose. A tournament round resumed as the weekly
    // course posts eighteen holes to the wrong board — and the round number is
    // in the key for the same reason, so Round 2 is never resumed as Round 1.
    // A LIVE tournament, derived from the clock. A hardcoded id goes stale the
    // moment the calendar passes it, and the screen then renders "This
    // tournament is finished" instead of a course — a test that would have
    // started failing for a reason that has nothing to do with save keys.
    const tourId = tournamentIdFor(todayStr());
    // AND THE ROUND THAT IS ACTUALLY OPEN, for the same reason. The screen
    // refuses a round the schedule is not on, so a hardcoded round number
    // fails on two days out of every three — and it fails as "not your round",
    // which looks nothing like a save-key problem.
    const round = roundOn(todayStr(), tourId);
    // Through the cut, so the screen offers a course rather than explaining
    // why it will not. Round 1 ignores this; the later rounds do not.
    const me = [{ uid: 'me', name: 'Me', totalStrokes: 50 }];
    const tour = { tournamentId: tourId, round, qualifiers: { 1: me, 2: me } };
    const onPhase = await play(<WeeklyGolfGame tour={tour} onLeave={() => {}} />);
    await comeToRest(onPhase);
    expect(h.saved.length, 'the ball came to rest and nothing was saved')
      .toBeGreaterThan(0);
    expect(h.saved.at(-1)[0], 'a tournament round saved under the weekly key')
      .toBe(`tour_${tourId}_r${round}`);
    // The round number is IN the key, not implied by it — two rounds of the
    // same tournament must never resume each other.
    expect(h.saved.at(-1)[0]).toMatch(/_r[123]$/);
  });

  // ── THE ROUND NUMBER IN THE KEY, AT EVERY ROUND ──────────────────────────
  //
  // The render test above can only ever exercise the round the schedule is
  // actually on today, so on one day in three "every tournament round saves as
  // r1" passes it — a sabotage run found exactly that. The key is a pure
  // function precisely so this can be asked at all three.
  describe('the save key itself', () => {
    it('PUTS THE ROUND NUMBER IN, so two rounds never resume each other', () => {
      const keys = [1, 2, 3].map(r => roundSaveKey({ tournamentId: 'T', round: r }, 'W'));
      expect(new Set(keys).size, 'two rounds share a save slot').toBe(3);
      expect(keys).toEqual(['tour_T_r1', 'tour_T_r2', 'tour_T_r3']);
    });

    it('PUTS THE TOURNAMENT IN, so two tournaments never resume each other', () => {
      expect(roundSaveKey({ tournamentId: 'A', round: 1 }, 'W'))
        .not.toBe(roundSaveKey({ tournamentId: 'B', round: 1 }, 'W'));
    });

    it('KEEPS THE WEEKLY ROUND OUT OF THE TOURNAMENT’S SLOT', () => {
      // The failure with the biggest prize attached: a tournament round
      // resumed as the weekly course posts eighteen holes to the wrong board.
      expect(roundSaveKey(null, '2026-08-24')).toBe('week_2026-08-24');
      expect(roundSaveKey({ tournamentId: '2026-08-24', round: 1 }, '2026-08-24'))
        .not.toBe(roundSaveKey(null, '2026-08-24'));
    });

    it('gives every week its own slot', () => {
      expect(roundSaveKey(null, 'w1')).not.toBe(roundSaveKey(null, 'w2'));
    });
  });

  it('KEEPS THE THREE KEYS APART', async () => {
    // The property behind the three tests above, stated once: no two of these
    // screens may ever write to the same slot. Two that collided would resume
    // each other's rounds, which is the failure the key was built to prevent.
    const keys = new Set([
      todayDateStr(),
      `week_${thisWeekStr()}`,
      `tour_${tournamentIdFor(todayStr())}_r2`,
      `tour_${tournamentIdFor(todayStr())}_r1`,
    ]);
    expect(keys.size, 'two competitions share a save slot').toBe(4);
  });
});
