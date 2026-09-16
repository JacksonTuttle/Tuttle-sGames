/**
 * authScreens.test.jsx — the two ways into the app.
 *
 * The model being right is worth nothing if the buttons are not on the page,
 * and this is the one screen where a player has no other way in — everything
 * else in the app is behind it. So what is checked is what a person sees and
 * what happens when they tap.
 *
 * TWO THINGS MATTER, and they pull in opposite directions.
 *
 * BOTH SCREENS OFFER THE SAME SET. A provider account has no separate sign-up:
 * the same tap creates one if there is not one and opens it if there is.
 * Offering it on only one of the two would leave the other asking for a
 * password that a Google player has never had.
 *
 * AND NEITHER OFFERS APPLE. It is built and tested, and it cannot work until a
 * paid Apple Developer account, a Services ID and a signing key exist — so its
 * button would be a guaranteed failure on the first screen anybody sees. Both
 * halves are asserted, because "offer everything" and "offer only what works"
 * are each one edit away from the other.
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
  setPersistence: vi.fn(async () => {}),
  browserLocalPersistence: { type: 'LOCAL' },
  browserSessionPersistence: { type: 'SESSION' },
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  updateProfile: vi.fn(),
  fetchSignInMethodsForEmail: vi.fn(async () => []),
  onAuthStateChanged: () => () => {},
}));
vi.mock('../../utils/social/guest', () => ({
  signInAsGuest: vi.fn(), isGuestModeDisabled: () => false,
  // The sign-up form clears the guest hand-off marker on mount.
  clearGuestSignup: () => {},
}));
vi.mock('../../utils/social/authProviders', async (io) => {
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
const { providerErrorMessage } = await import('../../utils/social/authProviders');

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

/** Tick the "I agree to the Terms" box on the sign-up screen. */
const agree = async () => {
  const box = document.querySelector('input[type="checkbox"]');
  expect(box, 'no agreement checkbox on the sign-up screen').toBeTruthy();
  await act(async () => { box.click(); });
  return box;
};

beforeEach(() => {
  h.nav = [];
  h.signIn = async () => ({ uid: 'u1', isAnonymous: false });
});

describe('both ways in offer the same providers', () => {
  for (const [name, Screen] of [['the sign-in screen', Login], ['the sign-up screen', CreateAccount]]) {
    it(`${name} offers Google`, async () => {
      await draw(<Screen />);
      expect(screen.queryByText(/Continue with Google/), 'no Google button').toBeTruthy();
    });

    it(`${name} does NOT offer Apple, which cannot work yet`, async () => {
      // It needs a paid Apple Developer account, a Services ID and a signing
      // key first. Showing the button anyway puts a guaranteed failure on the
      // first screen anybody sees.
      await draw(<Screen />);
      expect(screen.queryByText(/Continue with Apple/), 'a button that can only fail')
        .toBeFalsy();
    });

    it(`${name} signs in and goes to the game`, async () => {
      const asked = [];
      h.signIn = async (id) => { asked.push(id); return { uid: 'u1' }; };
      await draw(<Screen />);
      // On the SIGN-UP screen this tap creates an account, so the terms box
      // gates it — see the agreement block below. On the sign-in screen there
      // is no box and nothing to tick.
      if (Screen === CreateAccount) await agree();
      await tap(/Continue with Google/);
      expect(asked, 'the button did not ask for Google').toEqual(['google']);
      expect(h.nav, 'it signed in and stayed on the login screen').toEqual(['/home']);
    });
  }
});

describe('when it does not work', () => {
  it('SAYS WHICH PROVIDER IS NOT SWITCHED ON, on the screen', async () => {
    // The message that names the console step rather than blaming the game.
    // Checked on Google because Apple has no button — and Google reaches this
    // state too, for as long as its provider is off in Firebase.
    const err = Object.assign(new Error('x'), { code: 'auth/operation-not-allowed' });
    h.signIn = async () => { throw err; };
    await draw(<Login />);
    await tap(/Continue with Google/);
    expect(document.body.textContent).toContain(providerErrorMessage(err, 'google'));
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

describe('signing up means agreeing to the terms', () => {
  /**
   * ── NOBODY WAS EVER ASKED ──────────────────────────────────────────────────
   *
   * Both documents have existed and been linked from Settings since account
   * deletion shipped. What was missing was the asking: an account could be made
   * without either one ever being put in front of anybody, which makes them
   * documents the site has rather than terms anybody agreed to.
   *
   * THE GOOGLE BUTTON IS THE HALF THAT GETS FORGOTTEN. On this screen that tap
   * CREATES an account — that is what "Continue with" means — so a checkbox
   * that only gated Submit would leave the agreement one tap away from
   * optional, and that tap is the fastest way in.
   */
  const submitBtn = () => [...document.querySelectorAll('button')]
    .find(b => /^SUBMIT$/i.test(b.textContent.trim()));
  const googleBtn = () => [...document.querySelectorAll('button')]
    .find(b => /Continue with Google/.test(b.textContent));

  /** Everything a valid sign-up needs typed in, so the only thing left is the box. */
  const fillForm = async () => {
    const set = async (name, value) => {
      const el = document.querySelector(`input[name="${name}"]`);
      expect(el, `no ${name} field`).toBeTruthy();
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype, 'value').set;
      await act(async () => {
        setter.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    await set('firstName', 'Grant');
    await set('lastName', 'Tuttle');
    await set('email', 'grant@example.com');
    await set('password', 'Str0ngPass!23');
    await set('confirmPassword', 'Str0ngPass!23');
  };

  it('ASKS, and the box does not arrive already ticked', async () => {
    // A pre-ticked box is a notice, not an agreement — the one detail that
    // makes the difference legally as well as honestly.
    await draw(<CreateAccount />);
    const box = document.querySelector('input[type="checkbox"]');
    expect(box, 'sign-up never mentions the terms').toBeTruthy();
    expect(box.checked, 'the agreement box arrives already ticked').toBe(false);
    expect(document.body.textContent).toMatch(/Terms of Use/i);
    expect(document.body.textContent).toMatch(/Privacy Policy/i);
  });

  it('LINKS TO BOTH DOCUMENTS, without throwing the form away', async () => {
    // A same-tab link would discard a filled-in form — name, email, both
    // passwords — to go and read a document.
    await draw(<CreateAccount />);
    // Found by "a link inside a label" rather than by class: CSS modules hash
    // the class name at build time, so a selector written against `.agreeRow`
    // matches nothing here and the test would pass by finding no links at all.
    const links = [...document.querySelectorAll('label a')];
    expect(links.length, 'no links inside the agreement row').toBeGreaterThan(1);
    const hrefs = links.map(a => a.getAttribute('href'));
    expect(hrefs, 'the terms are not linked').toContain('/terms');
    expect(hrefs, 'the privacy policy is not linked').toContain('/privacy');
    for (const a of links) {
      expect(a.getAttribute('target'), `${a.getAttribute('href')} opens in the same tab`)
        .toBe('_blank');
    }
  });

  it('WILL NOT CREATE AN ACCOUNT UNTIL IT IS TICKED', async () => {
    const { createUserWithEmailAndPassword } = await import('firebase/auth');
    createUserWithEmailAndPassword.mockClear();
    await draw(<CreateAccount />);
    await fillForm();

    expect(submitBtn().disabled, 'a full form could be submitted unticked').toBe(true);
    // And the handler refuses even if the button is reached another way — a
    // disabled attribute is advice, not a gate.
    await act(async () => {
      document.querySelector('form').dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(createUserWithEmailAndPassword, 'an account was created without agreeing')
      .not.toHaveBeenCalled();
  });

  it('AND THE GOOGLE BUTTON IS GATED TOO — the tap that skips the form', async () => {
    const asked = [];
    h.signIn = async (id) => { asked.push(id); return { uid: 'u1' }; };
    await draw(<CreateAccount />);

    expect(googleBtn().disabled, 'Google sign-up ignored the terms box').toBe(true);
    await act(async () => { googleBtn().click(); });
    expect(asked, 'a Google account was created without agreeing').toEqual([]);
    expect(h.nav, 'it went into the game without agreeing').toEqual([]);
  });

  it('and LETS THEM THROUGH once it is ticked — both routes', async () => {
    // The control. A gate that never opens would pass every test above and be
    // worse than no gate at all.
    const asked = [];
    h.signIn = async (id) => { asked.push(id); return { uid: 'u1' }; };
    await draw(<CreateAccount />);
    await fillForm();
    await agree();

    expect(submitBtn().disabled, 'a ticked, valid form still could not be submitted')
      .toBe(false);
    expect(googleBtn().disabled, 'Google stayed dead after agreeing').toBe(false);
    await act(async () => { googleBtn().click(); });
    expect(asked, 'agreeing did not unlock Google').toEqual(['google']);
  });

  it('does NOT ask on the sign-in screen', async () => {
    // Signing in opens an account that agreed when it was made. Asking again
    // every time would be a checkbox between a player and the game they are
    // already using.
    await draw(<Login />);
    // Not "no checkbox at all": the sign-in screen has a "Remember me" box
    // now, which is a different question. The one that must be absent is the
    // one whose label points at the Terms.
    const termsBoxes = [...document.querySelectorAll('input[type="checkbox"]')]
      .filter(b => /terms|agree/i.test(b.closest('label')?.textContent || ''));
    expect(termsBoxes, 'the sign-in screen asks people to re-agree every time').toEqual([]);
  });
});
