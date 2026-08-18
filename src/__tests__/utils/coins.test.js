import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import * as coins from '../../utils/coins';
import { auth } from '../../firebase';

// `auth` is needed because coins.js now asks guest.js whether the current
// session is a guest before moving any balance. currentUser is null here,
// which reads as "not a guest" — the payout paths under test are the
// signed-in ones.
vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));

const mockGetDoc = vi.fn();
const mockSetDoc = vi.fn();
const mockUpdateDoc = vi.fn();
const mockOnSnapshot = vi.fn();

/**
 * The transaction, standing in for the real one.
 *
 * `txGet` is what the CLAIM reads and `mockGetDoc` is what a plain cached read
 * would return, and they are deliberately separate handles. That separation is
 * the whole point of the mock: it is what lets a test hand the transaction the
 * committed document and hand `getDoc` a stale one, and then check which of the
 * two the streak was computed from. With one shared handle the bug that started
 * all this would be untestable.
 */
const txGet = vi.fn();
const txUpdate = vi.fn();
const mockRunTransaction = vi.fn(async (_db, fn) =>
  fn({ get: txGet, update: txUpdate }));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, col, id) => ({ _col: col, _id: id })),
  getDoc: (...args) => mockGetDoc(...args),
  setDoc: (...args) => mockSetDoc(...args),
  updateDoc: (...args) => mockUpdateDoc(...args),
  increment: vi.fn((n) => ({ _increment: n })),
  onSnapshot: (...args) => mockOnSnapshot(...args),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  runTransaction: (...args) => mockRunTransaction(...args),
}));

/** A committed user document for the transaction to read. */
const committed = (data) => txGet.mockResolvedValue(
  { exists: () => data !== null, data: () => data || {} });

/** Yesterday, in the same Central-Time terms the streak is measured in. */
const yesterdayStr = () => {
  const [y, m, d] = coins.bonusDateStr().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('getOrInitUserCoins', () => {
  it('returns existing coins balance', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({ coins: 250 }) });
    expect(await coins.getOrInitUserCoins('uid1')).toBe(250);
    expect(mockSetDoc).not.toHaveBeenCalled();
  });

  it('initializes a new user to STARTING_COINS', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => false, data: () => ({}) });
    mockSetDoc.mockResolvedValue();
    expect(await coins.getOrInitUserCoins('uid1')).toBe(coins.STARTING_COINS);
    expect(mockSetDoc).toHaveBeenCalledWith(expect.anything(), { coins: coins.STARTING_COINS }, { merge: true });
  });
});

describe('canClaimDailyBonus / secondsUntilNextBonus', () => {
  it('allows claiming when no bonus has ever been claimed', () => {
    expect(coins.canClaimDailyBonus(null)).toBe(true);
    expect(coins.canClaimDailyBonus(undefined)).toBe(true);
  });

  it('blocks claiming again on the same Central-Time day', () => {
    expect(coins.canClaimDailyBonus(coins.bonusDateStr())).toBe(false);
  });

  it('allows claiming when the stored date is a previous day', () => {
    expect(coins.canClaimDailyBonus('2020-01-01')).toBe(true);
  });

  it('counts down to the next midnight CT', () => {
    const s = coins.secondsUntilNextBonus();
    expect(s).toBeGreaterThan(0);
    expect(s).toBeLessThanOrEqual(86400);
  });
});

describe('claimDailyBonus', () => {
  it('claims +100 with today stamped and a fresh streak of 1 when there is no prior claim', async () => {
    committed({});
    const result = await coins.claimDailyBonus('uid1');
    expect(result).toEqual({ claimed: true, amount: 100, streak: 1 });
    expect(txUpdate).toHaveBeenCalledWith(
      expect.anything(),
      {
        coins: { _increment: 100 },
        lastBonusDate: coins.bonusDateStr(),
        lastDailyBonusAt: 'SERVER_TS',
        bonusStreak: 1,
      }
    );
  });

  it('extends the streak (and scales the payout) when the last claim was yesterday', async () => {
    committed({ lastBonusDate: yesterdayStr(), bonusStreak: 2 });
    const result = await coins.claimDailyBonus('uid1');
    expect(result).toEqual({ claimed: true, amount: 400, streak: 3 });
    expect(txUpdate).toHaveBeenCalledWith(
      expect.anything(),
      {
        coins: { _increment: 400 },
        lastBonusDate: coins.bonusDateStr(),
        lastDailyBonusAt: 'SERVER_TS',
        bonusStreak: 3,
      }
    );
  });

  it('resets the streak to 1 when the last claim was not yesterday', async () => {
    committed({ lastBonusDate: '2020-01-01', bonusStreak: 9 });
    const result = await coins.claimDailyBonus('uid1');
    expect(result).toEqual({ claimed: true, amount: 100, streak: 1 });
  });

  it('READS THE COMMITTED DOCUMENT, NOT A CACHED ONE — the streak-reset bug', async () => {
    // THE REPORT: "people's daily streak has gone away and went back to 1."
    //
    // `getDoc` is allowed to answer out of the local cache, and on a phone that
    // has been in a pocket since yesterday it does. The old claim read it,
    // found a document saying the streak was long dead, wrote bonusStreak: 1 —
    // and every check agreed, because resetting to 1 is always legal and a
    // 100-coin payout matches a day-1 streak exactly. A player on day fourteen
    // got 100 coins instead of 25,000 and lost two weeks, silently.
    //
    // So: the cache says the streak is broken, the server says it is alive on
    // day 7. The claim has to believe the server.
    mockGetDoc.mockResolvedValue({
      exists: () => true, data: () => ({ lastBonusDate: '2020-01-01', bonusStreak: 1 }),
    });
    committed({ lastBonusDate: yesterdayStr(), bonusStreak: 7 });

    const result = await coins.claimDailyBonus('uid1');
    expect(result, 'the claim was computed from the stale cached document')
      .toEqual({ claimed: true, amount: 12800, streak: 8 });
    expect(txUpdate).toHaveBeenCalledWith(expect.anything(),
      expect.objectContaining({ bonusStreak: 8 }));
    // And the plain read is not consulted at all on this path any more.
    expect(mockGetDoc).not.toHaveBeenCalled();
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });

  it('DECIDES "ALREADY CLAIMED" FROM THE DOCUMENT, not from a refusal', async () => {
    // These were the same outcome before, and that is the other half of the
    // bug. Every way a write could be refused reported back as "you already
    // claimed", so a real failure told the player their bonus was safely
    // banked, the modal shut for the day, `lastBonusDate` was never written —
    // and the next day found a gap and started the streak again at 1.
    committed({ lastBonusDate: coins.bonusDateStr(), bonusStreak: 4 });
    expect(await coins.claimDailyBonus('uid1')).toEqual({ claimed: false, reason: 'already' });
    expect(txUpdate, 'it wrote anyway').not.toHaveBeenCalled();
  });

  it('DOES NOT CALL A REFUSED WRITE "ALREADY CLAIMED"', async () => {
    // The inverted half of the case above. A permission-denied on a day that
    // has NOT been claimed is a genuine failure and has to reach the caller as
    // one, so the modal stays open and the day is not silently burned.
    committed({ lastBonusDate: yesterdayStr(), bonusStreak: 4 });
    mockRunTransaction.mockRejectedValueOnce({ code: 'permission-denied' });
    await expect(coins.claimDailyBonus('uid1'))
      .rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('says why when a guest taps claim, rather than silently doing nothing', async () => {
    // A guest has no balance to pay into, which is by design — but the modal
    // used to close on a bare `claimed: false` with nothing said, so it read
    // as the button being broken.
    auth.currentUser = { isAnonymous: true };
    try {
      expect(await coins.claimDailyBonus('uid1')).toEqual({ claimed: false, reason: 'guest' });
    } finally {
      auth.currentUser = null;
    }
  });

  it('creates the starting profile doc then retries when no doc exists', async () => {
    txGet
      .mockResolvedValueOnce({ exists: () => false, data: () => ({}) })
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ coins: 100 }) });
    mockSetDoc.mockResolvedValue();
    const result = await coins.claimDailyBonus('uid1');
    expect(result).toEqual({ claimed: true, amount: 100, streak: 1 });
    expect(mockSetDoc).toHaveBeenCalledWith(expect.anything(), { coins: coins.STARTING_COINS }, { merge: true });
    expect(mockRunTransaction).toHaveBeenCalledTimes(2);
  });

  it('rethrows genuine failures so the UI can show a retry message', async () => {
    committed({});
    mockRunTransaction.mockRejectedValueOnce({ code: 'unavailable' });
    await expect(coins.claimDailyBonus('uid1')).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('REFUSES TO GUESS WHEN IT CANNOT REACH THE SERVER', async () => {
    // The design call worth stating: a transaction fails offline rather than
    // serving a cached copy. That is the RIGHT trade here — not claiming today
    // costs a minute's annoyance, and claiming against a stale read costs two
    // weeks of streak. It must never quietly succeed with a reset.
    committed({ lastBonusDate: yesterdayStr(), bonusStreak: 11 });
    mockRunTransaction.mockRejectedValueOnce({ code: 'unavailable' });
    await expect(coins.claimDailyBonus('uid1')).rejects.toBeTruthy();
    expect(txUpdate, 'it wrote a streak while offline').not.toHaveBeenCalled();
  });
});

describe('the doubling streak ladder', () => {
  it('doubles every day from 100 up to the cap', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(coins.bonusForStreak))
      .toEqual([100, 200, 400, 800, 1600, 3200, 6400, 12800]);
  });

  it('flattens at the cap instead of running away', () => {
    // Day 9 doubled is 25,600. Without the clamp day 30 pays 5 billion, which
    // ends the economy in a month.
    expect(coins.bonusForStreak(coins.DAILY_BONUS_MAX_STREAK_DAY)).toBe(coins.DAILY_BONUS_CAP);
    for (const day of [9, 10, 25, 100, 3650]) {
      expect(coins.bonusForStreak(day), `day ${day}`).toBe(coins.DAILY_BONUS_CAP);
    }
    expect(coins.DAILY_BONUS_CAP).toBe(25000);
  });

  it('pays nothing for a streak that has not started', () => {
    for (const day of [0, -1, undefined, null, NaN]) {
      expect(coins.bonusForStreak(day), `day ${day}`).toBe(0);
    }
  });

  it('never pays less than the day before', () => {
    for (let day = 2; day <= 40; day++) {
      expect(coins.bonusForStreak(day), `day ${day}`)
        .toBeGreaterThanOrEqual(coins.bonusForStreak(day - 1));
    }
  });

  it('matches the table firestore.rules pays out from', () => {
    // The rule pins the coin delta to its own copy of this ladder — it has no
    // pow(), so it carries a literal table. Drift doesn't misprice a claim,
    // it makes every claim permission-denied: the bonus modal would simply
    // stop working, with nothing in the client to explain why.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const table = rules
      .match(/function dailyBonusFor\(streak\)\s*\{\s*return \[([^\]]+)\]/)[1]
      .split(',').map(n => Number(n.trim()));
    const [, cutoff] = rules.match(/streak < (\d+) \? streak - 1 :\s*(\d+)/);
    expect(Number(cutoff)).toBe(coins.DAILY_BONUS_MAX_STREAK_DAY);
    expect(table).toHaveLength(coins.DAILY_BONUS_MAX_STREAK_DAY);
    table.forEach((amount, i) => {
      expect(amount, `rules day ${i + 1}`).toBe(coins.bonusForStreak(i + 1));
    });
  });
});

describe('nextBonusAmount', () => {
  it('is the base amount with no prior claim', () => {
    expect(coins.nextBonusAmount(null, 0)).toBe(100);
  });

  it('resets to the base amount after a gap', () => {
    expect(coins.nextBonusAmount('2020-01-01', 9)).toBe(100);
  });

  it('scales with the streak when the last claim was yesterday', () => {
    const [y, m, d] = coins.bonusDateStr().split('-').map(Number);
    const yesterday = new Date(Date.UTC(y, m - 1, d));
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const yesterdayStr = yesterday.toISOString().slice(0, 10);
    expect(coins.nextBonusAmount(yesterdayStr, 2)).toBe(400);
  });
});

describe('adjustUserCoins', () => {
  it('adds coins to the existing balance', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({ coins: 50 }) });
    mockSetDoc.mockResolvedValue();
    await coins.adjustUserCoins('uid1', 25);
    expect(mockSetDoc).toHaveBeenCalledWith(expect.anything(), { coins: 75 }, { merge: true });
  });

  it('clamps the result at 0 when subtracting more than the balance', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({ coins: 10 }) });
    mockSetDoc.mockResolvedValue();
    await coins.adjustUserCoins('uid1', -50);
    expect(mockSetDoc).toHaveBeenCalledWith(expect.anything(), { coins: 0 }, { merge: true });
  });

  it('is a no-op when delta is 0', async () => {
    await coins.adjustUserCoins('uid1', 0);
    expect(mockGetDoc).not.toHaveBeenCalled();
    expect(mockSetDoc).not.toHaveBeenCalled();
  });
});
