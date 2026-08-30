/**
 * appCheck.test.js — the control that must never be the thing that breaks.
 *
 * ── WHY THIS IS TESTED AT ALL, GIVEN IT IS TWENTY LINES ─────────────────────
 *
 * Because its failure mode is the whole app. App Check runs before React does,
 * on every launch, before anything a player can see — so a throw here is not a
 * degraded feature, it is a white screen, and it would happen first to the
 * people most likely to trip it: an old phone, a blocked Google script, a
 * flaky first load.
 *
 * A security control that can take the app down is worth less than the risk it
 * covers. So the two things asserted are that it does nothing without a key,
 * and that it cannot throw whatever happens.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';

const mockInit = vi.fn();
vi.mock('../../firebase', () => ({ app: {} }));
vi.mock('firebase/app-check', () => ({
  initializeAppCheck: (...args) => mockInit(...args),
  ReCaptchaEnterpriseProvider: class { constructor(key) { this.key = key; } },
}));

beforeEach(() => { mockInit.mockReset(); vi.resetModules(); });

describe('before a site key exists', () => {
  it('DOES NOTHING AT ALL, so shipping it changes nothing', async () => {
    // The only safe way to ship a control whose failure mode is locking every
    // player out: inert until somebody deliberately turns it on.
    const m = await import('../../utils/appCheck');
    m._resetAppCheck();
    expect(m.SITE_KEY, 'a key was committed — check it is the intended one').toBe('');
    expect(m.startAppCheck()).toBe(false);
    expect(mockInit, 'App Check initialised without a key').not.toHaveBeenCalled();
  });
});

describe('when a key is set', () => {
  // The key is a parameter defaulting to SITE_KEY, so this path is reachable
  // without committing a real one.
  const KEY = 'test-site-key';

  it('starts once, and only once', async () => {
    const m = await import('../../utils/appCheck');
    m._resetAppCheck();
    expect(m.startAppCheck(KEY)).toBe(true);
    expect(m.startAppCheck(KEY), 'a second call re-initialised App Check').toBe(false);
    expect(mockInit).toHaveBeenCalledTimes(1);
  });

  it('keeps the token fresh, so a long game does not start failing halfway', async () => {
    const m = await import('../../utils/appCheck');
    m._resetAppCheck();
    m.startAppCheck(KEY);
    expect(mockInit.mock.calls[0][1].isTokenAutoRefreshEnabled).toBe(true);
  });

  it('NEVER THROWS, WHATEVER THE SDK DOES', async () => {
    /**
     * The property that matters most. A blocked reCAPTCHA script, a revoked
     * key, an offline first load — all of them have to degrade to "no token"
     * rather than to "no app". This runs before React mounts, so an escaped
     * throw is a blank screen with no way back.
     */
    mockInit.mockImplementation(() => { throw new Error('reCAPTCHA blocked'); });
    const m = await import('../../utils/appCheck');
    m._resetAppCheck();
    expect(() => m.startAppCheck(KEY)).not.toThrow();
    expect(m.startAppCheck(KEY)).toBe(false);
  });
});

describe('where it is started', () => {
  it('GOES UP BEFORE REACT, not inside a component', () => {
    /**
     * The token has to be attached before the first Firebase request, and the
     * first one goes out while auth resolves during App's own mount. Starting
     * it in a component would leave the opening requests of every session
     * unverified — precisely the window an attacker would use once enforcement
     * is on.
     */
    const main = fs.readFileSync('src/main.jsx', 'utf8');
    expect(main, 'App Check is no longer started at the entry point')
      .toMatch(/startAppCheck\(\)/);
    expect(main.indexOf('startAppCheck()'),
      'App Check is started after React has already been mounted')
      .toBeLessThan(main.indexOf('createRoot('));
  });
});
