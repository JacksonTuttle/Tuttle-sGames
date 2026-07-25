import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as adminModule from '../../utils/admin';

vi.mock('../../firebase', () => ({ db: {} }));

const mockSetDoc = vi.fn();
const mockOnSnapshot = vi.fn();

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, col, id) => ({ _col: col, _id: id })),
  setDoc: (...args) => mockSetDoc(...args),
  onSnapshot: (...args) => mockOnSnapshot(...args),
}));

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('isAdmin', () => {
  it('is true only for the admin email', () => {
    expect(adminModule.isAdmin({ email: 'admin@gmail.com' })).toBe(true);
    expect(adminModule.isAdmin({ email: 'someone@gmail.com' })).toBe(false);
    expect(adminModule.isAdmin(null)).toBe(false);
  });
});

describe('statusFor', () => {
  it('defaults to enabled when missing', () => {
    expect(adminModule.statusFor({}, 'golf')).toBe('enabled');
    expect(adminModule.statusFor({ golf: 'test' }, 'golf')).toBe('test');
  });
});

describe('listenGameStatus', () => {
  it('passes through doc data, defaulting to enabled', () => {
    mockOnSnapshot.mockImplementation((_ref, onNext) => {
      onNext({ exists: () => true, data: () => ({ golf: 'disabled' }) });
      return () => {};
    });
    const callback = vi.fn();
    adminModule.listenGameStatus(callback);
    expect(callback).toHaveBeenCalledWith(expect.objectContaining({ golf: 'disabled' }));
  });

  it('returns the default status object when the doc does not exist', () => {
    mockOnSnapshot.mockImplementation((_ref, onNext) => {
      onNext({ exists: () => false });
      return () => {};
    });
    const callback = vi.fn();
    adminModule.listenGameStatus(callback);
    expect(callback).toHaveBeenCalledWith({ blackjack: 'test-admin', dailyGolf: 'test-admin', dailyRacer: 'test-admin', craps: 'test-admin', grandPrix: 'test-admin', roulette: 'test-admin', slots: 'test-admin', dailyWordHunt: 'test-admin' });
  });
});

describe('setGameStatus', () => {
  it('merges the status for the given game', async () => {
    await adminModule.setGameStatus('fivecrowns', 'test');
    expect(mockSetDoc).toHaveBeenCalledWith(
      expect.objectContaining({ _col: 'appConfig', _id: 'games' }),
      { fivecrowns: 'test' },
      { merge: true }
    );
  });
});
