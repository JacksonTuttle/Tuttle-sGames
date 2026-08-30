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

describe('the committed site key', () => {
  /**
   * ── THIS TEST EXISTS TO FIRE WHEN THE KEY CHANGES ────────────────────────
   *
   * It used to assert SITE_KEY was EMPTY, with the message "a key was
   * committed — check it is the intended one", and it did exactly that job the
   * moment a real key went in. The assertion moves rather than disappears,
   * because the thing worth guarding was never "there is no key" — it was
   * "nobody changed the key without noticing".
   */
  it('IS A REAL ENTERPRISE SITE KEY, not a placeholder', async () => {
    const { SITE_KEY } = await import('../../utils/appCheck');
    expect(SITE_KEY, 'the App Check key was cleared').toBeTruthy();
    // reCAPTCHA site keys are 40 characters and begin 6L. A truncated paste is
    // the likeliest way this breaks, and it fails at runtime and nowhere else.
    expect(SITE_KEY, 'the key does not look like a reCAPTCHA site key')
      .toMatch(/^6L[A-Za-z0-9_-]{38}$/);
  });

  it('IS NOT GOOGLE\'S PUBLIC TEST KEY', async () => {
    /**
     * The one substitution that would leave every screen looking perfectly
     * healthy while the control did nothing: Google's documented test key
     * always returns a passing score, for anybody, from anywhere. An app
     * running on it sends valid-looking tokens and verifies nothing.
     */
    const { SITE_KEY } = await import('../../utils/appCheck');
    expect(SITE_KEY, 'the app is running on the always-passes test key')
      .not.toBe('6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI');
  });

  it('starts App Check on its own, with no argument', async () => {
    // What main.jsx actually calls. The parameter exists for the tests below;
    // the real path takes the default.
    const m = await import('../../utils/appCheck');
    m._resetAppCheck();
    expect(m.startAppCheck(), 'App Check does not start from the committed key')
      .toBe(true);
  });

  it('and still does nothing when handed no key at all', async () => {
    // The path that protected every build before the key existed, kept because
    // it is what a revoked or removed key falls back to.
    const m = await import('../../utils/appCheck');
    m._resetAppCheck();
    expect(m.startAppCheck('')).toBe(false);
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
