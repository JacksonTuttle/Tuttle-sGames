/**
 * dailyBonusStreak.test.jsx — a failed claim must not cost you the streak.
 *
 * THE REPORT: "people's daily streak has gone away and went back to 1."
 *
 * There were two causes and the bigger one is fixed in coins.js — a cached read
 * that made the claim compute the streak from a stale document. This file is
 * the SECOND one, in the modal.
 *
 * The modal marked the day handled the instant the call RETURNED, one line
 * above the check for whether anything had actually happened. Being precise
 * about which failures that covered, because it is narrower than it looks and
 * the sabotage run says so: a claim that THREW already left the day claimable,
 * because the mark sits inside the try. The hole was a call that resolved with
 * `claimed: false` — and the old claim resolved that way for EVERY refusal,
 * since it translated any permission-denied into "already claimed today". So a
 * refusal that had nothing to do with the day being finished shut the modal,
 * `lastBonusDate` was never written, and the next day found a two-day gap and
 * started the streak again at 1.
 *
 * That is why it is worth its own file: the damage is not done on the day it
 * goes wrong. Nothing is visibly broken at the time. It surfaces the NEXT day,
 * as a streak that "just went away", with nothing connecting it to the tap that
 * caused it.
 *
 * What is checked is the second tap: after a failure, is the bonus still
 * claimable? Whether the error text is right matters far less than whether the
 * day survived.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';

const h = vi.hoisted(() => ({ result: null, throws: null, calls: 0, doc: {} }));

vi.mock('react-router-dom', () => ({
  useNavigate: () => () => {},
  useLocation: () => ({ state: null, pathname: '/games' }),
  Link: ({ children }) => <a>{children}</a>,
}));
vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
// GamesPage reaches into Firestore through half a dozen helpers on mount
// (placements, challenges, friends). None of it is what this file is about, so
// it is all stubbed to inert — a live collection() call is the only thing
// standing between the render and the modal under test.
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
vi.mock('../../utils/social/guest', async (io) => ({ ...(await io()), isGuest: () => false }));
vi.mock('../../utils/social/admin', async (io) => ({ ...(await io()), isAdmin: () => false }));

vi.mock('../../utils/economy/coins', async (io) => {
  const real = await io();
  return {
    ...real,
    listenUserCoins: (uid, cb) => { cb({ coins: 500, ...h.doc }); return () => {}; },
    claimDailyBonus: async () => {
      h.calls += 1;
      if (h.throws) throw h.throws;
      return h.result;
    },
  };
});

const { default: GamesPage } = await import('../../pages/GamesPage');
const { bonusDateStr } = await import('../../utils/economy/coins');

const yesterdayStr = () => {
  const [y, m, d] = bonusDateStr().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
};

const claimBtn = () => [...document.querySelectorAll('button')]
  .find(b => /Claim [\d,]+ Coins/.test(b.textContent));

const tap = async () => { await act(async () => { claimBtn().click(); }); };

beforeEach(() => {
  localStorage.clear();
  h.calls = 0;
  h.throws = null;
  h.result = { claimed: true, amount: 12800, streak: 8 };
  // A live 7-day streak, claimed yesterday — everything to lose.
  h.doc = { lastBonusDate: yesterdayStr(), bonusStreak: 7 };
});

describe('the daily bonus modal when the claim does not land', () => {
  it('OFFERS THE CLAIM, showing the streak it is about to extend', async () => {
    render(<GamesPage />);
    await act(async () => {});
    expect(claimBtn(), 'no claim button — the rest of this file proves nothing').toBeTruthy();
    expect(document.body.textContent).toMatch(/Day 8 streak/);
  });

  it('KEEPS THE BONUS CLAIMABLE WHEN THE CLAIM THROWS', async () => {
    // Not the regression — a throw always skipped the mark, because it sits
    // inside the try. Here to hold that true, since the fix moved the mark and
    // the obvious way to get it wrong is to move it into the catch as well.
    h.throws = Object.assign(new Error('network'), { code: 'unavailable' });
    render(<GamesPage />);
    await act(async () => {});
    await tap();
    expect(claimBtn(), 'a failed claim burned the day').toBeTruthy();
    expect(localStorage.getItem('dailyBonusHandled_me'),
      'the day was marked done despite the failure').not.toBe(bonusDateStr());
  });

  it('LETS THE SECOND TAP SUCCEED — the half that saves the streak', async () => {
    // What actually matters to the player. One flaky tap must cost a retry,
    // not a fortnight.
    h.throws = Object.assign(new Error('network'), { code: 'unavailable' });
    render(<GamesPage />);
    await act(async () => {});
    await tap();
    h.throws = null;
    await tap();
    expect(h.calls).toBe(2);
    expect(claimBtn(), 'the modal stayed open after a successful claim').toBeFalsy();
    expect(document.body.textContent).toMatch(/12,800/);
  });

  it('SAYS THE STREAK IS SAFE rather than blaming nothing at all', async () => {
    h.throws = Object.assign(new Error('network'), { code: 'unavailable' });
    render(<GamesPage />);
    await act(async () => {});
    await tap();
    expect(document.body.textContent).toMatch(/streak is safe/i);
  });

  it('KEEPS IT CLAIMABLE WHEN THE CALL FAILS WITHOUT THROWING', async () => {
    // THE ACTUAL REGRESSION. A resolved result that did not claim and is not a
    // finished day — which is what every refusal used to look like, because the
    // claim reported them all as "already claimed today". The modal closed in
    // silence and the streak died overnight.
    h.result = { claimed: false, reason: 'denied' };
    render(<GamesPage />);
    await act(async () => {});
    await tap();
    expect(claimBtn(), 'a refused claim burned the day').toBeTruthy();
    expect(document.body.textContent).toMatch(/tap again/i);
  });

  it('DOES CLOSE for a day that is genuinely already claimed', async () => {
    // The inverted half. "Keep it open on failure" must not become "never
    // closes", or the modal blocks the page for somebody whose coins are
    // already banked from another device.
    h.result = { claimed: false, reason: 'already' };
    render(<GamesPage />);
    await act(async () => {});
    await tap();
    expect(claimBtn(), 'the modal will not close on an already-claimed day').toBeFalsy();
    expect(localStorage.getItem('dailyBonusHandled_me')).toBe(bonusDateStr());
  });

  it('DOES CLOSE for a guest, who has no balance to pay into', async () => {
    h.result = { claimed: false, reason: 'guest' };
    render(<GamesPage />);
    await act(async () => {});
    await tap();
    expect(claimBtn()).toBeFalsy();
  });
});
