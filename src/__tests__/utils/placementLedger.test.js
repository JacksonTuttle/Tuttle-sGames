/**
 * placementLedger.test.js — the daily ceiling on placements, and the two
 * places that have to write it.
 *
 * ── WHAT THIS IS STANDING OVER ──────────────────────────────────────────────
 *
 * A placement prize is payable exactly once because the write that pays it
 * moves a watermark forward on the player's own document. The rule refused a
 * watermark that did not strictly advance — on a string, with nothing anywhere
 * saying what kind of string. "2026-08-23a" is greater than "2026-08-23", so
 * is "2026-08-23aa", and the SAME day's prize paid again on every write, for
 * as long as anybody cared to keep typing. Daily Golf, Weekly Golf, the racer,
 * Word Hunt and a golf tournament at 260,000 a write all rested on that line.
 *
 * The rule now pins the mark to a real YYYY-MM-DD no later than the server's
 * today, which makes the walk finite, and adds this ledger, which makes it
 * slow. Both are enforced in firestore.rules and both are exercised against
 * the emulator in firestoreRules.test.js and golfTournamentRules.test.js.
 *
 * ── WHY THE CLIENT HALF NEEDS ITS OWN TESTS ─────────────────────────────────
 *
 * Because the failure is SILENT. Every settle path in this app is wrapped in a
 * `catch` that returns null, so a write the rule refuses does not error, does
 * not log, and does not appear anywhere — the player simply stops being paid
 * for winning. A settle that forgot the ledger fields, or reported a total
 * that did not add up, would look exactly like a quiet day.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ user: {}, updates: [] }));

vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  doc: (db, col, id) => ({ col, id }),
  collection: () => ({}), query: () => ({}), where: () => ({}), orderBy: () => ({}),
  limit: () => ({}), onSnapshot: () => () => {},
  getDoc: async () => ({ exists: () => false, data: () => ({}) }),
  getDocs: async () => ({ docs: [] }), setDoc: async () => {}, updateDoc: async () => {},
  increment: (n) => ({ __inc: n }), serverTimestamp: () => 'ts',
  runTransaction: async (db, fn) => fn({
    get: async () => ({ exists: () => true, data: () => h.user }),
    update: (ref, payload) => { h.updates.push(payload); },
  }),
}));

const { placementLedgerFields, DAILY_PLACEMENT_CAP } =
  await import('../../utils/economy/placementLedger');
const { gambDayNumber } = await import('../../utils/economy/gamblingLedger');
const { commitPlacements } = await import('../../utils/golf/dailyGolf');

const TODAY = gambDayNumber();
const PAYOUTS = { 1: 5000, 2: 2500, 3: 1000 };
const FIELDS = { wins: 'golfWins', seconds: 'golfRunnerUps', thirds: 'golfThirds' };
const settle = (periods) => commitPlacements({
  uid: 'me', periods, throughField: 'golfPlacementsThrough', fields: FIELDS, payouts: PAYOUTS,
});

beforeEach(() => { h.user = {}; h.updates = []; });

describe('the ledger fields themselves', () => {
  it('STAMPS TODAY, so a day the writer chose is not an option', () => {
    // The rule computes the day from request.time and demands the write name
    // that day and no other. A ledger whose reset the writer picks is not a
    // ledger — it is a field.
    expect(placementLedgerFields(null, 5000)).toEqual({ plDay: TODAY, plNet: 5000 });
  });

  it('ADDS TO AN OPEN DAY', () => {
    expect(placementLedgerFields({ plDay: TODAY, plNet: 12000 }, 5000))
      .toEqual({ plDay: TODAY, plNet: 17000 });
  });

  it('DROPS YESTERDAY’S TOTAL rather than carrying it forward', () => {
    // Carrying it would mean a player who won a lot yesterday starts today
    // already at the ceiling and is refused their first honest prize.
    expect(placementLedgerFields({ plDay: TODAY - 1, plNet: 999000 }, 5000))
      .toEqual({ plDay: TODAY, plNet: 5000 });
  });

  it('writes a zero payout rather than nothing at all', () => {
    // The rule checks the ledger on every branch carrying a watermark, so the
    // tail write that settles finished periods owing nothing still has to say
    // so. Omitting it turns a harmless no-op into a refusal — and a refused
    // tail means those periods are read again on every visit, forever.
    expect(placementLedgerFields({ plDay: TODAY, plNet: 4000 }, 0))
      .toEqual({ plDay: TODAY, plNet: 4000 });
  });

  it('agrees with the cap firestore.rules enforces', async () => {
    // Two files, one number. A drift is not a smaller ceiling — it is honest
    // settlements refused, silently, inside a catch.
    const fs = await import('node:fs');
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const cap = /function dailyPlacementCap\(\) \{ return (\d+); \}/.exec(rules);
    expect(cap, 'dailyPlacementCap is not in firestore.rules').toBeTruthy();
    expect(Number(cap[1])).toBe(DAILY_PLACEMENT_CAP);
  });

  it('CLEARS THE WORST HONEST CATCH-UP', () => {
    // Somebody returning after a long gap settles everything at once. If the
    // cap sat below that, the fix for the exploit would be a game that stops
    // paying its most loyal players — and it would do it in silence.
    const worstHonest = 14 * 5000    // Daily Golf, 14 days at a win each
                      + 8 * 20000    // Weekly Golf, 8 weeks
                      + 14 * 5000    // Daily Racer
                      + 14 * 5000    // Word Hunt
                      + 260000;      // a golf tournament, championship + cut
    expect(DAILY_PLACEMENT_CAP).toBeGreaterThan(worstHonest);
  });
});

describe('the settle that actually has to send them', () => {
  it('WRITES THE LEDGER IN THE SAME WRITE AS THE COINS', async () => {
    // The rule checks them together, so a settle that paid the coins and left
    // the ledger alone is simply refused — and refused invisibly.
    await settle([{ period: '2026-08-21', rank: 1 }]);
    expect(h.updates).toHaveLength(1);
    expect(h.updates[0].plDay, 'the placement ledger was not stamped').toBe(TODAY);
    expect(h.updates[0].plNet, 'the ledger did not carry the payout').toBe(5000);
  });

  it('REPORTS THE WHOLE CATCH-UP, NOT ONE PERIOD OF IT', async () => {
    // One write can settle up to fourteen days. The rule wants plNet to land
    // on exactly the prior net plus what THIS WRITE pays, so reporting one
    // day's prize on a write that pays three is a mismatch and a refusal.
    await settle([
      { period: '2026-08-19', rank: 1 },
      { period: '2026-08-20', rank: 2 },
      { period: '2026-08-21', rank: 3 },
    ]);
    expect(h.updates[0].plNet).toBe(5000 + 2500 + 1000);
    expect(h.updates[0].coins).toEqual({ __inc: 5000 + 2500 + 1000 });
  });

  it('ADDS TO A DAY THAT IS ALREADY OPEN', async () => {
    h.user = { plDay: TODAY, plNet: 30000 };
    await settle([{ period: '2026-08-21', rank: 1 }]);
    expect(h.updates[0].plNet, 'an earlier settle today was overwritten').toBe(35000);
  });

  it('does not carry yesterday’s total into today', async () => {
    h.user = { plDay: TODAY - 1, plNet: 999000 };
    await settle([{ period: '2026-08-21', rank: 1 }]);
    expect(h.updates[0].plNet).toBe(5000);
  });

  it('STILL WRITES THE MARK AND THE COUNTERS', async () => {
    // The ledger is an addition, not a replacement. A change that dropped the
    // watermark would make every period payable for ever, which is the bug
    // this whole file exists because of.
    await settle([{ period: '2026-08-21', rank: 1 }]);
    expect(h.updates[0].golfPlacementsThrough).toBe('2026-08-21');
    expect(h.updates[0].golfWins).toEqual({ __inc: 1 });
  });
});
