/**
 * tournamentPayout.test.js — the tournament paying itself.
 *
 * It used to announce what it owed and leave an admin to hand it over. What
 * decides that a prize is paid ONCE is a watermark on the player's own
 * document — not a flag on the tournament, which every player shares — and
 * these are the cases where that goes wrong:
 *
 *   · a tournament still running is settled early;
 *   · a tournament that owed nothing leaves the mark where it was, so it is
 *     read again on every visit for the rest of time;
 *   · two tournaments are paid in one write, which is the one thing the
 *     rule's cap cannot catch, because the cap is per write.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ user: {}, rounds: {}, writes: [], guest: false }));

vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('../../utils/guest', () => ({ isGuest: () => h.guest }));
vi.mock('firebase/firestore', () => ({
  doc: (db, col, id) => ({ col, id }),
  collection: () => ({}),
  // The tournament filter is honoured, not ignored. The first version of this
  // mock returned every card in the fixture for every query, so a settle that
  // asked for the WRONG TOURNAMENT would have been handed the right answer
  // anyway — which is precisely the bug these tests exist to catch.
  query: (col, ...clauses) => ({ clauses }),
  where: (fieldName, op, value) => ({ fieldName, value }),
  limit: () => ({ fieldName: null }),
  onSnapshot: () => () => {},
  setDoc: async () => {},
  serverTimestamp: () => 'ts',
  increment: (n) => ({ __inc: n }),
  getDoc: async (ref) => ({
    exists: () => ref.col === 'users',
    data: () => h.user,
  }),
  getDocs: async (q) => {
    const want = (q.clauses || []).find(c => c.fieldName === 'tournament')?.value;
    const all = Object.values(h.rounds).flat();
    const rows = want === undefined ? all : all.filter(d => d.tournament === want);
    return { docs: rows.map(d => ({ data: () => d })) };
  },
  updateDoc: async (ref, payload) => { h.writes.push({ id: ref.id, ...payload }); },
}));

const store = await import('../../utils/golfTournamentStore');
const T = await import('../../utils/golfTournament');

/** A card in the shape postRound writes. */
const card = (tournament, round, uid, totalStrokes, postedAt = 0) => ({
  tournament, round, uid, name: uid,
  holeStrokes: [], totalStrokes, totalPar: 54,
  scoreToPar: totalStrokes - 54, attempts: 1, postedAt,
});

/** Every card in the world, keyed by nothing — fetchRound filters by round,
 *  and the mocked query returns the lot. */
const field = (tournament, uids) => {
  h.rounds[tournament] = uids.map(([uid, strokes], i) =>
    card(tournament, 1, uid, strokes, i));
};

const paid = () => h.writes.reduce((sum, w) => sum + (w.coins?.__inc || 0), 0);
const marks = () => h.writes.map(w => w.tourPlacementsThrough);

beforeEach(() => {
  h.user = {};
  h.rounds = {};
  h.writes = [];
  h.guest = false;
});

describe('who gets paid, and when', () => {
  // The first tournament ran KICKOFF..+2; the next is +3..+5. "Today" is the
  // day after the first one finished.
  const DAY_AFTER = T.addDays(T.KICKOFF, 3);

  it('PAYS A CHAMPION THE CHAMPIONSHIP AND THE CUT', async () => {
    field(T.KICKOFF, [['me', 50], ['b', 52], ['c', 60], ['d', 62]]);
    const earned = await store.settleTournamentPrizes('me', DAY_AFTER);
    expect(earned.coins).toBe(T.PRIZES[1] + T.CUT_PRIZE);
    expect(earned.wins).toBe(1);
    expect(earned.cuts).toBe(1);
    expect(paid()).toBe(260000);
  });

  it('PAYS SOMEBODY WHO ONLY MADE THE CUT', async () => {
    field(T.KICKOFF, [['a', 50], ['b', 52], ['me', 54], ['d', 60], ['e', 62], ['f', 64]]);
    const earned = await store.settleTournamentPrizes('me', DAY_AFTER);
    expect(earned.coins).toBe(T.CUT_PRIZE);
    expect(earned.cuts).toBe(1);
    expect(earned.wins).toBe(0);
  });

  it('pays nothing to somebody who was cut', async () => {
    field(T.KICKOFF, [['a', 50], ['b', 52], ['me', 80], ['d', 82]]);
    expect(await store.settleTournamentPrizes('me', DAY_AFTER)).toBeNull();
  });

  it('MOVES THE WATERMARK EVEN WHEN NOTHING WAS OWED', async () => {
    // Otherwise every visit for the rest of time re-reads the same
    // tournaments to find the same nothing.
    field(T.KICKOFF, [['a', 50], ['b', 52], ['me', 80], ['d', 82]]);
    await store.settleTournamentPrizes('me', DAY_AFTER);
    expect(marks(), 'the mark never moved past a tournament that paid nothing')
      .toContain(T.KICKOFF);
  });

  it('SETTLES NOTHING WHILE THE TOURNAMENT IS STILL RUNNING', async () => {
    // Day two of three. Paying now would crown whoever is ahead at lunchtime.
    field(T.KICKOFF, [['me', 50], ['b', 52]]);
    expect(await store.settleTournamentPrizes('me', T.addDays(T.KICKOFF, 1))).toBeNull();
    expect(h.writes, 'it wrote something for a tournament that has not finished')
      .toHaveLength(0);
  });

  it('PAYS EACH TOURNAMENT IN ITS OWN WRITE', async () => {
    // The rule caps a single credit at one tournament's worth, so the cap is
    // only a bound if a write never covers two. Two championships owed.
    field(T.KICKOFF, [['me', 50], ['b', 52]]);
    field(T.addDays(T.KICKOFF, 3), [['me', 50], ['b', 52]]);
    await store.settleTournamentPrizes('me', T.addDays(T.KICKOFF, 6));
    const credits = h.writes.map(w => w.coins?.__inc || 0).filter(n => n > 0);
    expect(credits.length, 'two tournaments were paid in one write').toBe(2);
    for (const c of credits) expect(c).toBeLessThanOrEqual(260000);
  });

  it('DOES NOT PAY A TOURNAMENT ALREADY SETTLED', async () => {
    h.user = { tourPlacementsThrough: T.KICKOFF };
    field(T.KICKOFF, [['me', 50], ['b', 52]]);
    expect(await store.settleTournamentPrizes('me', DAY_AFTER)).toBeNull();
    expect(h.writes, 'it paid a tournament the watermark had already passed')
      .toHaveLength(0);
  });

  it('pays nothing to a guest', async () => {
    h.guest = true;
    field(T.KICKOFF, [['me', 50], ['b', 52]]);
    expect(await store.settleTournamentPrizes('me', DAY_AFTER)).toBeNull();
    expect(h.writes).toHaveLength(0);
  });

  it('CATCHES UP A RETURNING PLAYER, but only so far back', async () => {
    // Somebody away for months. The window is what stops a single visit
    // walking the whole history of the game.
    for (let i = 0; i < 40; i += 1) {
      field(T.addDays(T.KICKOFF, i * 3), [['me', 50], ['b', 52]]);
    }
    await store.settleTournamentPrizes('me', T.addDays(T.KICKOFF, 40 * 3));
    const credits = h.writes.filter(w => (w.coins?.__inc || 0) > 0);
    expect(credits.length, 'the catch-up window is not bounded').toBeLessThanOrEqual(8);
  });
});
