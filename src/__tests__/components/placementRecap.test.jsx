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

const h = vi.hoisted(() => ({ settle: {}, bonusReady: false }));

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
    // `lastBonusDate` of today means the bonus is already claimed, so its
    // modal stays down; clearing it makes the bonus ready and puts that modal
    // in front of the recap.
    listenUserCoins: (uid, cb) => {
      cb({ coins: 500, lastBonusDate: h.bonusReady ? '2020-01-01' : real.bonusDateStr(), bonusStreak: 3 });
      return () => {};
    },
  };
});

// Each settler answers from the fixture: a value, an Error to throw, or a
// function — which is how a ONE-SHOT settle is expressed, since settling is a
// write and the second ask correctly finds nothing owed.
const settler = (key) => async () => {
  const v = h.settle[key];
  if (v instanceof Error) throw v;
  if (typeof v === 'function') return v();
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
const heading = (c) => c.querySelector('.games-bonus-title')?.textContent?.trim();

beforeEach(() => {
  localStorage.clear();
  h.settle = {};
  h.bonusReady = false;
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
    // The heading NAMES the game when there is only one. Asserted separately
    // from the body because the row underneath also says "Golf Tournament", so
    // a blank heading passes a textContent match and looks fine in the diff.
    expect(heading(container), 'the popup had no title').toBe('Golf Tournament');
  });

  it('titles a multi-game recap generically', async () => {
    h.settle.dailyGolf = { wins: 1, seconds: 0, thirds: 0, coins: 500 };
    h.settle.golfTournament = { wins: 0, seconds: 0, thirds: 0, cuts: 1, coins: 10000 };
    const { container } = await draw();
    expect(heading(container)).toBe('Your Winnings');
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

/**
 * ── THE TELLING HAS TO OUTLIVE THE SCREEN ───────────────────────────────────
 *
 * Settling is a WRITE. By the time the recap could render, the coins are in
 * the account and the watermark has moved — so the settle is a one-shot: ask
 * again and it correctly answers "nothing owed".
 *
 * That made the announcement a race. The queue lived in component state, and
 * anything that took this screen away before the settle resolved threw the
 * only copy away: switching to Friends, the app being backgrounded mid-flight,
 * a slow read finishing after a tap. The player was paid, in full, and never
 * told — and could never be told afterwards, because the money is indeed
 * already theirs and the watermark says so.
 *
 * It is worst for the tournament, whose prize is the largest in the game and
 * arrives three days after the round that earned it, so there is nothing on
 * screen to connect it to. "I made the cut and never got anything" is what
 * this looks like from the outside, and the coins are sitting right there.
 *
 * So an unclaimed recap is written down, and survives until it is actually
 * dismissed.
 */
describe('an unclaimed recap survives leaving the page', () => {
  /** Settles once, like the real thing: the watermark has moved by the second
   *  ask, so it answers null from then on. */
  const settlesOnce = (earned) => {
    let done = false;
    return () => { if (done) return null; done = true; return earned; };
  };
  const CUT = { wins: 0, seconds: 0, thirds: 0, cuts: 1, coins: 10000 };

  it('SHOWS THE PRIZE ON THE NEXT VISIT when the first one was cut short', async () => {
    h.settle.golfTournament = settlesOnce(CUT);
    // Opened the Games tab and moved on before the settle came back. The coins
    // are written by then either way — only the telling was lost.
    const first = render(<GamesPage />);
    first.unmount();
    await act(async () => {});

    const { container } = await draw();
    expect(recap(container), 'the player was paid and never told').toBeTruthy();
    expect(container.textContent).toMatch(/making the cut once/);
    expect(container.textContent).toMatch(/10,000/);
  });

  it('SHOWS IT ONCE AND THEN STOPS, WITHOUT NEEDING A TAP', async () => {
    // THE REPORT: "I have gotten that pop up like a lot of times."
    //
    // This screen remounts every time you switch tabs, so requiring the button
    // meant anybody who read the popup and went back to Friends got it again,
    // and again. What was meant to stop a prize being paid in silence turned
    // into the same congratulation on every visit.
    h.settle.golfTournament = settlesOnce(CUT);
    const first = await draw();
    expect(recap(first.container), 'it never appeared at all').toBeTruthy();
    first.unmount();                       // read it, went somewhere else

    const second = await draw();
    expect(recap(second.container), 'the same prize was announced twice').toBeFalsy();
  });

  it('DOES NOT MARK IT SHOWN WHILE THE DAILY BONUS IS IN FRONT OF IT', async () => {
    // The bonus modal renders over the top of this one. Clearing the record
    // while it is underneath would be the silent payment again, by another
    // route — so the "shown" test has to mean shown, not merely mounted.
    h.settle.golfTournament = settlesOnce(CUT);
    h.bonusReady = true;
    const first = await draw();
    expect(recap(first.container), 'the recap rendered through the bonus modal').toBeFalsy();
    first.unmount();

    h.bonusReady = false;
    const second = await draw();
    expect(recap(second.container), 'a prize was lost behind the daily bonus').toBeTruthy();
  });

  it('STOPS SHOWING IT once the player has actually dismissed it', async () => {
    h.settle.golfTournament = settlesOnce(CUT);
    const first = await draw();
    expect(recap(first.container)).toBeTruthy();
    await act(async () => {
      [...first.container.querySelectorAll('button')]
        .find(b => /Nice!/.test(b.textContent)).click();
    });
    first.unmount();

    const { container } = await draw();
    expect(recap(container), 'a dismissed recap came back').toBeFalsy();
  });

  it('files the record under the player it belongs to', async () => {
    h.settle.golfTournament = settlesOnce(CUT);
    const first = render(<GamesPage />);
    first.unmount();
    await act(async () => {});
    expect(Object.keys(localStorage).filter(k => k.startsWith('placementRecap_')))
      .toEqual(['placementRecap_me']);
  });

  it('keeps a prize waiting while the daily bonus is in front of it', async () => {
    // The bonus modal renders over the top of this one. A recap that expired
    // while it was covered would be the same silent payment by another route.
    h.settle.golfTournament = settlesOnce(CUT);
    const first = render(<GamesPage />);
    first.unmount();
    await act(async () => {});
    const { container } = await draw();
    expect(recap(container)).toBeTruthy();
  });
});
