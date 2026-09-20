/**
 * slotsJackpotLedgerRace.test.js — the jackpot settlement and the spin
 * settlement are in the air at the same time, and they must not clobber each
 * other's `gambNet`.
 *
 * ── THE FAULT THIS COMES FROM (issue #19, build 2.89.0.0) ───────────────────
 *
 * `Missing or insufficient permissions.` under `where: slots-jackpot`, twice in
 * twenty minutes for one player. That label is the one c9d4e48f added so a
 * refused jackpot would stop being an anonymous `promise` rejection — it did
 * its job, and what it reported was that the RETRY was not enough either.
 *
 * The cause is in SlotsGame's jackpot branch:
 *
 *     settleSlotsSpin(myUid, result.totalWin - cost);
 *     settleSlotsJackpotWin(myUid, jackpotResolved.tier, jackpotResolved.amount);
 *
 * Neither is awaited, so two writes to users/{uid} race, and both move the
 * daily gambling ledger. settleGamblingRound uses increment(), which commutes.
 * settleSlotsJackpotWin read the net first and wrote `priorNet + amount`
 * ABSOLUTELY, which does not — whichever landed second dropped the other's
 * delta, and the rule's `after.gambNet == before.gambNet + dCoins` refused it.
 *
 * On a jackpot spin the spin's own delta is almost always a loss (the tier pays
 * through this path, not through the spin), so the absolute number was too big
 * by exactly the bet and the refusal was reliable rather than occasional. And
 * the read sat OUTSIDE the retry, so the second attempt wrote the same stale
 * number and was refused for the same reason. The player kept the diamonds and
 * not the coins.
 *
 * These tests model the rule rather than the client: the fake commit below
 * recomputes `prior + dCoins` from the server's own state at the moment the
 * write lands and refuses anything else, exactly as gambleLedgerOk does. A test
 * that only asserted "an increment sentinel was written" would pass on the
 * shape of the call and prove nothing about the write being accepted.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  TODAY: 20260831,
  /** The user doc as the SERVER holds it — what the rule is evaluated against. */
  server: { gambDay: 20260831, gambNet: 0 },
  /** The concurrent settleSlotsSpin write, applied once, between the jackpot
   *  settlement's read and its commit. That is the whole race in one field. */
  pendingSpin: null,
  reads: 0,
  /** The resolved gambNet each commit attempt tried to write. */
  attempts: [],
  logged: [],
  coinLines: [],
}));

/** settleGamblingRound's own shape: absolute on a fresh day, increment within
 *  one. It lands whenever it lands; here that is right after our read. */
function landPendingSpin() {
  if (h.pendingSpin === null) return;
  const prior = h.server.gambDay === h.TODAY ? h.server.gambNet : 0;
  h.server = { gambDay: h.TODAY, gambNet: prior + h.pendingSpin };
  h.pendingSpin = null;
}

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } } }));
vi.mock('../../utils/errorLog', () => ({
  logClientError: (e) => { h.logged.push(e); return Promise.resolve(true); },
}));
vi.mock('../../utils/economy/coinLog', () => ({
  logCoins: (line) => { h.coinLines.push(line); return Promise.resolve(true); },
}));
// gambDay.js, not gamblingLedger.js: the day is a pure function and lives in
// its own file, because the two home-screen callers that wanted it were
// pulling the whole settlement module into the first load. Pointing this mock
// at the old home makes it a mock of nothing, and every day number below
// becomes the real calendar's.
vi.mock('../../utils/economy/gambDay', () => ({ gambDayNumber: () => h.TODAY }));
vi.mock('../../utils/golf/dailyGolf', () => ({ todayDateStr: () => '2026-08-31' }));

vi.mock('firebase/firestore', () => ({
  doc: (_db, path, id) => ({ path, id }),
  getDoc: async () => {
    h.reads += 1;
    const snap = { ...h.server };
    landPendingSpin();
    return { exists: () => true, data: () => snap };
  },
  setDoc: async () => {},
  updateDoc: async () => {},
  onSnapshot: () => () => {},
  increment: (n) => ({ __inc: n }),
  serverTimestamp: () => ({ __ts: true }),
  writeBatch: () => {
    const fields = {};
    return {
      update(ref, f) { if (ref.path === 'users') Object.assign(fields, f); return this; },
      set() { return this; },
      commit: async () => {
        // The grand tier is off the ledger and has its own rule clause, so a
        // write carrying no gambNet is simply accepted here.
        if (!('gambNet' in fields)) return;
        const inc = fields.gambNet?.__inc;
        const written = inc === undefined ? fields.gambNet : h.server.gambNet + inc;
        h.attempts.push(written);
        // gambleLedgerOk, verbatim: the day must be the server's own, and the
        // net must land on the day's prior net plus this payout.
        const dCoins = fields.coins.__inc;
        const prior = h.server.gambDay === h.TODAY ? h.server.gambNet : 0;
        if (fields.gambDay !== h.TODAY || written !== prior + dCoins) {
          throw Object.assign(new Error('Missing or insufficient permissions.'), {
            code: 'permission-denied',
          });
        }
        h.server = { gambDay: fields.gambDay, gambNet: written };
      },
    };
  },
}));

const { settleSlotsJackpotWin } = await import('../../utils/casino/slotsJackpot');

beforeEach(() => {
  h.server = { gambDay: h.TODAY, gambNet: 0 };
  h.pendingSpin = null;
  h.reads = 0;
  h.attempts = [];
  h.logged = [];
  h.coinLines = [];
});

describe('the spin settlement lands between the jackpot read and its commit', () => {
  it('PAYS THE TIER ANYWAY — the two writes commute', async () => {
    // The exact shape of issue #19: the spin cost 50 and lost, the Major tier
    // pays 14,000, and both writes are in flight at once.
    h.pendingSpin = -50;
    await settleSlotsJackpotWin('u1', 'major', 14000);

    expect(h.logged, 'the jackpot was refused and the player was not paid').toEqual([]);
    // -50 from the spin, +14,000 from the tier. Neither delta was lost.
    expect(h.server.gambNet).toBe(13950);
    expect(h.coinLines).toHaveLength(1);
  });

  it('gets it first time — it does not lean on the retry to paper over the race', async () => {
    h.pendingSpin = -50;
    await settleSlotsJackpotWin('u1', 'minor', 3800);
    expect(h.attempts).toHaveLength(1);
  });
});

describe('the ledger rolls over to a new day mid-settlement', () => {
  it('RE-READS ON THE RETRY, rather than writing the same stale net twice', async () => {
    // The read said "yesterday", so the net is written absolutely — and then
    // the spin write opens today's ledger before the commit lands. This is the
    // one case the increment alone cannot fix, and it is why the read had to
    // move inside the retry: attempt one is honestly wrong, attempt two is not.
    h.server = { gambDay: h.TODAY - 1, gambNet: 900000 };
    h.pendingSpin = -50;
    await settleSlotsJackpotWin('u1', 'minor', 3800);

    expect(h.logged, 'both attempts wrote the same stale net').toEqual([]);
    expect(h.reads, 'the retry reused the first attempt\'s read').toBe(2);
    // Yesterday's 900,000 is gone, as it must be — the day turned over.
    expect(h.server.gambNet).toBe(3750);
  });
});

describe('nothing racing', () => {
  it('adds the tier to the day\'s running net', async () => {
    h.server = { gambDay: h.TODAY, gambNet: 1200 };
    await settleSlotsJackpotWin('u1', 'mini', 1500);
    expect(h.server.gambNet).toBe(2700);
    expect(h.attempts).toEqual([2700]);
    expect(h.logged).toEqual([]);
  });

  it('starts a fresh day at the payout rather than inheriting yesterday', async () => {
    h.server = { gambDay: h.TODAY - 1, gambNet: 900000 };
    await settleSlotsJackpotWin('u1', 'mini', 1500);
    expect(h.server.gambNet).toBe(1500);
  });
});

describe('the grand tier', () => {
  it('IS NOT THIS FUNCTION\'S TO SETTLE ANY MORE', async () => {
    // The grand tier is drawn and paid by the rollSlotsJackpot Cloud Function
    // now — a client write of it is exactly the hole the sweep closed. So
    // settleSlotsJackpotWin refuses 'jackpot' outright: nothing read, nothing
    // written, nothing logged. It handles only the fixed Mini/Minor/Major.
    await settleSlotsJackpotWin('u1', 'jackpot', 2500000);
    expect(h.reads, 'it touched Firestore for a tier it no longer pays').toBe(0);
    expect(h.server.gambNet).toBe(0);
    expect(h.coinLines, 'it logged a grand win it did not pay').toHaveLength(0);
  });
});
