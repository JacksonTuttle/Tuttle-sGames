/**
 * legalPagesPublic.test.jsx — the Terms and the Privacy Policy, without an
 * account.
 *
 * ── THE BUG THIS COMES FROM ─────────────────────────────────────────────────
 *
 * Reported the day the agreement checkbox shipped: "when I click on terms of
 * use or privacy policy, it doesn't show them and it just takes me back to the
 * home page."
 *
 * Both routes were inside <ProtectedRoute>, which sends anybody signed out to
 * the login screen. So the sign-up form asked people to agree to two documents
 * they were not allowed to read — and it had been wrong before the checkbox
 * existed, because somebody deciding whether to sign up at all could not see
 * what they would be agreeing to either.
 *
 * ── WHY THIS TESTS THE ROUTER AND NOT THE LINKS ─────────────────────────────
 *
 * There was already a test asserting the sign-up screen links to `/terms` and
 * `/privacy`, and it passed the whole time. Of course it did: the links were
 * perfect and the destination was guarded. Checking that a link EXISTS proves
 * nothing about what happens when somebody follows it, which is why this one
 * renders the real router at the real path with nobody signed in.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, screen, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ user: null }));

// Signed out, which is the entire point — onAuthStateChanged is what
// ProtectedRoute reads to decide whether to redirect.
vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth, cb) => { cb(h.user); return () => {}; },
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  updateProfile: vi.fn(),
  fetchSignInMethodsForEmail: vi.fn(async () => []),
  GoogleAuthProvider: class {},
  signInAnonymously: vi.fn(),
  getRedirectResult: vi.fn(async () => null),
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
}));
vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../utils/social/friends', () => ({
  syncDisplayName: () => {}, setActiveGame: () => {}, clearActiveGame: () => {},
}));
vi.mock('../../utils/social/guest', () => ({
  syncGuestFlag: () => {}, isGuest: () => false, signInAsGuest: vi.fn(),
  isGuestModeDisabled: () => false,
  // ProtectedRoute reads the guest hand-off marker; the form clears it.
  guestSignupPending: () => false, clearGuestSignup: () => {},
}));
vi.mock('../../utils/social/admin', () => ({ syncFounderFlag: () => {} }));
vi.mock('../../hooks/usePlaytimeTracker', () => ({ usePlaytimeTracker: () => {} }));
vi.mock('../../utils/errorLog', () => ({ installGlobalErrorLogging: () => {}, logClientError: () => {} }));

const { default: App } = await import('../../App');

/** Open the app at a hash route, the way a pasted link or a new tab does. */
const openAt = async (path) => {
  window.location.hash = `#${path}`;
  const out = render(<App />);
  // Every screen in this app is a lazy chunk (see lazyRoute in App.jsx), so the
  // first render is the loading state and the page arrives a tick or two later.
  // Waited for rather than slept through, so this does not become a test that
  // passes on a fast machine and flakes on a slow one.
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  return out;
};

beforeEach(() => { h.user = null; });

describe('the documents sign-up asks you to agree to', () => {
  it('SHOWS THE TERMS TO SOMEBODY WITH NO ACCOUNT', async () => {
    await openAt('/terms');
    await waitFor(() => expect(screen.queryByText(/Terms of Use/i),
      'a signed-out visitor was bounced off the Terms').toBeTruthy());
    // And it is the document, not the login screen wearing its name.
    expect(document.body.textContent,
      'it redirected to the login screen').not.toMatch(/Create Account|Forgot password/i);
  });

  it('SHOWS THE PRIVACY POLICY TOO', async () => {
    await openAt('/privacy');
    await waitFor(() => expect(screen.queryByText(/Privacy Policy/i),
      'a signed-out visitor was bounced off the Privacy Policy').toBeTruthy());
    expect(document.body.textContent).not.toMatch(/Forgot password/i);
  });

  it('and a PROTECTED page still redirects — the guard is not switched off', async () => {
    /**
     * The control, and it matters more than usual here. The fix was to move two
     * routes out of <ProtectedRoute>, and the way to do that wrong is to weaken
     * the guard itself — which would pass both tests above while quietly
     * unlocking the whole app.
     */
    await openAt('/home');
    // The proof is the sign-in form being on screen, not the ABSENCE of game
    // names: since 2.116 the sign-in screen itself lists the games above the
    // form (the landing page for the ads), so "no Word Hunt on the page" is
    // no longer something only the guard could produce.
    await waitFor(() => expect(document.body.textContent,
      'a signed-out visitor reached a protected page').toMatch(/Forgot password/i));
    expect(document.body.textContent).not.toMatch(/Daily Bonus|Rejoin|Playing as a guest/i);
  });
});
