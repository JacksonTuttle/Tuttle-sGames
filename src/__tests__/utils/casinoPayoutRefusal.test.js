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

/**
 * ── THE OTHER THREE CAUSES ──────────────────────────────────────────────────
 *
 * The cap was the ONLY one the message could name, and that is what left the
 * 2026-09-29 fault unanswerable: "roulette payout refused: Missing or
 * insufficient permissions", with four clauses able to produce it and no way
 * to tell which had. Working it out took reproducing all four against the
 * emulator by hand, days later, from a log line that had already lost the
 * numbers that would have said.
 *
 * Each case below is one of those clauses, and each asserts the OTHER causes
 * are not claimed as well — a report that hedged across all four would be the
 * same unanswerable line with more words in it.
 */
describe('naming which bound refused it', () => {
  it('NAMES THE RATE LIMIT when a second settlement lands inside a second', async () => {
    /**
     * One settlement per second, measured on the server's clock against the
     * stamp already on the document. It refuses a perfectly ordinary win, and
     * it is the likeliest cause after the cap.
     *
     * Sabotage: drop the rate-limit branch and this falls back to a bare
     * message — the exact line that could not be acted on.
     */
    h.user = { gambDay: gambDayNumber(), gambNet: 0, rouletteLastSpinAt: new Date() };
    h.failNext = 2;
    await settleGamblingRound('u1', 3500, 'rouletteLastSpinAt');
    expect(message(), 'the log does not mention the rate limit').toMatch(/rate limit/i);
    expect(message(), 'the cap was blamed as well').not.toContain('cap)');
  });

  it('NAMES THE STALE BALANCE when a loss is bigger than the balance behind it', async () => {
    // The case useTableFunds exists for: a chip put back down after a loss,
    // against coins the listener had not caught up on yet. The only bound a
    // NEGATIVE delta can break, and the previous craps fault in this log.
    h.user = { gambDay: gambDayNumber(), gambNet: 0, coins: 500,
      crapsLastRollAt: new Date(Date.now() - 60_000) };
    h.failNext = 2;
    await settleGamblingRound('u1', -2000, 'crapsLastRollAt');
    expect(message()).toMatch(/staked more than the balance/i);
    expect(message(), 'a loss was called a payout').toContain('stake refused');
  });

  it('NAMES THE BALANCE BOUND when a win dwarfs what was at stake', async () => {
    // What is left once craps and roulette have no absolute ceiling: the
    // balance-scaled bound, which takes a stake far above the balance.
    h.user = { gambDay: gambDayNumber(), gambNet: 0, coins: 100,
      crapsLastRollAt: new Date(Date.now() - 60_000) };
    h.failNext = 2;
    await settleGamblingRound('u1', 900000, 'crapsLastRollAt');
    expect(message()).toMatch(/larger than the balance/i);
  });

  it('NAMES NO CLAUSE, AND SAYS SO, when every bound looks clear', async () => {
    /**
     * The half that keeps the other four worth reading: a settlement whose
     * numbers all look fine was refused by something this function cannot see,
     * and inventing a clause for it would send somebody to the wrong one —
     * worse than the bare message, not better.
     *
     * This used to be the EMPTY string, which made "every bound held" and "we
     * could not work it out" read identically. The first of those is a finding
     * — since App Check went to enforced on Cloud Firestore, a request with a
     * missing or stale token is refused with this same message before any rule
     * is consulted, and a single refusal that broke no bound is what that looks
     * like. So the sentence states the absence and still names no clause.
     */
    h.user = { gambDay: gambDayNumber(), gambNet: 0, coins: 5_000_000,
      rouletteLastSpinAt: new Date(Date.now() - 60_000) };
    h.failNext = 2;
    await settleGamblingRound('u1', 3500, 'rouletteLastSpinAt');
    expect(message())
      .toBe('roulette payout refused (no bound this device can check was broken)'
        + ': Missing or insufficient permissions.');
    for (const invented of [/cap/, /rate limit/, /staked more/, /larger than the balance/, /clock/]) {
      expect(message(), 'a clause was blamed for a settlement that broke no bound')
        .not.toMatch(invented);
    }
  });

  it('AND THE WIN THAT STARTED THIS IS NO LONGER REFUSED AT ALL', async () => {
    /**
     * 1.2M on a day whose net is -600,000, which the rules now allow — see
     * the emulator cases in firestoreRules.test.js and the note in
     * docs/firestore-rules-notes.md. Nothing to report, because nothing was
     * refused: the player is paid.
     */
    h.user = { gambDay: gambDayNumber(), gambNet: -600000, coins: 5_000_000,
      rouletteLastSpinAt: new Date(Date.now() - 60_000) };
    expect(await settleGamblingRound('u1', 1_200_000, 'rouletteLastSpinAt')).toBe(true);
    expect(h.errors).toHaveLength(0);
    expect(h.writes[0].data.coins).toEqual({ __increment: 1_200_000 });
  });

  /**
   * ── AND THE RATE LIMIT CANNOT BE BLAMED BY A SLOW CLOCK ───────────────────
   *
   * The fault: "slots stake refused (a second settlement inside the one-second
   * rate limit): Missing or insufficient permissions." — once, one person,
   * 2026-10-19, build 2.141.0.0.
   *
   * That cause cannot be true on the slots screen. `slotsBetAt` moves only when
   * a stake is taken, a stake is taken only at the top of a paid spin, and the
   * reels take 2,850ms to stop before the next spin can start — so two stakes
   * inside one second is unreachable from that UI by tap, auto-play or bonus.
   *
   * The sentence came from the subtraction: `prevAtMs` is a SERVER stamp and
   * `Date.now()` is the PHONE's clock, so a phone running behind the server
   * made the gap NEGATIVE — and negative is less than a second. Every refusal
   * on that device claimed the rate limit and shadowed the causes that can
   * actually refuse a stake.
   */
  describe('a device whose clock is behind the server', () => {
    /** A stamp in this phone's FUTURE: the server wrote it, the phone's clock
     *  has not got there yet. Three seconds is a drift, not a rate limit. */
    const behindBy = (ms) => new Date(Date.now() + ms);

    it('IS NOT MISTAKEN FOR A SECOND SETTLEMENT INSIDE THE RATE LIMIT', async () => {
      /**
       * Sabotage: put the test back to `Date.now() - prevAtMs < RATE_LIMIT_MS`
       * and this fails — which is the 2.141.0.0 report, word for word.
       */
      h.user = { gambDay: gambDayNumber(), gambNet: 0, coins: 5_000,
        slotsBetAt: behindBy(3_000) };
      h.failNext = 2;
      await settleGamblingRound('u1', -100, 'slotsBetAt', { slotsLastBet: 100 });
      expect(message(), 'a slow clock was reported as a rate limit')
        .not.toMatch(/rate limit/i);
      expect(message(), 'nothing said the clock was the problem').toMatch(/clock is behind/i);
    });

    it('is named first, because a clock that far out breaks the day as well', async () => {
      // gambDay is computed from this clock and compared against one computed
      // from request.time. A device far enough out to break the rate-limit
      // arithmetic is a device that can fail gambleLedgerOk outright, so it is
      // the finding even when another bound also looks broken.
      h.user = { gambDay: gambDayNumber(), gambNet: 0, coins: 10,
        crapsLastRollAt: behindBy(5_000) };
      h.failNext = 2;
      await settleGamblingRound('u1', -2_000, 'crapsLastRollAt');
      expect(message()).toMatch(/clock is behind/i);
    });

    it('does NOT cry clock over ordinary latency', async () => {
      // A stamp read back a few hundred milliseconds "early" is round-trip
      // noise, not a broken clock. Naming it would make the new sentence as
      // useless as the old one.
      h.user = { gambDay: gambDayNumber(), gambNet: 0, coins: 10,
        crapsLastRollAt: behindBy(200) };
      h.failNext = 2;
      await settleGamblingRound('u1', -2_000, 'crapsLastRollAt');
      expect(message()).not.toMatch(/clock/i);
      expect(message(), 'the bound that was actually broken went unnamed')
        .toMatch(/staked more than the balance/i);
    });

    it('and a REAL second-inside-a-second is still named', async () => {
      // The control. Every case above would pass against a build that had
      // simply deleted the rate-limit branch.
      h.user = { gambDay: gambDayNumber(), gambNet: 0, coins: 5_000,
        crapsLastRollAt: new Date(Date.now() - 300) };
      h.failNext = 2;
      await settleGamblingRound('u1', 1_000, 'crapsLastRollAt');
      expect(message()).toMatch(/rate limit/i);
    });
  });

  it('keeps every cause to a fixed sentence, so the throttle still groups them', async () => {
    // Same reason as the cap case above: a delta or a balance in any of these
    // would make every refused spin a new fault document.
    h.user = { gambDay: gambDayNumber(), gambNet: 0, coins: 100,
      crapsLastRollAt: new Date(Date.now() - 60_000) };
    h.failNext = 2;
    await settleGamblingRound('u1', 900000, 'crapsLastRollAt');
    const first = message();
    h.failNext = 2;
    await settleGamblingRound('u1', 777777, 'crapsLastRollAt');
    expect(message(), 'the cause carries per-spin numbers').toBe(first);
  });
});
