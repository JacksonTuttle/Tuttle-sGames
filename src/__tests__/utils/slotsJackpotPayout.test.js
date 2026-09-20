/**
 * slotsJackpotPayout.test.js — a jackpot that is refused must not vanish.
 *
 * ── THE FAULT THIS COMES FROM ───────────────────────────────────────────────
 *
 * `await batch.commit()` sat unguarded at the end of settleSlotsJackpotWin, and
 * both of its call sites in SlotsGame call it WITHOUT await. So a refused
 * commit rejected a promise nobody was holding: an unhandledrejection, which
 * reached the error log as `where: promise` on /slots/table carrying "Missing
 * or insufficient permissions" — the message every denied write in this app
 * shares — and the player was not paid for a jackpot they had won.
 *
 * The refusal is usually legitimate and temporary. isValidJackpotFixedTierWin
 * requires `request.time > prevAt + 1s`, and free spins can land two tiers
 * inside the same second; the second is refused for being quick rather than for
 * being wrong. So the answer is to wait past that second and go again — and to
 * say so out loud if it still fails, because an unpaid jackpot is the last
 * thing that should be swallowed quietly.
 *
 * Three properties, and the second is the one that was actually broken:
 * it pays, it never rejects, and a real failure is reported under a label that
 * names the write.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  commits: 0,
  failFirst: 0,        // how many commits to refuse before letting one through
  logged: [],
  coinLines: [],
}));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } } }));
vi.mock('../../utils/errorLog', () => ({
  logClientError: (e) => { h.logged.push(e); return Promise.resolve(true); },
}));
vi.mock('../../utils/economy/coinLog', () => ({
  logCoins: (line) => { h.coinLines.push(line); return Promise.resolve(true); },
}));
// The day comes from gambDay.js, not from the settlement module: the pure
// function was split out when coinLog dragged the whole ledger — firestore
// writes and all — into every phone's first load. A mock left pointing at
// gamblingLedger is a mock of nothing, and this fixture's stored gambDay would
// quietly stop matching the day under test.
vi.mock('../../utils/economy/gambDay', () => ({ gambDayNumber: () => 20260, }));
vi.mock('../../utils/golf/dailyGolf', () => ({ todayDateStr: () => '2026-08-27' }));

vi.mock('firebase/firestore', () => ({
  doc: (_db, path, id) => ({ path, id }),
  getDoc: async () => ({ exists: () => true, data: () => ({ gambDay: 20260, gambNet: 0 }) }),
  setDoc: async () => {},
  updateDoc: async () => {},
  onSnapshot: () => () => {},
  increment: (n) => ({ __inc: n }),
  serverTimestamp: () => ({ __ts: true }),
  writeBatch: () => ({
    update() { return this; },
    set() { return this; },
    commit: async () => {
      h.commits += 1;
      if (h.commits <= h.failFirst) {
        throw Object.assign(new Error('Missing or insufficient permissions.'), {
          code: 'permission-denied',
        });
      }
    },
  }),
}));

const { settleSlotsJackpotWin, JACKPOT_RETRY_MS } =
  await import('../../utils/casino/slotsJackpot');

beforeEach(() => {
  h.commits = 0; h.failFirst = 0; h.logged = []; h.coinLines = [];
  vi.useRealTimers();
});

describe('a jackpot win that goes through first time', () => {
  it('commits once and logs the coins', async () => {
    await settleSlotsJackpotWin('u1', 'major', 25000);
    expect(h.commits).toBe(1);
    expect(h.coinLines).toHaveLength(1);
    expect(h.logged, 'reported a fault on the happy path').toEqual([]);
  });
});

describe('a jackpot win refused for being too quick', () => {
  it('TRIES AGAIN, rather than dropping the payout', async () => {
    h.failFirst = 1;
    await settleSlotsJackpotWin('u1', 'major', 25000);
    expect(h.commits, 'it gave up after the first refusal').toBe(2);
    expect(h.coinLines, 'the second attempt paid but was never logged').toHaveLength(1);
  });

  it('waits longer than the rule\'s own cooldown before retrying', () => {
    // The refusal being ridden out is `request.time > prevAt + 1s`. Retrying
    // inside that second would just be refused again for the same reason.
    expect(JACKPOT_RETRY_MS).toBeGreaterThan(1000);
  });

  it('says nothing when the retry works — a slow win is not a fault', async () => {
    h.failFirst = 1;
    await settleSlotsJackpotWin('u1', 'minor', 5000);
    expect(h.logged).toEqual([]);
  });
});

describe('a jackpot win that is refused twice', () => {
  it('NEVER REJECTS, so an un-awaited call cannot become an unhandled rejection', async () => {
    // The actual bug. Both call sites in SlotsGame invoke this without await.
    h.failFirst = 99;
    await expect(settleSlotsJackpotWin('u1', 'major', 25000)).resolves.toBeUndefined();
  });

  it('REPORTS IT under a label that names the write', async () => {
    // An unpaid jackpot reaching the log as an anonymous `promise` rejection is
    // how this went unexplained in the first place.
    h.failFirst = 99;
    await settleSlotsJackpotWin('u1', 'major', 25000);
    expect(h.logged).toHaveLength(1);
    expect(h.logged[0].where).toBe('slots-jackpot');
  });

  it('does not log coins for money that never moved', async () => {
    h.failFirst = 99;
    await settleSlotsJackpotWin('u1', 'major', 25000);
    expect(h.coinLines, 'wrote a coin line for a payout that was refused').toEqual([]);
  });
});

describe('nothing to settle', () => {
  it('does not touch Firestore at all', async () => {
    await settleSlotsJackpotWin('', 'major', 25000);
    await settleSlotsJackpotWin('u1', '', 25000);
    await settleSlotsJackpotWin('u1', 'major', 0);
    expect(h.commits).toBe(0);
  });
});
