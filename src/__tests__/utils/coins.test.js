import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as coins from '../../utils/coins';

vi.mock('../../firebase', () => ({ db: {} }));

const mockGetDoc = vi.fn();
const mockSetDoc = vi.fn();
const mockOnSnapshot = vi.fn();

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, col, id) => ({ _col: col, _id: id })),
  getDoc: (...args) => mockGetDoc(...args),
  setDoc: (...args) => mockSetDoc(...args),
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

describe('canClaimDailyBonus / nextBonusAt', () => {
  it('allows claiming when no bonus has ever been claimed', () => {
    expect(coins.canClaimDailyBonus(null)).toBe(true);
    expect(coins.nextBonusAt(null)).toBe(0);
  });

  it('blocks claiming within the 24h window', () => {
    const now = Date.now();
    const lastDailyBonusAt = { toMillis: () => now };
    expect(coins.canClaimDailyBonus(lastDailyBonusAt)).toBe(false);
    expect(coins.nextBonusAt(lastDailyBonusAt)).toBe(now + coins.BONUS_INTERVAL_MS);
  });

  it('allows claiming after the 24h window has passed', () => {
    const past = Date.now() - coins.BONUS_INTERVAL_MS - 1000;
    expect(coins.canClaimDailyBonus({ toMillis: () => past })).toBe(true);
  });
});

describe('claimDailyBonus', () => {
  it('credits +100 coins and stamps lastDailyBonusAt when off cooldown', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({ coins: 100, lastDailyBonusAt: null }) });
    mockSetDoc.mockResolvedValue();
    const result = await coins.claimDailyBonus('uid1');
    expect(result).toEqual({ claimed: true, coins: 200 });
    expect(mockSetDoc).toHaveBeenCalledWith(
      expect.anything(),
      { coins: 200, lastDailyBonusAt: 'SERVER_TS' },
      { merge: true }
    );
  });

  it('does not credit when still on cooldown', async () => {
    const lastDailyBonusAt = { toMillis: () => Date.now() };
    mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({ coins: 100, lastDailyBonusAt }) });
    const result = await coins.claimDailyBonus('uid1');
    expect(result).toEqual({ claimed: false, coins: 100 });
    expect(mockSetDoc).not.toHaveBeenCalled();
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
