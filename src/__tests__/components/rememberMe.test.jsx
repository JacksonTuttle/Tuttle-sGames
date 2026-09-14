/**
 * rememberMe.test.jsx — the "Remember me" box means what it says.
 *
 * Firebase kept every sign-in across visits already; the box makes that a
 * choice. Ticked (the default) keeps it and remembers the address; unticked
 * makes the sign-in end with the browser. The part worth pinning is the
 * PERSISTENCE CALL: it is what changes Firebase's behaviour, it has to be
 * made before the sign-in, and it has to cover the Google button too — so it
 * runs on load and on every toggle, not inside one submit handler. Sabotage:
 * remove the applyPersistence effect in Login.jsx and the toggle case fails.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({ persistence: [], signIns: [] }));

vi.mock('../../firebase', () => ({ app: {}, db: {}, auth: { currentUser: null } }));
vi.mock('firebase/auth', () => ({
  setPersistence: vi.fn(async (_auth, p) => { h.persistence.push(p.type); }),
  browserLocalPersistence: { type: 'LOCAL' },
  browserSessionPersistence: { type: 'SESSION' },
  signInWithEmailAndPassword: vi.fn(async (_a, email) => { h.signIns.push(email); return { user: { uid: 'u1' } }; }),
  onAuthStateChanged: () => () => {},
}));
vi.mock('react-router-dom', async (io) => ({ ...(await io()), useNavigate: () => () => {} }));
vi.mock('../../utils/social/authProviders', async (io) => ({
  ...(await io()), signInWithProvider: vi.fn(),
  completeRedirectSignIn: async () => ({ user: null, error: null }),
}));
vi.mock('../../utils/social/guest', () => ({ signInAsGuest: vi.fn(), isGuestModeDisabled: () => false }));

const { default: Login } = await import('../../pages/auth/Login');
const { loadRemember, saveRemember } = await import('../../utils/auth/rememberMe');

const draw = () => render(<MemoryRouter><Login /></MemoryRouter>);
const box = () => document.querySelector('input[type="checkbox"]');
const emailBox = () => document.querySelector('input[placeholder="email@example.com"]');

beforeEach(() => { localStorage.clear(); h.persistence.length = 0; h.signIns.length = 0; });

describe('the Remember me box', () => {
  it('ARRIVES TICKED, and asks Firebase for the lasting sign-in on load', async () => {
    draw();
    await act(async () => {});
    expect(box(), 'no Remember me box on the sign-in screen').toBeTruthy();
    expect(box().checked).toBe(true);
    expect(h.persistence.at(-1)).toBe('LOCAL');
  });

  it('UNTICKED, SWITCHES THE NEXT SIGN-IN TO THE SESSION — before any sign-in happens', async () => {
    draw();
    await act(async () => { fireEvent.click(box()); });
    expect(box().checked).toBe(false);
    expect(h.persistence.at(-1), 'the toggle did not reach Firebase').toBe('SESSION');
    expect(h.signIns, 'a sign-in happened before the choice was applied').toEqual([]);
    expect(loadRemember().remember, 'the choice was not stored').toBe(false);
  });

  it('remembers the address on a ticked sign-in and fills it in next time', async () => {
    draw();
    fireEvent.change(emailBox(), { target: { value: 'jack@example.com' } });
    fireEvent.change(document.querySelector('input[placeholder="Enter Password"]'), { target: { value: 'turtles!1' } });
    await act(async () => { fireEvent.click(screen.getByText('SIGN IN')); });
    expect(h.signIns).toEqual(['jack@example.com']);
    expect(loadRemember()).toEqual({ remember: true, email: 'jack@example.com' });
    // Next visit: the box is filled.
    document.body.innerHTML = '';
    draw();
    expect(emailBox().value).toBe('jack@example.com');
  });

  it('forgets the address the moment the box is unticked', async () => {
    saveRemember(true, 'jack@example.com');
    draw();
    expect(emailBox().value).toBe('jack@example.com');
    await act(async () => { fireEvent.click(box()); });
    expect(loadRemember().email, '"forget me" left the address behind').toBe('');
  });

  it('never stores the password', async () => {
    draw();
    fireEvent.change(emailBox(), { target: { value: 'jack@example.com' } });
    fireEvent.change(document.querySelector('input[placeholder="Enter Password"]'), { target: { value: 'turtles!1' } });
    await act(async () => { fireEvent.click(screen.getByText('SIGN IN')); });
    for (let i = 0; i < localStorage.length; i++) {
      expect(localStorage.getItem(localStorage.key(i))).not.toContain('turtles!1');
    }
  });
});
