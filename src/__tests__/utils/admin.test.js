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

/**
 * WHO IS ALLOWED TO ASK isRealAdmin.
 *
 * "View as player" is implemented by overriding isAdmin() itself rather than
 * threading a flag through every screen that asks — so a screen gets the
 * preview for free, and one added later cannot forget to honour it. That design
 * has exactly one hole, and it is this: a screen that asks isRealAdmin instead
 * opts itself out silently.
 *
 * It happened. Turtle Tycoon's test panel — a row of buttons that write states
 * no player can reach — asked isRealAdmin, so it stayed on screen throughout a
 * preview whose entire job is to show what everybody else sees. Nothing about
 * that reads as wrong at the call site; both names are plausible and only one
 * is correct.
 *
 * So the rule is enforced over the source rather than one screen at a time.
 * Two files may ask: this module, which defines both, and the Settings page,
 * where the toggle lives and must stay reachable while the preview is on.
 */
describe('the view-as-player escape hatch', () => {
  const ALLOWED = ['src/utils/admin.js', 'src/pages/SettingsPage.jsx'];

  /** Comments stripped first. The fix for this bug left a note at the call
   *  site explaining which of the two names to use and why — the single most
   *  useful place to say it — and a guard that tripped over its own
   *  explanation would teach everybody to delete the explanation. */
  const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '');

  it('IS ASKED BY NOBODY EXCEPT THE TOGGLE ITSELF', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const offenders = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== '__tests__') walk(p);
        } else if (/\.jsx?$/.test(e.name)) {
          const rel = p.split(path.sep).join('/');
          if (ALLOWED.includes(rel)) continue;
          if (/\bisRealAdmin\b/.test(code(fs.readFileSync(p, 'utf8')))) offenders.push(rel);
        }
      }
    };
    walk('src');
    expect(offenders, `${offenders.join(', ')} ask isRealAdmin — ask isAdmin, `
      + 'or view-as-player will not hide them').toEqual([]);
  });

  it('and the two that may ask it really do still exist', async () => {
    // Otherwise a rename turns the list above into a rule about nothing, and
    // the case above passes for ever by testing an empty set.
    const fs = await import('fs');
    for (const f of ALLOWED) {
      expect(fs.existsSync(f), `${f} is gone — the allow-list is stale`).toBe(true);
      expect(code(fs.readFileSync(f, 'utf8'))).toMatch(/\bisRealAdmin\b/);
    }
  });

  it('behaves the way the two names promise', () => {
    const admin = { email: 'admin@gmail.com' };
    adminModule.setViewingAsPlayer(true);
    expect(adminModule.isRealAdmin(admin), 'the toggle would become unreachable').toBe(true);
    expect(adminModule.isAdmin(admin), 'the preview shows admin sections').toBe(false);
    adminModule.setViewingAsPlayer(false);
    expect(adminModule.isAdmin(admin)).toBe(true);
  });
});
