import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as coins from '../../utils/coins';

vi.mock('../../firebase', () => ({ db: {} }));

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
  it('claims via a blind server-side increment (+100) with today stamped', async () => {
    mockUpdateDoc.mockResolvedValue();
    const result = await coins.claimDailyBonus('uid1');
    expect(result).toEqual({ claimed: true });
    expect(mockUpdateDoc).toHaveBeenCalledWith(
      expect.anything(),
      {
        coins: { _increment: coins.DAILY_BONUS_AMOUNT },
        lastBonusDate: coins.bonusDateStr(),
        lastDailyBonusAt: 'SERVER_TS',
      }
    );
  });

  it('treats a rules rejection (already claimed today) as claimed:false, not an error', async () => {
    mockUpdateDoc.mockRejectedValue({ code: 'permission-denied' });
    const result = await coins.claimDailyBonus('uid1');
    expect(result).toEqual({ claimed: false });
  });

  it('creates the starting profile doc then retries when no doc exists', async () => {
    mockUpdateDoc
      .mockRejectedValueOnce({ code: 'not-found' })
      .mockResolvedValueOnce();
    mockSetDoc.mockResolvedValue();
    const result = await coins.claimDailyBonus('uid1');
    expect(result).toEqual({ claimed: true });
    expect(mockSetDoc).toHaveBeenCalledWith(expect.anything(), { coins: coins.STARTING_COINS }, { merge: true });
    expect(mockUpdateDoc).toHaveBeenCalledTimes(2);
  });

  it('rethrows genuine failures so the UI can show a retry message', async () => {
    mockUpdateDoc.mockRejectedValue({ code: 'unavailable' });
    await expect(coins.claimDailyBonus('uid1')).rejects.toMatchObject({ code: 'unavailable' });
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
