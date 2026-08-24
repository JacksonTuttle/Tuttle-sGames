/**
 * authProviders.test.js — signing in with a Google account.
 *
 * Almost none of this is arithmetic, so what is worth pinning is the handful
 * of decisions that are invisible in the happy path and expensive when wrong:
 *
 *   A CANCELLED SIGN-IN IS NOT A FAILURE. Closing the Google window throws,
 *   like everything else does, and a screen that paints "couldn't sign in" at
 *   somebody who simply changed their mind is worse than one that says nothing.
 *
 *   A POPUP THAT CANNOT OPEN FALLS BACK. "Nothing happened when I tapped it"
 *   is the worst outcome a sign-in button has, and it is what a blocked popup
 *   looks like from the outside.
 *
 *   A PROVIDER THAT IS NOT SWITCHED ON SAYS SO. A console toggle is the
 *   likeliest failure by far, and one generic "sign-in failed" would make a
 *   setting nobody has flipped read as a bug in the game.
 *
 *   APPLE STAYS BUILT WHILE NOT BEING OFFERED. It needs a paid developer
 *   account, a Services ID and a signing key before its toggle means anything,
 *   so its button is off — but the provider, its scopes and its error copy are
 *   all still tested, which is what keeps the way back to one string.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../firebase', () => ({ db: {}, auth: { __auth: true } }));

const h = vi.hoisted(() => ({ google: [], apple: [] }));
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {
    constructor() { this.providerId = 'google.com'; this.params = null; }
    setCustomParameters(p) { this.params = p; h.google.push(p); }
  },
  OAuthProvider: class {
    constructor(id) { this.providerId = id; this.scopes = []; }
    addScope(s) { this.scopes.push(s); h.apple.push(s); }
  },
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  getRedirectResult: vi.fn(),
}));

const A = await import('../../utils/social/authProviders');

const fail = (code) => Object.assign(new Error(code), { code });

describe('the providers on offer', () => {
  it('OFFERS GOOGLE AND NOT APPLE', () => {
    // Apple needs a paid developer account, a Services ID and a signing key
    // before its Firebase toggle means anything, so its button could only ever
    // fail — and a sign-in button that cannot work is worse than no button on
    // the one screen where a player cannot tell a setup step from a bug.
    expect(A.AUTH_PROVIDERS.map(p => p.id)).toEqual(['google']);
  });

  it('KEEPS APPLE BUILT, so switching it on is one string', () => {
    // The whole point of not deleting it. If this ever fails, turning Apple
    // back on has quietly become a feature to write again rather than an
    // addition to OFFERED.
    expect(A.ALL_PROVIDERS.map(p => p.id)).toContain('apple');
    expect(A.providerName('apple'), 'an Apple error would name it wrongly').toBe('Apple');
    expect(() => A.providerFor('apple')).not.toThrow();
  });

  it('offers exactly what OFFERED names, in that order', () => {
    expect(A.AUTH_PROVIDERS.map(p => p.id)).toEqual(A.OFFERED);
  });

  it('ALWAYS ASKS WHICH GOOGLE ACCOUNT', () => {
    // Without this, a phone that has signed in once goes straight back into
    // that account on every later tap — which on a shared family device is
    // somebody else's coins, silently.
    const p = A.providerFor('google');
    expect(p.params, 'it will reuse whoever signed in last').toEqual({ prompt: 'select_account' });
  });

  it('ASKS APPLE FOR THE NAME, which it only ever sends once', () => {
    // Apple returns the name on the FIRST authorisation and never again. Miss
    // it and every Apple player is permanently named after their email prefix,
    // with no way to go back and ask.
    const p = A.providerFor('apple');
    expect(p.providerId).toBe('apple.com');
    expect(p.scopes).toContain('name');
    expect(p.scopes).toContain('email');
  });

  it('throws on a provider nobody offers', () => {
    expect(() => A.providerFor('myspace')).toThrow(/no such sign-in provider/i);
  });
});

describe('signing in', () => {
  it('hands back the user', async () => {
    const user = { uid: 'u1', isAnonymous: false };
    const popup = vi.fn(async () => ({ user }));
    expect(await A.signInWithProvider('google', { popup })).toBe(user);
  });

  it('TREATS A CLOSED WINDOW AS NOTHING HAPPENING, not as an error', async () => {
    for (const code of ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled']) {
      const popup = vi.fn(async () => { throw fail(code); });
      const redirect = vi.fn();
      await expect(A.signInWithProvider('google', { popup, redirect }), code).resolves.toBeNull();
      expect(redirect, `${code} sent them off on a redirect`).not.toHaveBeenCalled();
    }
  });

  it('FALLS BACK TO A REDIRECT when no popup can open', async () => {
    // The alternative is a button that does nothing at all, which is the one
    // outcome a sign-in button must never have.
    for (const code of ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment']) {
      const popup = vi.fn(async () => { throw fail(code); });
      const redirect = vi.fn(async () => {});
      expect(await A.signInWithProvider('google', { popup, redirect })).toBeNull();
      expect(redirect, `${code} was not retried as a redirect`).toHaveBeenCalledTimes(1);
    }
  });

  it('DOES NOT SWALLOW A REAL FAILURE', async () => {
    // A provider that is switched off must reach the screen. Falling back to a
    // redirect here would fail again, slower, on a page the player has left.
    const popup = vi.fn(async () => { throw fail('auth/operation-not-allowed'); });
    const redirect = vi.fn();
    await expect(A.signInWithProvider('apple', { popup, redirect }))
      .rejects.toMatchObject({ code: 'auth/operation-not-allowed' });
    expect(redirect).not.toHaveBeenCalled();
  });

  it('tries the provider it was asked for', async () => {
    const popup = vi.fn(async () => ({ user: { uid: 'a' } }));
    await A.signInWithProvider('apple', { popup });
    expect(popup.mock.calls[0][1].providerId).toBe('apple.com');
  });
});

describe('a redirect coming back', () => {
  it('reports the failure rather than losing it', async () => {
    const err = fail('auth/unauthorized-domain');
    const { user, error } = await A.completeRedirectSignIn(async () => { throw err; });
    expect(user).toBeNull();
    expect(error).toBe(err);
  });

  it('is quiet when there was no redirect', async () => {
    expect(await A.completeRedirectSignIn(async () => null))
      .toEqual({ user: null, error: null });
  });
});

describe('what a player is told', () => {
  it('NAMES THE CONSOLE STEP when a provider is not switched on', () => {
    // The likeliest failure for months, because Apple needs a paid developer
    // account, a Services ID and a key before its toggle means anything —
    // none of which any code here can do. Guest mode already reports the
    // Anonymous provider the same way.
    const msg = A.providerErrorMessage(fail('auth/operation-not-allowed'), 'apple');
    expect(msg).toMatch(/Apple/);
    expect(msg, 'it reads as a bug in the game rather than a setting').toMatch(/Firebase/);
  });

  it('names the domain list when the site is not on it', () => {
    expect(A.providerErrorMessage(fail('auth/unauthorized-domain'), 'google'))
      .toMatch(/authorised domains/i);
  });

  it('DOES NOT PROMISE TO LINK AN EXISTING ACCOUNT', () => {
    // Linking on a matching email would join two accounts on the strength of
    // the one thing an account is worth taking over for. The message sends
    // them back the way they came instead.
    const msg = A.providerErrorMessage(fail('auth/account-exists-with-different-credential'), 'google');
    expect(msg).toMatch(/already have an account/i);
    expect(msg, 'it offers a link this code does not do').not.toMatch(/link/i);
  });

  it('always says something, for a code nobody has seen', () => {
    expect(A.providerErrorMessage(fail('auth/wat'), 'google')).toMatch(/Google/);
    expect(A.providerErrorMessage(undefined, 'apple')).toMatch(/Apple/);
  });
});
