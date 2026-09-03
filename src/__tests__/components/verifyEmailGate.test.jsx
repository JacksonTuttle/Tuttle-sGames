/**
 * verifyEmailGate.test.jsx — the gate as it actually behaves in the router.
 *
 * emailVerification.test.js checks the decision. This checks the wiring, which
 * is where the two ways of getting this wrong live:
 *
 *   · A GATE THAT LETS NOBODY IN. It sits in ProtectedRoute, which wraps every
 *     private page, so one clause too broad locks the whole app.
 *   · A GATE THAT REDIRECTS TO ITSELF. The verify screen needs a signed-in
 *     user, so it is inside the same guard that redirects to it — without the
 *     exclusion that is an infinite loop, and an infinite loop in a route guard
 *     is a white screen with no error in it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const h = vi.hoisted(() => ({ user: null }));

vi.mock('../../firebase', () => ({ db: {}, auth: { get currentUser() { return h.user; } } }));
vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_a, cb) => { cb(h.user); return () => {}; },
  signOut: vi.fn(async () => {}),
  sendEmailVerification: vi.fn(async () => {}),
}));
vi.mock('../../utils/social/admin', () => ({ syncFounderFlag: () => {} }));
// ProtectedRoute also carries the presence heartbeat now — it is the one place
// mounted across every protected route, which is the whole reason it moved
// there (see presenceEverywhere.test.jsx). Stubbed rather than left to the real
// SDK, which throws on a `db` that is only `{}`. Nothing here asserts on it;
// this file is about the gate.
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  updateDoc: async () => {},
  serverTimestamp: () => '<server>',
}));

const { default: ProtectedRoute } = await import('../../pages/auth/ProtectedRoute');

const NEW_ACCOUNT = 'Fri, 28 Aug 2026 12:00:00 GMT';
const OLD_ACCOUNT = 'Mon, 01 Jan 2024 00:00:00 GMT';

const account = (over = {}) => ({
  uid: 'u1',
  email: 'someone@example.com',
  emailVerified: false,
  isAnonymous: false,
  providerData: [{ providerId: 'password' }],
  metadata: { creationTime: NEW_ACCOUNT },
  reload: async () => {},
  ...over,
});

/** Renders the guard over two stand-in screens and reports which one won. */
async function landOn(startPath) {
  await act(async () => {
    render(
      <MemoryRouter initialEntries={[startPath]}>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/home" element={<div>THE GAME</div>} />
            <Route path="/verify-email" element={<div>CONFIRM YOUR EMAIL</div>} />
          </Route>
          <Route path="/" element={<div>SIGN IN</div>} />
        </Routes>
      </MemoryRouter>,
    );
  });
  const body = document.body.textContent || '';
  if (body.includes('THE GAME')) return 'game';
  if (body.includes('CONFIRM YOUR EMAIL')) return 'verify';
  if (body.includes('SIGN IN')) return 'login';
  return `nothing (${body.slice(0, 40)})`;
}

beforeEach(() => { h.user = null; document.body.innerHTML = ''; });

describe('the confirm-your-email gate', () => {
  it('HOLDS A NEW UNVERIFIED ACCOUNT', async () => {
    h.user = account();
    expect(await landOn('/home')).toBe('verify');
  });

  it('LETS IT STRAIGHT THROUGH ONCE CONFIRMED', async () => {
    h.user = account({ emailVerified: true });
    expect(await landOn('/home')).toBe('game');
  });

  it('DOES NOT REDIRECT THE VERIFY SCREEN TO ITSELF', async () => {
    // Without the pathname exclusion in ProtectedRoute this is an infinite
    // redirect, which renders as a white screen and throws nothing at all.
    h.user = account();
    expect(await landOn('/verify-email')).toBe('verify');
  });

  it('LETS A GUEST PLAY — they have no address to confirm', async () => {
    h.user = account({ isAnonymous: true, email: null, providerData: [] });
    expect(await landOn('/home')).toBe('game');
  });

  it('LETS A GOOGLE ACCOUNT THROUGH', async () => {
    h.user = account({ emailVerified: true, providerData: [{ providerId: 'google.com' }] });
    expect(await landOn('/home')).toBe('game');
  });

  it('LETS EVERY ACCOUNT THAT ALREADY EXISTED THROUGH', async () => {
    // The lockout case. Every current player has emailVerified false.
    h.user = account({ metadata: { creationTime: OLD_ACCOUNT } });
    expect(await landOn('/home')).toBe('game');
  });

  it('still sends a signed-out visitor to the login screen', async () => {
    h.user = null;
    expect(await landOn('/home')).toBe('login');
  });
});

describe('the verify screen itself', () => {
  it('SHOWS THE ADDRESS IT SENT TO, so a typo is visible', async () => {
    h.user = account({ email: 'jack@exmaple.com' });
    const { default: VerifyEmail } = await import('../../pages/auth/VerifyEmail');
    await act(async () => {
      render(<MemoryRouter><VerifyEmail /></MemoryRouter>);
    });
    expect(screen.getByText(/jack@exmaple\.com/)).toBeTruthy();
  });

  it('ASKS FOR A CODE, AND ONLY A CODE', async () => {
    // ── THE BUTTON THAT SHOULD NOT HAVE BEEN THERE ──────────────────────────
    //
    // This screen used to choose its own shape from what the first send
    // returned: a six-digit box if the code service answered, or link wording
    // and an "I've confirmed it" button if it had fallen back to Firebase's own
    // email. Which flow somebody got depended on a thing they could not see,
    // and when the code service broke — a Gmail app password Google refused —
    // every new account silently got the link flow instead.
    //
    // It was reported by a person looking at their inbox, which is the same way
    // every other bug in this project has been found, and the reason nothing
    // caught it is that nothing in the suite had ever asserted what this screen
    // renders. It does now.
    h.user = account();
    const { default: VerifyEmail } = await import('../../pages/auth/VerifyEmail');
    await act(async () => {
      render(<MemoryRouter><VerifyEmail /></MemoryRouter>);
    });

    // The box, addressed by the label a phone reads out.
    expect(screen.getByLabelText(/six-digit code/i), 'no code box').toBeTruthy();
    // And NOT the link flow, in either half — the button or the wording.
    expect(screen.queryByText(/confirmed it/i), 'the link flow came back').toBeNull();
    expect(document.body.textContent, 'still tells people to follow a link')
      .not.toMatch(/follow (this|the) link|open it, and this page/i);
  });

  it('OFFERS A WAY OFF — an unreachable inbox is otherwise a dead end', async () => {
    // Somebody who typed their address wrong cannot confirm and cannot make the
    // account again ("this email is already registered"). Without a way out,
    // that account is unusable for ever.
    h.user = account();
    const { default: VerifyEmail } = await import('../../pages/auth/VerifyEmail');
    await act(async () => {
      render(<MemoryRouter><VerifyEmail /></MemoryRouter>);
    });
    expect(screen.getByText(/start over/i)).toBeTruthy();
  });
});
