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

const h = vi.hoisted(() => ({ user: {}, rounds: {}, writes: [], guest: false, failWriteAfter: Infinity }));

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
  updateDoc: async (ref, payload) => {
    if (h.writes.length >= h.failWriteAfter) throw new Error('permission-denied');
    h.writes.push({ id: ref.id, ...payload });
  },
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

/** Add a later round's cards to a tournament that already has a Round 1. */
const roundField = (tournament, round, uids) => {
  h.rounds[tournament] = (h.rounds[tournament] || []).concat(
    uids.map(([uid, strokes], i) => card(tournament, round, uid, strokes, i)));
};

const paid = () => h.writes.reduce((sum, w) => sum + (w.coins?.__inc || 0), 0);
const marks = () => h.writes.map(w => w.tourPlacementsThrough);

beforeEach(() => {
  h.user = {};
  h.rounds = {};
  h.writes = [];
  h.guest = false;
  h.failWriteAfter = Infinity;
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

/**
 * ── PAID THE DAY IT IS DECIDED, NOT THE DAY AFTER ───────────────────────────
 *
 * Making the cut is settled at the end of Round 1 and never moves again. The
 * settle used to wait for the whole tournament to finish anyway, so somebody
 * who came through and did not reach the final spent the entire championship
 * day owed ten thousand coins the app would not hand over until the morning.
 *
 * The line is "can this player still win something here", not "is the
 * tournament over" — which is why the finalists have to keep waiting, and why
 * the danger is paying somebody early and moving their watermark past the
 * championship they were about to take.
 *
 * The three days of a tournament that opened on KICKOFF:
 *   KICKOFF+0  Round 1
 *   KICKOFF+1  Round 2
 *   KICKOFF+2  Championship
 *   KICKOFF+3  over — and the next one opens
 */
describe('paying out on championship day', () => {
  const R2_DAY = T.addDays(T.KICKOFF, 1);
  const FINAL_DAY = T.addDays(T.KICKOFF, 2);

  /** Six play Round 1; the top three come through. Of those, a and b reach
   *  the final on Round 2 and `me` does not. */
  const cutButNotFinalist = () => {
    field(T.KICKOFF, [['a', 50], ['b', 52], ['me', 54], ['d', 60], ['e', 62], ['f', 64]]);
    roundField(T.KICKOFF, 2, [['a', 50], ['b', 52], ['me', 58]]);
  };

  it('PAYS THE CUT PRIZE ON CHAMPIONSHIP DAY, not the day after', async () => {
    cutButNotFinalist();
    const earned = await store.settleTournamentPrizes('me', FINAL_DAY);
    expect(earned, 'nothing was paid on the day it was already decided').toBeTruthy();
    expect(earned.coins).toBe(T.CUT_PRIZE);
    expect(earned.cuts).toBe(1);
    expect(marks()).toContain(T.KICKOFF);
  });

  it('does not pay them twice when the tournament then ends', async () => {
    cutButNotFinalist();
    await store.settleTournamentPrizes('me', FINAL_DAY);
    h.user = { tourPlacementsThrough: T.KICKOFF };
    h.writes = [];
    expect(await store.settleTournamentPrizes('me', T.addDays(T.KICKOFF, 3))).toBeNull();
    expect(h.writes, 'the cut prize was paid a second time').toHaveLength(0);
  });

  it('MAKES A FINALIST WAIT — their championship is still to come', async () => {
    // `a` leads Round 2 and is in the final. Paying their cut prize now would
    // advance the watermark past the 250,000 they are about to win.
    cutButNotFinalist();
    expect(await store.settleTournamentPrizes('a', FINAL_DAY)).toBeNull();
    expect(h.writes, 'a finalist was settled before the final').toHaveLength(0);
  });

  it('pays that finalist everything once the final is done', async () => {
    cutButNotFinalist();
    roundField(T.KICKOFF, 3, [['a', 49], ['b', 51]]);
    const earned = await store.settleTournamentPrizes('a', T.addDays(T.KICKOFF, 3));
    expect(earned.coins).toBe(T.PRIZES[1] + T.CUT_PRIZE);
    expect(earned.wins).toBe(1);
  });

  it('WAITS FOR WHOEVER WOULD WIN IT ON A FALLBACK, not just the finalists', async () => {
    // Nobody played Round 2, so there are no qualifiers at all — and resultFor
    // decides the championship on Round 1 instead. Its leader wins 250,000
    // that a "not a finalist, pay them now" test would have locked them out of.
    field(T.KICKOFF, [['me', 50], ['b', 52], ['c', 60], ['d', 62]]);
    expect(await store.settleTournamentPrizes('me', FINAL_DAY)).toBeNull();
    expect(h.writes, 'the Round 1 leader was settled for their cut alone').toHaveLength(0);
  });

  it('still pays nothing on Round 2 day — everyone left can still win', async () => {
    cutButNotFinalist();
    expect(await store.settleTournamentPrizes('me', R2_DAY)).toBeNull();
    expect(h.writes).toHaveLength(0);
  });

  it('NEVER MOVES THE MARK PAST AN UNSETTLED TOURNAMENT', async () => {
    // The old tail-skip wrote the mark to the newest id it had CONSIDERED.
    // With the running tournament now in that list, an unsettleable one at the
    // end would have buried the finished one before it — and the prize with it.
    field(T.KICKOFF, [['a', 50], ['b', 52], ['me', 54], ['d', 60], ['e', 62], ['f', 64]]);
    const running = T.addDays(T.KICKOFF, 3);
    field(running, [['me', 50], ['b', 52]]);           // me leads, could still win
    const earned = await store.settleTournamentPrizes('me', T.addDays(T.KICKOFF, 5));
    expect(earned.coins, 'the finished tournament went unpaid').toBe(T.CUT_PRIZE);
    expect(marks(), 'the mark jumped over a tournament still owing a prize')
      .not.toContain(running);
  });

  it('STILL REPORTS WHAT LANDED WHEN A LATER WRITE FAILS', async () => {
    // A catch-up pays each tournament in its own write, so a failure part way
    // through leaves the earlier ones PAID. Swallowing the whole thing means
    // the app cannot mention coins it has already credited — and the watermark
    // moved for those, so no later visit puts it right.
    field(T.KICKOFF, [['me', 50], ['b', 52]]);
    field(T.addDays(T.KICKOFF, 3), [['me', 50], ['b', 52]]);
    h.failWriteAfter = 1;                      // the first tournament pays, the second does not
    const earned = await store.settleTournamentPrizes('me', T.addDays(T.KICKOFF, 6));
    expect(earned, 'coins were credited and then never mentioned').toBeTruthy();
    expect(earned.coins).toBe(T.PRIZES[1] + T.CUT_PRIZE);
    expect(h.writes).toHaveLength(1);
  });

  it('leaves a player who was cut alone until the day it is over', async () => {
    // They are owed nothing either way, so this is only about not writing.
    field(T.KICKOFF, [['a', 50], ['b', 52], ['me', 80], ['d', 82]]);
    await store.settleTournamentPrizes('me', FINAL_DAY);
    const credits = h.writes.filter(w => (w.coins?.__inc || 0) > 0);
    expect(credits, 'somebody who missed the cut was paid').toHaveLength(0);
  });
});

/**
 * WHAT IT SAYS IT PAID FOR.
 *
 * The recap popup on GamesPage refuses to announce a prize it has already
 * announced, and it recognises one by the tournament id the settle hands back.
 * With no id the check is inert and the popup falls back to announcing
 * everything — which is the bug it was built to stop, silently restored. So
 * the ids are part of the contract, not a detail.
 */
describe('naming the tournaments it paid for', () => {
  const DAY_AFTER = T.addDays(T.KICKOFF, 3);

  it('HANDS BACK THE TOURNAMENT ID, so the popup can tell one prize from another', async () => {
    field(T.KICKOFF, [['a', 50], ['b', 52], ['me', 54], ['d', 60], ['e', 62], ['f', 64]]);
    const earned = await store.settleTournamentPrizes('me', DAY_AFTER);
    expect(earned.ids, 'the prize came back with no name on it').toEqual([T.KICKOFF]);
  });

  it('names every tournament in a catch-up, not just the last', async () => {
    field(T.KICKOFF, [['a', 50], ['b', 52], ['me', 54], ['d', 60], ['e', 62], ['f', 64]]);
    field(T.addDays(T.KICKOFF, 3), [['a', 50], ['b', 52], ['me', 54], ['d', 60], ['e', 62], ['f', 64]]);
    const earned = await store.settleTournamentPrizes('me', T.addDays(T.KICKOFF, 6));
    expect(earned.ids).toEqual([T.KICKOFF, T.addDays(T.KICKOFF, 3)]);
  });

  it('does not name a tournament whose write never landed', async () => {
    // The id says "this was paid and announced". Naming one that was refused
    // would teach the popup to stay quiet about coins nobody ever got.
    field(T.KICKOFF, [['a', 50], ['b', 52], ['me', 54], ['d', 60], ['e', 62], ['f', 64]]);
    h.failWriteAfter = 0;
    const earned = await store.settleTournamentPrizes('me', DAY_AFTER);
    expect(earned, 'a refused payment was reported as earned').toBeNull();
  });
});
