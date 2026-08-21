/**
 * authScreens.test.jsx — the two screens that offer Google and Apple.
 *
 * The model being right is worth nothing if the buttons are not on the page,
 * and this is the one screen where a player has no other way in — everything
 * else in the app is behind it. So what is checked is what a person sees and
 * what happens when they tap.
 *
 * THE PAIR THAT MATTERS is that BOTH screens offer it. A provider account has
 * no separate sign-up: the same tap creates one if there is not one and opens
 * it if there is. Offering it on only one of the two would leave the other
 * asking for a password that a Google player has never had.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({ nav: [], signIn: null }));

vi.mock('react-router-dom', async (io) => ({
  ...(await io()),
  useNavigate: () => (to) => h.nav.push(to),
}));
vi.mock('../../firebase', () => ({
  db: {},
  auth: { currentUser: null },
}));
vi.mock('firebase/auth', () => ({
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  updateProfile: vi.fn(),
  fetchSignInMethodsForEmail: vi.fn(async () => []),
  onAuthStateChanged: () => () => {},
}));
vi.mock('../../utils/guest', () => ({
  signInAsGuest: vi.fn(), isGuestModeDisabled: () => false,
}));
vi.mock('../../utils/authProviders', async (io) => {
  const real = await io();
  return {
    ...real,
    // The real error copy and the real provider list; only the network is a
    // stand-in, so a message that changed would still be checked below.
    signInWithProvider: (...a) => h.signIn(...a),
    completeRedirectSignIn: async () => ({ user: null, error: null }),
  };
});

const { default: Login } = await import('../../pages/auth/Login');
const { default: CreateAccount } = await import('../../pages/auth/CreateAccount');
const { providerErrorMessage } = await import('../../utils/authProviders');

const draw = async (node) => {
  const out = render(<MemoryRouter>{node}</MemoryRouter>);
  await act(async () => {});
  return out;
};
const tap = async (re) => {
  const btn = [...document.querySelectorAll('button')].find(b => re.test(b.textContent));
  expect(btn, `no button matching ${re}`).toBeTruthy();
  await act(async () => { btn.click(); });
  return btn;
};

beforeEach(() => {
  h.nav = [];
  h.signIn = async () => ({ uid: 'u1', isAnonymous: false });
});

describe('both ways in offer both providers', () => {
  for (const [name, Screen] of [['the sign-in screen', Login], ['the sign-up screen', CreateAccount]]) {
    it(`${name} offers Google and Apple`, async () => {
      await draw(<Screen />);
      expect(screen.queryByText(/Continue with Google/), 'no Google button').toBeTruthy();
      expect(screen.queryByText(/Continue with Apple/), 'no Apple button').toBeTruthy();
    });

    it(`${name} signs in and goes to the game`, async () => {
      const asked = [];
      h.signIn = async (id) => { asked.push(id); return { uid: 'u1' }; };
      await draw(<Screen />);
      await tap(/Continue with Google/);
      expect(asked, 'the button did not ask for Google').toEqual(['google']);
      expect(h.nav, 'it signed in and stayed on the login screen').toEqual(['/home']);
    });
  }
});

describe('when it does not work', () => {
  it('SAYS WHICH PROVIDER IS NOT SWITCHED ON, on the screen', async () => {
    // Apple will fail this way until a paid developer account, a Services ID
    // and a key are set up — none of which any code here can do — so this is
    // the message most likely to be read.
    const err = Object.assign(new Error('x'), { code: 'auth/operation-not-allowed' });
    h.signIn = async () => { throw err; };
    await draw(<Login />);
    await tap(/Continue with Apple/);
    expect(document.body.textContent).toContain(providerErrorMessage(err, 'apple'));
    expect(h.nav, 'it went to the game after failing to sign in').toEqual([]);
  });

  it('SAYS NOTHING AT ALL WHEN THEY JUST CLOSED THE WINDOW', async () => {
    // signInWithProvider resolves null for a cancel. An error painted here
    // would be the app telling somebody off for changing their mind.
    h.signIn = async () => null;
    await draw(<Login />);
    await tap(/Continue with Google/);
    expect(h.nav, 'a cancelled sign-in navigated anyway').toEqual([]);
    expect(document.body.textContent, 'it complained about a cancellation')
      .not.toMatch(/Couldn't sign in|isn't switched on/i);
  });

  it('lets them try again after a failure', async () => {
    let first = true;
    h.signIn = async () => {
      if (first) { first = false; throw Object.assign(new Error('x'), { code: 'auth/network-request-failed' }); }
      return { uid: 'u1' };
    };
    await draw(<Login />);
    await tap(/Continue with Google/);
    expect(document.body.textContent).toMatch(/connection/i);
    // The button has to come back, not stay stuck on "Opening…".
    await tap(/Continue with Google/);
    expect(h.nav).toEqual(['/home']);
  });
});
