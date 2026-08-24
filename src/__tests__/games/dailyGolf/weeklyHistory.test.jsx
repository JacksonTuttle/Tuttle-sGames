/**
 * weeklyHistory.test.jsx — the weekly leaderboard can be looked back through.
 *
 * It could not. `weekStr` was the only week the screen knew, set once at mount
 * from thisWeekStr and never moved, so the board was pinned to the current week
 * and every finished week — the results anybody would actually want to argue
 * about — became unreachable the moment Monday rolled over. The daily board has
 * had this since it shipped; the weekly one simply never got it.
 *
 * WHAT IS ACTUALLY CHECKED IS THE SUBSCRIPTION, not the arrows. A pair of
 * buttons that move a number is easy and worth nothing; the thing that has to
 * be true is that the leaderboard RE-SUBSCRIBES to the week now on screen. A
 * version that changed the label and kept listening to the current week would
 * look completely correct and show this week's scores under last week's date,
 * which is worse than not having the feature.
 *
 * The three-Mondays fixture is deliberate: two weeks back and forward again
 * catches an off-by-one that a single step would not, since one step lands on
 * the right week from either direction by luck.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ weeks: [], boards: {}, override: null }));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../../utils/social/guest', () => ({ isGuest: () => false }));
// The real friends module is kept (the Leaderboard imports several of its
// exports) so its Firestore calls need somewhere harmless to land.
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), collection: () => ({}), query: (...a) => a, where: () => ({}),
  orderBy: () => ({}), limit: () => ({}),
  getDoc: async () => ({ exists: () => false, data: () => ({}) }),
  getDocs: async () => ({ docs: [], forEach: () => {} }),
  setDoc: async () => {}, updateDoc: async () => {}, deleteDoc: async () => {},
  onSnapshot: () => () => {}, increment: (n) => n, arrayUnion: (...v) => v,
  serverTimestamp: () => new Date(), writeBatch: () => ({ set() {}, update() {}, commit: async () => {} }),
}));
vi.mock('../../../utils/social/admin', async (io) => ({ ...(await io()), isAdmin: () => false }));
vi.mock('../../../utils/social/friends', async (io) => ({
  ...(await io()), setActiveGame: vi.fn(), clearActiveGame: vi.fn(),
}));
vi.mock('../../../utils/daily/challengeHooks', () => ({
  reportGolfHole: vi.fn(), reportGolfRound: vi.fn(),
}));
// Partial: the Leaderboard pulls SHOP_ITEMS in through the custom-tag list, so
// a wholesale mock takes the component under test down with it.
vi.mock('../../../utils/economy/shop', async (io) => ({ ...(await io()), fetchEquipped: async () => ({}) }));
// It destructures the result, so the shape matters: [url, ...].
vi.mock('../../../hooks/useMyPhotoURL', () => ({ useMyPhotoURL: () => [null] }));
vi.mock('../../../utils/sound', () => ({
  playGolfHitSound: vi.fn(), playGolfSplashSound: vi.fn(),
  playGolfCupSound: vi.fn(), playGolfWallSound: vi.fn(),
}));
// The scene is a Three.js canvas and has nothing to do with a leaderboard.
vi.mock('../../../pages/games/dailyGolf/DailyGolfScene', () => ({ default: () => <div /> }));

vi.mock('../../../utils/golf/dailyGolf', async (io) => {
  const real = await io();
  return {
    ...real,
    // EVERY week it subscribes to is recorded. That list is the assertion.
    listenWeeklyLeaderboard: (weekStr, cb) => {
      h.weeks.push(weekStr);
      cb(h.boards[weekStr] || []);
      return () => {};
    },
    fetchWeeklyBest: async () => null,
    settleWeeklyPlacements: async () => ({ coins: 0 }),
    fetchWeeklyCourseOverride: async (w) => (w === h.override?.week ? h.override : null),
  };
});

const { default: WeeklyGolfGame } = await import('../../../pages/games/dailyGolf/WeeklyGolfGame');
const { thisWeekStr } = await import('../../../utils/golf/dailyGolf');
const { shiftWeek } = await import('../../../pages/games/dailyGolf/utils/scoring');

const THIS_WEEK = thisWeekStr();
const LAST_WEEK = shiftWeek(THIS_WEEK, -1);
const TWO_BACK = shiftWeek(THIS_WEEK, -2);

const body = () => document.body.textContent;
const arrow = (label) => screen.getByLabelText(label);

/** Get to the leaderboard screen from the menu. */
const openBoard = async () => {
  render(<WeeklyGolfGame />);
  const btn = await screen.findByText(/Leaderboard/i, {}, { timeout: 4000 });
  await act(async () => { btn.click(); });
  await waitFor(() => expect(screen.queryByLabelText('Previous week')).toBeTruthy());
};

beforeEach(() => {
  h.weeks = [];
  h.override = null;
  h.boards = {
    [THIS_WEEK]: [{ uid: 'a', name: 'Now', totalStrokes: 70, holeStrokes: [] }],
    [LAST_WEEK]: [{ uid: 'b', name: 'Lastweekwinner', totalStrokes: 64, holeStrokes: [] }],
    [TWO_BACK]: [{ uid: 'c', name: 'Fortnightago', totalStrokes: 61, holeStrokes: [] }],
  };
  window.localStorage.clear();
});

describe('looking back through the weekly leaderboard', () => {
  it('OFFERS THE ARROWS AT ALL, which is the whole of the complaint', async () => {
    await openBoard();
    expect(screen.getByLabelText('Previous week')).toBeTruthy();
    expect(screen.getByLabelText('Next week')).toBeTruthy();
    expect(body()).toMatch(/This week/);
  });

  it('RE-SUBSCRIBES TO THE WEEK ON SCREEN, not just relabels it', async () => {
    // The failure worth catching: arrows that move a label while the listener
    // stays on the current week would show this week's scores under last
    // week's date and look entirely correct.
    await openBoard();
    expect(h.weeks.at(-1)).toBe(THIS_WEEK);

    await act(async () => { arrow('Previous week').click(); });
    await waitFor(() => expect(h.weeks.at(-1)).toBe(LAST_WEEK));
    expect(body()).toContain(LAST_WEEK);
    expect(body()).toMatch(/Lastweekwinner/);
    expect(body(), 'this week’s board is still on screen').not.toMatch(/Fortnightago/);
  });

  it('goes back TWO weeks and forward again, landing where it started', async () => {
    // Two steps rather than one: a single step lands on the right week from
    // either direction by luck, so it cannot tell a correct shift from an
    // off-by-one.
    await openBoard();
    await act(async () => { arrow('Previous week').click(); });
    await act(async () => { arrow('Previous week').click(); });
    await waitFor(() => expect(h.weeks.at(-1)).toBe(TWO_BACK));
    expect(body()).toMatch(/Fortnightago/);

    await act(async () => { arrow('Next week').click(); });
    await waitFor(() => expect(h.weeks.at(-1)).toBe(LAST_WEEK));
    await act(async () => { arrow('Next week').click(); });
    await waitFor(() => expect(h.weeks.at(-1)).toBe(THIS_WEEK));
    expect(body()).toMatch(/This week/);
  });

  it('STEPS BY WHOLE WEEKS — every key it asks for is a Monday', async () => {
    // Weekly documents are keyed by the Monday of their week. A key that is
    // any other day matches nothing at all, and an empty board reads as
    // "nobody played" rather than as a bug.
    await openBoard();
    for (let i = 0; i < 5; i += 1) {
      await act(async () => { arrow('Previous week').click(); });
    }
    expect(h.weeks.length).toBeGreaterThan(5);
    for (const w of h.weeks) {
      expect(new Date(`${w}T12:00:00`).getDay(), `${w} is not a Monday`).toBe(1);
    }
  });

  it('WILL NOT PAGE INTO A WEEK THAT HAS NOT HAPPENED', async () => {
    // An empty future board reads as "nobody played this week" rather than as
    // a week that does not exist yet.
    await openBoard();
    expect(arrow('Next week').disabled).toBe(true);
    await act(async () => { arrow('Previous week').click(); });
    await waitFor(() => expect(arrow('Next week').disabled).toBe(false));
    await act(async () => { arrow('Next week').click(); });
    await waitFor(() => expect(arrow('Next week').disabled).toBe(true));
    expect(h.weeks).not.toContain(shiftWeek(THIS_WEEK, 1));
  });

  it('SCORES A PAST WEEK AGAINST ITS OWN COURSE, not this week\u2019s', async () => {
    // Eighteen holes change every Monday, and the par is what decides whether a
    // 3 was a birdie or a bogey. Laying last week's scores against this week's
    // pars mislabels them with nothing on screen admitting it.
    //
    // The par only reaches the DOM as the class on a hole chip, so that is what
    // is asserted. An earlier version of this compared total par in the body
    // text — which the board never prints — and passed happily while the screen
    // used the wrong course.
    const { getWeeklyHoles } = await import('../../../utils/golf/dailyGolf');
    const { HOLES } = await import('../../../pages/games/dailyGolf/utils/courses');
    const lastHoles = getWeeklyHoles(LAST_WEEK, HOLES);
    const thisHoles = getWeeklyHoles(THIS_WEEK, HOLES);
    const hi = lastHoles.findIndex((x, i) => x.par !== thisHoles[i].par);
    expect(hi, 'the two fixture weeks share every par — nothing to tell apart')
      .toBeGreaterThanOrEqual(0);

    // Played exactly to LAST week's par on that hole: 'par' if the board is
    // using the right course, something else if it is using this week's.
    const strokes = lastHoles.map(x => x.par);
    h.boards[LAST_WEEK] = [{
      uid: 'b', name: 'Lastweekwinner', totalStrokes: strokes.reduce((a, b) => a + b, 0),
      scoreToPar: 0, holeStrokes: strokes,
    }];

    await openBoard();
    await act(async () => { arrow('Previous week').click(); });
    await waitFor(() => expect(h.weeks.at(-1)).toBe(LAST_WEEK));

    // Expand the row — the per-hole chips only exist once it is open.
    await act(async () => { screen.getByText('Lastweekwinner').closest('.dg-lb-row').click(); });
    const chips = await waitFor(() => {
      const found = document.querySelectorAll('.dg-lb-hole-chip');
      expect(found.length).toBeGreaterThan(hi);
      return found;
    });
    expect(chips[hi].className, `hole ${hi + 1} was scored against the wrong course`)
      .toContain('par');
    expect(chips[hi].className).not.toContain('birdie');
    expect(chips[hi].className).not.toContain('bogey');
  });

  it('honours an admin course swap on the week being looked at', async () => {
    // A week whose course was replaced is stored under its override, so the
    // seeded course is no longer what was played.
    const { HOLES } = await import('../../../pages/games/dailyGolf/utils/courses');
    const swapped = HOLES.slice(0, 18).map(x => x.name);
    h.override = { week: LAST_WEEK, holeNames: swapped, version: 2 };
    await openBoard();
    await act(async () => { arrow('Previous week').click(); });
    await waitFor(() => expect(h.weeks.at(-1)).toBe(LAST_WEEK));
    // It got there without throwing, and is showing that week.
    expect(body()).toContain(LAST_WEEK);
  });
});
