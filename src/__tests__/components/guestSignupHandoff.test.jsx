/**
 * guestSignupHandoff.test.jsx — "Create Free Account" always lands on the form.
 *
 * GuestUpsell signs the guest out on the way to /create-account, and the two
 * raced: ProtectedRoute answers a sign-out with <Navigate to="/" replace/>,
 * an urgent update, while the navigate is a transition - so in a headless
 * walk-through the guest landed on the form from some screens and on the
 * sign-in page from others. The fix is a marker in sessionStorage: set
 * before anything else, read by ProtectedRoute (which then redirects a
 * signed-out session to the form instead), cleared by the form on mount.
 * Whichever side wins the race, the guest ends up at /create-account.
 *
 * Three things pinned: the order inside GuestUpsell (marker, navigate, THEN
 * sign-out); ProtectedRoute redirecting a signed-out session to the form
 * while the marker is set, and to sign-in without it; and the form clearing
 * the marker. Sabotage: drop the marker read in ProtectedRoute and the
 * second case fails; sign out before navigating and the first fails.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import fs from 'node:fs';

const h = vi.hoisted(() => ({ order: [], authCb: null, signOutHold: null }));

// The navigate GuestUpsell calls is recorded at the CALL, not at the render:
// a route renders only after React commits, while signOut is called on the
// very next line, so render order says nothing about call order. <Navigate>
// (ProtectedRoute's) reaches the real hook through the module, not through
// this export, so the two later cases still use real routing.
vi.mock('react-router-dom', async (io) => ({
  ...(await io()), useNavigate: () => (to) => { h.order.push(`nav:${to}`); },
}));
vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'g', isAnonymous: true } } }));
vi.mock('firebase/auth', () => ({
  signOut: vi.fn(() => { h.order.push('signOut'); return h.signOutHold || Promise.resolve(); }),
  onAuthStateChanged: (_a, cb) => { h.authCb = cb; return () => {}; },
}));
vi.mock('firebase/firestore', () => ({ doc: () => ({}), updateDoc: async () => {}, serverTimestamp: () => 0 }));
vi.mock('../../utils/social/admin', async (io) => ({ ...(await io()), syncFounderFlag: () => {} }));
vi.mock('../../utils/auth/emailVerification', () => ({ needsEmailVerification: () => false }));
vi.mock('../../hooks/usePresence', () => ({ usePresence: () => {} }));

const { default: GuestUpsell } = await import('../../components/GuestUpsell');
const { default: ProtectedRoute } = await import('../../pages/auth/ProtectedRoute');
const { markGuestSignup, guestSignupPending, clearGuestSignup } = await import('../../utils/social/guest');

const Where = ({ label }) => { const l = useLocation(); h.order.push(`at:${l.pathname}`); return <div>{label}</div>; };

beforeEach(() => { h.order = []; h.authCb = null; h.signOutHold = null; sessionStorage.clear(); });

describe('the hand-off from guest to sign-up', () => {
  it('SETS THE MARKER AND NAVIGATES BEFORE SIGNING OUT, and the button goes busy', async () => {
    let release;
    h.signOutHold = new Promise(r => { release = r; });
    render(
      <MemoryRouter initialEntries={['/home']}>
        <Routes>
          <Route path="/home" element={<GuestUpsell capability="shop" onDismiss={() => {}} />} />
          <Route path="/create-account" element={<Where label="the form" />} />
        </Routes>
      </MemoryRouter>,
    );
    const cta = screen.getByText('Create Free Account');
    await act(async () => { fireEvent.click(cta); });
    expect(guestSignupPending(), 'no marker for ProtectedRoute to read').toBe(true);
    expect(h.order, 'the sign-out must come after the marker and the navigate').toEqual(['nav:/create-account', 'signOut']);
    expect(screen.getByText('One moment…'), 'no busy state while the sign-out runs').toBeTruthy();
    expect(screen.getByText('One moment…').disabled).toBe(true);
    await act(async () => { release(); });
  });

  it('PROTECTEDROUTE SENDS A SIGNED-OUT SESSION TO THE FORM while the marker is set', async () => {
    markGuestSignup();
    render(
      <MemoryRouter initialEntries={['/home']}>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/home" element={<div>home</div>} />
          </Route>
          <Route path="/" element={<Where label="sign in" />} />
          <Route path="/create-account" element={<Where label="the form" />} />
        </Routes>
      </MemoryRouter>,
    );
    await act(async () => { h.authCb?.(null); });
    expect(screen.getByText('the form')).toBeTruthy();
    expect(screen.queryByText('sign in'), 'the guest was bounced to the sign-in page').toBeNull();
  });

  it('and to the sign-in page without it - an ordinary sign-out is untouched', async () => {
    render(
      <MemoryRouter initialEntries={['/home']}>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/home" element={<div>home</div>} />
          </Route>
          <Route path="/" element={<Where label="sign in" />} />
          <Route path="/create-account" element={<Where label="the form" />} />
        </Routes>
      </MemoryRouter>,
    );
    await act(async () => { h.authCb?.(null); });
    expect(screen.getByText('sign in')).toBeTruthy();
  });

  it('the form clears the marker on mount, so it cannot redirect a later sign-out', () => {
    markGuestSignup();
    expect(guestSignupPending()).toBe(true);
    clearGuestSignup();
    expect(guestSignupPending()).toBe(false);
    const src = fs.readFileSync('src/pages/auth/CreateAccount.jsx', 'utf8');
    expect(src).toMatch(/useEffect\(\(\) => \{ clearGuestSignup\(\); \}, \[\]\);/);
  });
});
