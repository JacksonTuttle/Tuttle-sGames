/**
 * placementRecap.test.jsx — the "Your Winnings" popup, and one game failing.
 *
 * Every placement in this app is paid the same way: the client works out what
 * it is owed, writes the coins, advances a watermark so it can never be paid
 * again — and then this modal is the ONLY thing that tells the player it
 * happened. There is no email, no notification, no ledger screen they would
 * think to check.
 *
 * WHICH MAKES THE FAILURE MODE HERE NASTIER THAN IT LOOKS. The coins are
 * already written by the time this renders. If the recap does not appear, the
 * money is in the account and nothing said so — and because the watermark
 * moved, it will never say so again. "I never got my tournament prize" and "I
 * was never told about my tournament prize" are indistinguishable from the
 * player's side, and only one of them is a payment bug.
 *
 * The settlers were gathered with a bare `Promise.all` and no catch, so ONE
 * rejecting settler discarded the other four results. Every settler traps its
 * own errors today, so nothing was visibly broken — it was a trap set for
 * whichever one grew a throw first.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';

const h = vi.hoisted(() => ({ settle: {} }));

vi.mock('react-router-dom', () => ({
  useNavigate: () => () => {},
  useLocation: () => ({ state: null, pathname: '/games' }),
  Link: ({ children }) => <a>{children}</a>,
}));
vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), collection: () => ({}), query: () => ({}), where: () => ({}),
  orderBy: () => ({}), limit: () => ({}),
  getDoc: async () => ({ exists: () => false, data: () => ({}) }),
  getDocs: async () => ({ docs: [], empty: true, forEach: () => {} }),
  onSnapshot: (_r, next) => {
    if (typeof next === 'function') next({ exists: () => false, data: () => ({}), docs: [], forEach: () => {} });
    return () => {};
  },
  setDoc: async () => {}, updateDoc: async () => {}, deleteDoc: async () => {},
  addDoc: async () => ({}), writeBatch: () => ({ set: () => {}, update: () => {}, commit: async () => {} }),
  runTransaction: async () => {}, increment: (n) => n, serverTimestamp: () => 'TS',
  arrayUnion: (...a) => a, arrayRemove: (...a) => a, deleteField: () => null,
  Timestamp: { now: () => ({ toMillis: () => Date.now() }) },
}));
vi.mock('../../utils/guest', async (io) => ({ ...(await io()), isGuest: () => false }));
vi.mock('../../utils/admin', async (io) => ({ ...(await io()), isAdmin: () => false }));
// No daily bonus waiting — it renders IN FRONT of the winnings recap, and a
// test that forgot that would be reading an empty screen and calling it a bug.
vi.mock('../../utils/coins', async (io) => {
  const real = await io();
  return {
    ...real,
    listenUserCoins: (uid, cb) => { cb({ coins: 500, lastBonusDate: real.bonusDateStr(), bonusStreak: 3 }); return () => {}; },
  };
});

// Each settler answers from the fixture, or throws if the fixture says to.
const settler = (key) => async () => {
  const v = h.settle[key];
  if (v instanceof Error) throw v;
  return v ?? null;
};
vi.mock('../../utils/golfTournamentStore', async (io) => ({
  ...(await io()), settleTournamentPrizes: (...a) => settler('golfTournament')(...a),
}));
vi.mock('../../utils/dailyGolf', async (io) => ({
  ...(await io()),
  settleDailyPlacements: (...a) => settler('dailyGolf')(...a),
  settleWeeklyPlacements: (...a) => settler('weeklyGolf')(...a),
}));
vi.mock('../../utils/dailyRacer', async (io) => ({
  ...(await io()), settleDailyRacerPlacements: (...a) => settler('dailyRacer')(...a),
}));
vi.mock('../../utils/dailyWordHunt', async (io) => ({
  ...(await io()), settleDailyWordHuntPlacements: (...a) => settler('dailyWordHunt')(...a),
}));

const { default: GamesPage } = await import('../../pages/GamesPage');

const draw = async () => {
  const out = render(<GamesPage />);
  await act(async () => {});
  return out;
};
const recap = (c) => c.querySelector('.games-win-list');
const rows = (c) => [...c.querySelectorAll('.games-win-row')].map(r => r.textContent);

beforeEach(() => {
  localStorage.clear();
  h.settle = {};
});

describe('the winnings recap', () => {
  it('TELLS A PLAYER THEY WERE PAID FOR MAKING THE CUT', async () => {
    // The tournament is the only one of these that pays for something that is
    // not a placing, so it is the one whose wording can go missing.
    h.settle.golfTournament = { wins: 0, seconds: 0, thirds: 0, cuts: 1, coins: 10000 };
    const { container } = await draw();
    expect(recap(container), 'nothing told the player about their prize').toBeTruthy();
    expect(container.textContent).toMatch(/Golf Tournament/);
    expect(container.textContent).toMatch(/making the cut once/);
    expect(container.textContent).toMatch(/10,000/);
  });

  it('adds up a champion who also made the cut', async () => {
    h.settle.golfTournament = { wins: 1, seconds: 0, thirds: 0, cuts: 1, coins: 260000 };
    const { container } = await draw();
    expect(container.textContent).toMatch(/winning once/);
    expect(container.textContent).toMatch(/making the cut once/);
    expect(container.textContent).toMatch(/260,000/);
  });

  it('lists every game placed in, in one popup', async () => {
    h.settle.dailyGolf = { wins: 1, seconds: 0, thirds: 0, coins: 500 };
    h.settle.golfTournament = { wins: 0, seconds: 1, thirds: 0, cuts: 1, coins: 60000 };
    const { container } = await draw();
    expect(rows(container)).toHaveLength(2);
    expect(container.textContent, 'the total is not the sum of the rows').toMatch(/60,500/);
  });

  it('ONE SETTLER FAILING DOES NOT SWALLOW THE REST', async () => {
    // The coins for the others are already in the account by now. Losing the
    // recap means being paid in silence, once, for ever.
    h.settle.dailyRacer = new Error('permission-denied');
    h.settle.golfTournament = { wins: 0, seconds: 0, thirds: 0, cuts: 1, coins: 10000 };
    const { container } = await draw();
    expect(recap(container), 'one broken game hid a prize that was already paid').toBeTruthy();
    expect(container.textContent).toMatch(/Golf Tournament/);
  });

  it('says nothing at all when nothing was won', async () => {
    const { container } = await draw();
    expect(recap(container), 'a popup with no winnings in it').toBeFalsy();
  });
});
