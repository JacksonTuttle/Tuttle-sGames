/**
 * placementIds.test.js — the four placement games naming what they paid for.
 *
 * Daily Golf, Weekly Golf, the Daily Racer and Word Hunt all pay through one
 * helper, commitPlacements, and the recap popup on GamesPage refuses to
 * announce a prize it has already announced. It recognises one by the period
 * the settle hands back — the day or the week.
 *
 * WITH NO PERIOD THE CHECK IS INERT. `unannounced` lets a nameless row through
 * on purpose, because a prize dropped in silence is worse than one announced
 * twice — so a helper that stopped naming its periods would quietly restore
 * the repeat it was built to stop, and nothing else in the suite would notice.
 * That is what this file is for.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ user: {}, updates: [] }));

vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  doc: (db, col, id) => ({ col, id }),
  collection: () => ({}), query: () => ({}), where: () => ({}), orderBy: () => ({}),
  limit: () => ({}), onSnapshot: () => () => {}, getDoc: async () => ({ exists: () => false, data: () => ({}) }),
  getDocs: async () => ({ docs: [] }), setDoc: async () => {}, updateDoc: async () => {},
  increment: (n) => ({ __inc: n }), serverTimestamp: () => 'ts',
  runTransaction: async (db, fn) => fn({
    get: async () => ({ exists: () => true, data: () => h.user }),
    update: (ref, payload) => { h.updates.push(payload); },
  }),
}));

const { commitPlacements } = await import('../../utils/golf/dailyGolf');

const PAYOUTS = { 1: 500, 2: 300, 3: 150 };
const FIELDS = { wins: 'golfWins', seconds: 'golfRunnerUps', thirds: 'golfThirds' };

const settle = (periods) => commitPlacements({
  uid: 'me', periods, throughField: 'golfPlacementsThrough', fields: FIELDS, payouts: PAYOUTS,
});

beforeEach(() => { h.user = {}; h.updates = []; });

describe('what a placement payout says it paid for', () => {
  it('NAMES THE DAY IT PAID, so the popup can tell one win from another', async () => {
    const earned = await settle([{ period: '2026-08-21', rank: 1 }]);
    expect(earned.ids, 'the prize came back with no name on it').toEqual(['2026-08-21']);
  });

  it('names every period in a catch-up, not just the last', async () => {
    const earned = await settle([
      { period: '2026-08-19', rank: 2 },
      { period: '2026-08-20', rank: 3 },
      { period: '2026-08-21', rank: 1 },
    ]);
    expect(earned.ids).toEqual(['2026-08-19', '2026-08-20', '2026-08-21']);
    // The rest of the row still adds up — a fixture that paid nothing would
    // make the line above true and meaningless.
    expect(earned.coins).toBe(PAYOUTS[1] + PAYOUTS[2] + PAYOUTS[3]);
  });

  it('names them as strings, which is what the popup compares', async () => {
    // A week is a number in some of these tables. Two ids that are equal but
    // not the same type never match, so the popup would announce every week
    // for ever and the check would look like it was working.
    const earned = await settle([{ period: 12, rank: 1 }]);
    expect(earned.ids).toEqual(['12']);
  });

  it('leaves periods already behind the watermark out of it', async () => {
    // Naming one that was not paid this time would teach the popup to stay
    // quiet about a prize somebody has not been told about yet.
    h.user = { golfPlacementsThrough: '2026-08-20' };
    const earned = await settle([
      { period: '2026-08-19', rank: 1 },
      { period: '2026-08-21', rank: 1 },
    ]);
    expect(earned.ids).toEqual(['2026-08-21']);
  });
});
