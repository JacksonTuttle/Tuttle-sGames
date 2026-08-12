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

describe('view as a player', () => {
  const theAdmin = { email: 'admin@gmail.com' };
  const aPlayer = { email: 'someone@gmail.com' };

  afterEach(() => adminModule.setViewingAsPlayer(false));

  it('turns isAdmin off while previewing', () => {
    // Every admin control in the app asks isAdmin, so overriding it here is
    // what makes the preview reach all of them at once.
    expect(adminModule.isAdmin(theAdmin)).toBe(true);
    adminModule.setViewingAsPlayer(true);
    expect(adminModule.isAdmin(theAdmin)).toBe(false);
  });

  it('keeps isRealAdmin true, so the toggle stays reachable', () => {
    // If this followed the preview too, the switch would hide itself the
    // moment it was turned on and there'd be no way back to admin.
    adminModule.setViewingAsPlayer(true);
    expect(adminModule.isRealAdmin(theAdmin)).toBe(true);
  });

  it('restores admin when switched back off', () => {
    adminModule.setViewingAsPlayer(true);
    adminModule.setViewingAsPlayer(false);
    expect(adminModule.isViewingAsPlayer()).toBe(false);
    expect(adminModule.isAdmin(theAdmin)).toBe(true);
  });

  it('never promotes a non-admin', () => {
    adminModule.setViewingAsPlayer(false);
    expect(adminModule.isRealAdmin(aPlayer)).toBe(false);
    expect(adminModule.isAdmin(aPlayer)).toBe(false);
    expect(adminModule.isRealAdmin(null)).toBe(false);
  });

  it('persists, so a reload does not silently hand admin back', () => {
    adminModule.setViewingAsPlayer(true);
    expect(localStorage.getItem('viewAsPlayer')).toBe('1');
    expect(adminModule.isViewingAsPlayer()).toBe(true);
  });

  it('reads as off when storage is unavailable', () => {
    const real = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new Error('blocked'); },
    });
    // Failing closed here means an admin never gets stuck previewing on a
    // device where storage is blocked.
    expect(adminModule.isViewingAsPlayer()).toBe(false);
    expect(adminModule.isAdmin(theAdmin)).toBe(true);
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: real });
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
    // The PROPERTY, not the literal map: a new game arriving is normal, and a
    // test that has to be edited every time one does is a test that gets
    // edited without being read. What actually matters is that every default
    // is admin-only — a game that shipped visible to everybody by accident is
    // the failure this is guarding against.
    const defaults = callback.mock.calls[0][0];
    expect(Object.keys(defaults).length).toBeGreaterThan(6);
    for (const [game, status] of Object.entries(defaults)) {
      expect(status, `${game} does not default to admin-only`).toBe('test-admin');
    }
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
