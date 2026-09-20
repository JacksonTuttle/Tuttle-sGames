/**
 * casinoPayoutRefusal.test.js — a payout that does not land says so.
 *
 * ── THE REPORT THIS COMES FROM ──────────────────────────────────────────────
 *
 * "The coins payout on Tuttle Slot Time isn't working."
 *
 * Every slots payout path turned out to settle correctly — the line win, the
 * Coin Bonus pick-em, the free-spins session and the jackpot tiers all call the
 * settlement with the right net, and the write shape is one the rules admit.
 * So the interesting question stopped being "which path is broken" and became
 * "why can nobody tell": settleGamblingRound's catch held one comment — "best
 * effort, the round just isn't recorded" — and no code at all.
 *
 * A refused settlement therefore left NOTHING. No error-log line, no message on
 * screen, no coin-ledger entry, no rejected promise for the global handler to
 * pick up. The player watches the machine say +400 and the balance not move,
 * and there is no way from the app, from the admin panel or from the source to
 * find out why — because why was never written down.
 *
 * The jackpot path already learned this ("a jackpot that could not be paid is
 * exactly what must not be swallowed", slotsJackpot.js) and closed it. This is
 * the same hole on the path every ordinary spin, roll and wheel goes through.
 *
 * ── WHAT THESE PIN ──────────────────────────────────────────────────────────
 *
 * That a refusal is reported, that the report names the GAME and the CAUSE,
 * that the daily ledger cap is called out by name because it is the one
 * refusal that is working as designed, and — the half that is easy to lose —
 * that a SUCCESSFUL settlement stays silent and that this never throws.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
  writes: [], user: {}, errors: [],
  /** How many of the next updateDoc calls should be refused. */
  failNext: 0,
  readThrows: false,
}));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } } }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ path: `${col}/${id}` }),
  getDoc: async () => {
    if (h.readThrows) throw new Error('unavailable');
    return { exists: () => !!h.user, data: () => h.user };
  },
  updateDoc: async (ref, data) => {
    if (h.failNext > 0) {
      h.failNext -= 1;
      throw new Error('Missing or insufficient permissions.');
    }
    h.writes.push({ path: ref.path, data });
  },
  increment: (n) => ({ __increment: n }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
}));
vi.mock('../../utils/errorLog', () => ({
  logClientError: (arg) => { h.errors.push(arg); return Promise.resolve(true); },
}));

const { settleGamblingRound, gambDayNumber, DAILY_GAMBLING_CAP } =
  await import('../../utils/economy/gamblingLedger');

const lastError = () => h.errors[h.errors.length - 1];
const message = () => String(lastError()?.error?.message || '');

beforeEach(() => {
  // THE CLOCK IS PINNED TO THE MIDDLE OF A UTC DAY, and that is not
  // decoration. A refused write near a UTC midnight now takes one more
  // attempt on the adjacent day (see adjacentGambDay), so every "refused
  // twice" case below would quietly succeed on a third try if the suite
  // happened to run in the half-hour either side of midnight - green all day
  // and red for one hour of it.
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-09-20T12:00:00Z') });
  h.writes.length = 0; h.errors.length = 0;
  h.user = {}; h.failNext = 0; h.readThrows = false;
});
afterEach(() => vi.useRealTimers());

describe('a settlement that goes through', () => {
  it('writes once and reports nothing', async () => {
    // The control. Every assertion below is about a report appearing, and all
    // of them would pass just as well against a build that reported on EVERY
    // settlement — which would flood the log with successful spins.
    const ok = await settleGamblingRound('u1', 400, 'slotsLastSpinAt');
    expect(ok).toBe(true);
    expect(h.writes).toHaveLength(1);
    expect(h.errors, 'a successful payout wrote an error line').toHaveLength(0);
  });

  it('says nothing to move is not a failure', async () => {
    // A spin that wins back exactly its stake settles to zero and writes
    // nothing. Reporting that as a refused payout would put a fault in the log
    // on an ordinary push.
    expect(await settleGamblingRound('u1', 0, 'slotsLastSpinAt')).toBe(true);
    expect(h.writes).toHaveLength(0);
    expect(h.errors).toHaveLength(0);
  });

  it('still retries once before giving up', async () => {
    // The retry predates this change and covers the day turning over between
    // the read and the write. A version that reported on the FIRST refusal
    // would log a fault for every one of those, none of which cost anybody
    // anything.
    h.failNext = 1;
    expect(await settleGamblingRound('u1', 400, 'slotsLastSpinAt')).toBe(true);
    expect(h.writes, 'the retry did not happen').toHaveLength(1);
    expect(h.errors, 'the recovered attempt was reported as a failure').toHaveLength(0);
  });
});

describe('a settlement that is refused twice', () => {
  it('REPORTS IT INSTEAD OF SWALLOWING IT', async () => {
    h.failNext = 2;
    const ok = await settleGamblingRound('u1', 400, 'slotsLastSpinAt');
    expect(ok, 'the caller was told the payout worked').toBe(false);
    expect(h.errors, 'the payout vanished with no trace anywhere — which is '
      + 'the whole fault this file exists for').toHaveLength(1);
    expect(h.writes).toHaveLength(0);
  });

  it('names the game, so the log says WHICH machine stopped paying', async () => {
    h.failNext = 2;
    await settleGamblingRound('u1', 400, 'slotsLastSpinAt');
    expect(message()).toContain('slots');
    h.errors.length = 0;
    h.failNext = 2;
    await settleGamblingRound('u1', 400, 'crapsLastRollAt');
    expect(message()).toContain('craps');
    h.errors.length = 0;
    h.failNext = 2;
    await settleGamblingRound('u1', 400, 'rouletteLastSpinAt');
    expect(message()).toContain('roulette');
  });

  it('carries the underlying refusal, not just a label of our own', async () => {
    h.failNext = 2;
    await settleGamblingRound('u1', 400, 'slotsLastSpinAt');
    expect(message(), 'the Firestore message was dropped — a permission '
      + 'refusal and a dead connection would read identically')
      .toContain('Missing or insufficient permissions.');
  });

  it('files it under its own boundary rather than a generic one', async () => {
    h.failNext = 2;
    await settleGamblingRound('u1', 400, 'slotsLastSpinAt');
    expect(lastError().where).toBe('casino-payout');
    // errorLog truncates `where` at 16 characters, so a longer label would be
    // silently cut and stop matching anything anybody searched for.
    expect(lastError().where.length).toBeLessThanOrEqual(16);
  });

  it('NEVER THROWS, because nothing awaits these', async () => {
    // settleSlotsSpin is called from animation callbacks and click handlers
    // that do not await it. A rejection here is an unhandled one — which is
    // exactly how the jackpot payout used to go missing.
    h.failNext = 2;
    await expect(settleGamblingRound('u1', 400, 'slotsLastSpinAt')).resolves.toBe(false);
  });
});

describe('the one refusal that is working as designed', () => {
  it('CALLS OUT THE DAILY LEDGER CAP BY NAME', async () => {
    // A player who has won DAILY_GAMBLING_CAP today stops being paid for the
    // rest of the UTC day while their losses still apply. From the machine
    // that is indistinguishable from the payout being broken, and it is the
    // first thing worth ruling in or out when somebody reports exactly that.
    h.user = { gambDay: gambDayNumber(), gambNet: DAILY_GAMBLING_CAP - 100 };
    h.failNext = 2;
    await settleGamblingRound('u1', 400, 'slotsLastSpinAt');
    expect(message(), 'the log gives no hint that the day was already capped')
      .toContain('cap');
  });

  it('does NOT blame the cap for an ordinary refusal', async () => {
    // The half that keeps the message worth reading. A report that named the
    // cap every time would send somebody looking at the ledger for a refusal
    // that had nothing to do with it.
    h.user = { gambDay: gambDayNumber(), gambNet: 500 };
    h.failNext = 2;
    await settleGamblingRound('u1', 400, 'slotsLastSpinAt');
    expect(message()).not.toContain('cap');
  });

  it('does not blame the cap when it could not read the ledger at all', async () => {
    // An unread document is not a cleared cap and it is not a hit one. Naming
    // either would be a guess presented as a finding.
    h.readThrows = true;
    h.failNext = 2;
    await settleGamblingRound('u1', 400, 'slotsLastSpinAt');
    expect(h.errors).toHaveLength(1);
    expect(message()).not.toContain('cap');
  });

  it('keeps the message identical between two refusals of the same cause', async () => {
    // errorLog throttles on a fingerprint of the message. Putting the delta or
    // the running net in here would make every refused spin a NEW fingerprint,
    // and a player on a broken connection would write thousands of documents —
    // the flood errorLog's own header calls worse than having no logger.
    h.user = { gambDay: gambDayNumber(), gambNet: 500 };
    h.failNext = 2;
    await settleGamblingRound('u1', 400, 'slotsLastSpinAt');
    const first = message();
    h.failNext = 2;
    await settleGamblingRound('u1', 137, 'slotsLastSpinAt');
    expect(message(), 'the message carries per-spin numbers, so the throttle '
      + 'cannot group two of the same fault').toBe(first);
  });
});
