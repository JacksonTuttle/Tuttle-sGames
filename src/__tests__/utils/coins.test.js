import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as coins from '../../utils/coins';

// `auth` is needed because coins.js now asks guest.js whether the current
// session is a guest before moving any balance. currentUser is null here,
// which reads as "not a guest" — the payout paths under test are the
// signed-in ones.
vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));

const mockGetDoc = vi.fn();
const mockSetDoc = vi.fn();
const mockUpdateDoc = vi.fn();
const mockOnSnapshot = vi.fn();

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, col, id) => ({ _col: col, _id: id })),
  getDoc: (...args) => mockGetDoc(...args),
  setDoc: (...args) => mockSetDoc(...args),
  updateDoc: (...args) => mockUpdateDoc(...args),
  increment: vi.fn((n) => ({ _increment: n })),
  onSnapshot: (...args) => mockOnSnapshot(...args),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
}));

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
    mockGetDoc.mockResolvedValue({ exists: () => false, data: () => ({}) });
    mockUpdateDoc.mockResolvedValue();
    const result = await coins.claimDailyBonus('uid1');
    expect(result).toEqual({ claimed: true, amount: 100, streak: 1 });
    expect(mockUpdateDoc).toHaveBeenCalledWith(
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
    const [y, m, d] = coins.bonusDateStr().split('-').map(Number);
    const yesterday = new Date(Date.UTC(y, m - 1, d));
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const yesterdayStr = yesterday.toISOString().slice(0, 10);
    mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({ lastBonusDate: yesterdayStr, bonusStreak: 2 }) });
    mockUpdateDoc.mockResolvedValue();
    const result = await coins.claimDailyBonus('uid1');
    expect(result).toEqual({ claimed: true, amount: 300, streak: 3 });
    expect(mockUpdateDoc).toHaveBeenCalledWith(
      expect.anything(),
      {
        coins: { _increment: 300 },
        lastBonusDate: coins.bonusDateStr(),
        lastDailyBonusAt: 'SERVER_TS',
        bonusStreak: 3,
      }
    );
  });

  it('resets the streak to 1 when the last claim was not yesterday', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({ lastBonusDate: '2020-01-01', bonusStreak: 9 }) });
    mockUpdateDoc.mockResolvedValue();
    const result = await coins.claimDailyBonus('uid1');
    expect(result).toEqual({ claimed: true, amount: 100, streak: 1 });
  });

  it('treats a rules rejection (already claimed today) as claimed:false, not an error', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => false, data: () => ({}) });
    mockUpdateDoc.mockRejectedValue({ code: 'permission-denied' });
    const result = await coins.claimDailyBonus('uid1');
    expect(result).toEqual({ claimed: false });
  });

  it('creates the starting profile doc then retries when no doc exists', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => false, data: () => ({}) });
    mockUpdateDoc
      .mockRejectedValueOnce({ code: 'not-found' })
      .mockResolvedValueOnce();
    mockSetDoc.mockResolvedValue();
    const result = await coins.claimDailyBonus('uid1');
    expect(result).toEqual({ claimed: true, amount: 100, streak: 1 });
    expect(mockSetDoc).toHaveBeenCalledWith(expect.anything(), { coins: coins.STARTING_COINS }, { merge: true });
    expect(mockUpdateDoc).toHaveBeenCalledTimes(2);
  });

  it('rethrows genuine failures so the UI can show a retry message', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => false, data: () => ({}) });
    mockUpdateDoc.mockRejectedValue({ code: 'unavailable' });
    await expect(coins.claimDailyBonus('uid1')).rejects.toMatchObject({ code: 'unavailable' });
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
    expect(coins.nextBonusAmount(yesterdayStr, 2)).toBe(300);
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
