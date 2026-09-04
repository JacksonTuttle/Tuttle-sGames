/**
 * placementSettlersGone.test.jsx — the home screen when a deploy has taken its
 * chunks away underneath it.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "Importing a module script failed.", `where: promise`, route `/home`, twice,
 * on build 2.104.3.0 — a build that had been replaced on gh-pages four hours
 * before the first of the two. `where: promise` means the rejection reached
 * `window.onunhandledrejection`, so the app filed a crash report about its own
 * deploy having happened.
 *
 * GamesPage is the worst of the three places that could do that. It started the
 * placement settlers with a bare `const placementSettlers = import(...)` and
 * then hung a chain of `.then`s off it with NO REJECTION HANDLER ANYWHERE — so
 * a chunk that would not load had nowhere at all to go.
 *
 * placementRecap.test.jsx covers this chain when the settlers load. This file
 * covers the case where they never arrive, which is why the mock lives in its
 * own file: `vi.mock` is per module registry, and a placementSettlers that
 * always throws would take every recap test in that file with it.
 *
 * ── WHAT IS ASSERTED, AND WHY IT IS NODE'S HANDLER AND NOT jsdom's ──────────
 *
 * jsdom does not turn a real rejected promise into a `window`
 * 'unhandledrejection' event, so asserting against the app's own logger here
 * would prove nothing — it would pass whether or not the chain holds the
 * rejection. node's `unhandledRejection` fires on the same rule the browser
 * uses, so that is what is listened to.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, act } from '@testing-library/react';

/** Through globalThis because eslint configures the BROWSER globals for src/,
 *  which is right — everything else here really does run in one. A bare
 *  `process` is a lint error and the lint gate is a one-directional ratchet. */
const proc = globalThis.process;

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
vi.mock('../../utils/social/guest', async (io) => ({ ...(await io()), isGuest: () => false }));
vi.mock('../../utils/social/admin', async (io) => ({ ...(await io()), isAdmin: () => false }));
vi.mock('../../utils/economy/coins', async (io) => {
  const real = await io();
  return {
    ...real,
    listenUserCoins: (uid, cb) => {
      cb({ coins: 500, lastBonusDate: real.bonusDateStr(), bonusStreak: 3 });
      return () => {};
    },
  };
});

/**
 * The chunk is gone. A factory that throws is how a module registry says
 * "this import rejects" — which is exactly what a 404 on a hashed asset does,
 * with the same wording Safari used in the report.
 */
vi.mock('../../utils/placementSettlers', () => {
  throw new Error('Importing a module script failed.');
});

const { default: GamesPage } = await import('../../pages/GamesPage');

describe('the placement settlers chunk is no longer on the server', () => {
  it('DOES NOT FILE A CRASH REPORT ABOUT THE DEPLOY', async () => {
    const seen = [];
    const onUnhandled = reason => seen.push(reason);
    proc.on('unhandledRejection', onUnhandled);
    try {
      render(<GamesPage />);
      // The same six flushes placementRecap.test.jsx uses: the chain is
      // import() -> allSettled -> the recap write, and one flush only gets as
      // far as the import. Here it has to get past the import's REJECTION,
      // which is a turn later again.
      for (let i = 0; i < 6; i++) await act(async () => {});
      // One macrotask, which is where node decides a rejection was nobody's.
      await new Promise(resolve => setTimeout(resolve, 0));
    } finally {
      proc.off('unhandledRejection', onUnhandled);
    }

    expect(
      seen.map(e => e?.message),
      'the chunk failure reached window.onunhandledrejection — this is the reported fault',
    ).toEqual([]);
  });

  it('still draws the games menu — a missing recap is not a broken screen', async () => {
    // The prizes are watermarked on the player's own document, so nothing is
    // lost by not settling this visit; the next one settles it. What would be
    // unforgivable is the home screen not coming up.
    const { container } = render(<GamesPage />);
    for (let i = 0; i < 6; i++) await act(async () => {});

    expect(container.querySelectorAll('.game-btn').length, 'the games menu did not render').toBeGreaterThan(0);
  });
});
