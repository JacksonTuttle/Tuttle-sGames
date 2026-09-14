/**
 * signupValidation.test.jsx — the Create Account button is never open on a
 * form that is not valid.
 *
 * ── THE BUG ─────────────────────────────────────────────────────────────────
 *
 * `errors` used to be state, refilled by an effect on every keystroke. An
 * effect runs after the render it reacts to, so the verdict on screen was
 * always one keystroke old — and the submit button is gated on that verdict:
 *
 *   disabled={!allFieldsFilled || !noErrors || emailInUse || checkingEmail}
 *
 * Most of the time a stale verdict is invisible, because the two halves of the
 * gate disagree and `allFieldsFilled` keeps the button shut anyway. The case
 * that gets through is the one where a single keystroke flips BOTH halves at
 * once: the last empty box is filled — so allFieldsFilled becomes true — with
 * a value that is invalid — so the real verdict is "no", but the verdict on
 * hand is still the one from when that box was empty, which was "yes".
 *
 * Both halves say yes in the same render and the button goes live on a form
 * that has just become invalid. Tapping it then fails at Firebase rather than
 * at the field, which is the worst place to find out.
 *
 * ── AND WHY THE FIRST TEST HERE IS NOT ENOUGH ON ITS OWN ────────────────────
 *
 * The pure-function tests below pin what counts as valid, but they cannot see
 * the bug at all — signupErrors was always right, it was just consulted a
 * render late. The bug lives in the gap between it and the button, so the last
 * test drives the actual form and looks at the actual button.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Profiler } from 'react';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  signupErrors, isSignupValid, passwordStrength,
} from '../../utils/auth/signupValidation';

vi.mock('../../firebase', () => ({ app: {}, db: {}, auth: { currentUser: null } }));
const authH = vi.hoisted(() => ({
  created: null, sentTo: [], navigated: [],
  /** Which callables sign-up invoked, and what the next one does. */
  calledFunctions: [], callableError: null,
}));

// Sign-up asks for a CODE now, through utils/auth/verificationCode, which falls
// back to Firebase's link mail by itself. Mocked at the transport rather than
// stubbing verificationCode out, so the decision about which proof to ask for
// is the real one under test.
vi.mock('firebase/functions', () => ({
  getFunctions: () => ({}),
  httpsCallable: (_fns, name) => async () => {
    authH.calledFunctions.push(name);
    if (authH.callableError) throw authH.callableError;
    return { data: {} };
  },
}));
vi.mock('../../utils/errorLog', () => ({ logClientError: () => Promise.resolve(true) }));

vi.mock('firebase/auth', () => ({
  createUserWithEmailAndPassword: vi.fn(async (_a, email) => {
    authH.created = { uid: 'new1', email, emailVerified: false };
    return { user: authH.created };
  }),
  updateProfile: vi.fn(async () => {}),
  fetchSignInMethodsForEmail: vi.fn(async () => []),
  sendEmailVerification: vi.fn(async (u) => { authH.sentTo.push(u?.email); }),
  onAuthStateChanged: () => () => {},
}));
vi.mock('react-router-dom', async (io) => ({
  ...(await io()),
  useNavigate: () => (to) => authH.navigated.push(to),
}));
vi.mock('../../utils/social/authProviders', async (io) => ({
  ...(await io()),
  signInWithProvider: vi.fn(),
  completeRedirectSignIn: async () => ({ user: null, error: null }),
}));

const { default: CreateAccount } = await import('../../pages/auth/CreateAccount');

/** The Terms / Privacy Policy checkbox — the only one on this screen. */
const agreeBox = () => {
  const box = document.querySelector('input[type="checkbox"]');
  if (!box) throw new Error('no agreement checkbox on the sign-up screen');
  return box;
};

const GOOD = {
  firstName: 'Jack', lastName: 'Tuttle', email: 'jack@example.com',
  password: 'turtles!1', confirmPassword: 'turtles!1',
};

describe('what counts as a valid sign-up', () => {
  it('accepts a filled-in, consistent form', () => {
    expect(isSignupValid(signupErrors(GOOD))).toBe(true);
  });

  it('wants an @ and a dot in the email', () => {
    expect(signupErrors({ ...GOOD, email: 'jack' }).email).toBeTruthy();
    expect(signupErrors({ ...GOOD, email: 'jack@example' }).email).toBeTruthy();
    expect(signupErrors({ ...GOOD, email: 'jack@example.com' }).email).toBe('');
  });

  it('wants eight characters and a special one in the password', () => {
    expect(signupErrors({ ...GOOD, password: 'turtle!' }).password)
      .toMatch(/8 characters/);
    expect(signupErrors({ ...GOOD, password: 'turtleturtle' }).password)
      .toMatch(/special character/);
    expect(signupErrors({ ...GOOD, password: 'turtles!1' }).password).toBe('');
  });

  it('wants the two passwords to match', () => {
    expect(signupErrors({ ...GOOD, confirmPassword: 'turtles!2' }).confirmPassword)
      .toBeTruthy();
    // An empty confirm box is not yet a mismatch — it is a box not reached.
    expect(signupErrors({ ...GOOD, confirmPassword: '' }).confirmPassword).toBe('');
  });

  it('rates the password for the strength bar', () => {
    expect(passwordStrength('')).toBe('');
    expect(passwordStrength('short')).toBe('Weak');
    expect(passwordStrength('turtleturtle')).toBe('Medium');
    expect(passwordStrength('turtles!1')).toBe('Strong');
  });

  it('says an untouched form is not ready, as it always has', () => {
    // Preserved behaviour, not endorsed behaviour — see the note in
    // signupValidation.js. Pinned so that changing it has to be a decision.
    const fresh = signupErrors({ email: '', password: '', confirmPassword: '' });
    expect(isSignupValid(fresh)).toBe(false);
  });
});

describe('the Create Account button', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  const type = (placeholder, value) =>
    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });

  it('IS NEVER ENABLED ON AN INVALID FORM, not even for one render', async () => {
    // Every commit is recorded, because the bug is a single frame: Testing
    // Library flushes effects before an assertion runs, so checking the button
    // after the fact finds it correctly disabled either way.
    const enabledWhileInvalid = [];
    const snap = () => {
      const button = screen.queryByText('SUBMIT');
      if (!button || button.disabled) return;
      // The button is live. It is only allowed to be if the form really is
      // valid, so read the boxes back and check for ourselves.
      const read = (p) => screen.getByPlaceholderText(p).value;
      const form = {
        email: read('email@example.com'),
        password: read('Password'),
        confirmPassword: read('Confirm Password'),
      };
      if (!isSignupValid(signupErrors(form))) enabledWhileInvalid.push(form);
    };

    render(
      <Profiler id="signup" onRender={snap}>
        <MemoryRouter><CreateAccount /></MemoryRouter>
      </Profiler>,
    );

    // Fill everything but the confirm box with a good form...
    await act(async () => {
      type('First Name', GOOD.firstName);
      type('Last Name', GOOD.lastName);
      type('email@example.com', GOOD.email);
      type('Password', GOOD.password);
    });

    // ...then, in ONE keystroke, fill the last box with something that does not
    // match. That single change makes allFieldsFilled true and the form invalid
    // at the same moment, which is the only way both halves of the gate say yes
    // together.
    await act(async () => { type('Confirm Password', 'somethingelse!1'); });

    expect(enabledWhileInvalid,
      'the Create Account button was live on a form that was not valid. A tap '
      + 'there gets rejected by Firebase instead of by the field that is wrong.')
      .toEqual([]);
  });

  it('DOES enable once the form is actually valid', async () => {
    // The guard against "fixing" this by leaving the button disabled for ever,
    // which would pass the test above perfectly.
    render(<MemoryRouter><CreateAccount /></MemoryRouter>);
    await act(async () => {
      type('First Name', GOOD.firstName);
      type('Last Name', GOOD.lastName);
      type('email@example.com', GOOD.email);
      type('Password', GOOD.password);
      type('Confirm Password', GOOD.confirmPassword);
      agreeBox().click();
    });
    expect(screen.getByText('SUBMIT').disabled,
      'a complete, valid form could not be submitted').toBe(false);
  });
});

describe('creating the account', () => {
  beforeEach(() => {
    authH.created = null; authH.sentTo = []; authH.navigated = [];
    authH.calledFunctions = []; authH.callableError = null;
  });

  /** Fill the form and submit it. */
  const signUp = async () => {
    render(<MemoryRouter><CreateAccount /></MemoryRouter>);
    await act(async () => { fill(); });
    await act(async () => {
      screen.getByText('SUBMIT').closest('form')
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
  };

  const fill = () => {
    const type = (p, v) =>
      fireEvent.change(screen.getByPlaceholderText(p), { target: { value: v } });
    type('First Name', GOOD.firstName);
    type('Last Name', GOOD.lastName);
    type('email@example.com', GOOD.email);
    type('Password', GOOD.password);
    type('Confirm Password', GOOD.confirmPassword);
    // A COMPLETE FORM NOW INCLUDES AGREEING. Sign-up asks for the Terms and the
    // Privacy Policy to be accepted, and both the button and the submit handler
    // are gated on it — see authScreens.test.jsx, where the gate itself is what
    // is being tested. Here it is just part of filling the form in.
    agreeBox().click();
  };

  it('ASKS FOR A CODE — sign-up used to hard-code the link and ignore the service', async () => {
    // This called sendEmailVerification directly, so sign-up ignored the code
    // service entirely: a new account got a LINK from here and then, if the
    // callable was working, a CODE from the verify screen — two proofs for one
    // address, in whichever order the mail server felt like. Worse, when the
    // callable was NOT working, the link went out twice and a fresh sign-up
    // could hit Firebase's own rate limit: "Too many requests just now."
    await signUp();
    expect(authH.created, 'the account was never created').toBeTruthy();
    expect(authH.calledFunctions, 'sign-up never asked for a code')
      .toEqual(['sendVerificationCode']);
    // The code went out, so no link should have.
    expect(authH.sentTo, 'sent a link as well as a code').toEqual([]);
  });

  it('SENDS NOTHING ELSE when there is no code service — a code or nothing', async () => {
    // ── THIS TEST USED TO ASSERT THE OPPOSITE, AND THE REASON MATTERS ────────
    //
    // It required a LINK to go out when the code service was unreachable, and
    // the argument was good: the confirm-your-email screen holds every new
    // account until the address is proved, so if signing up sends nothing that
    // screen is a room with no door — the person waits for a message that was
    // never posted and cannot make the account again, because the address is
    // already taken.
    //
    // The fallback is gone anyway, asked for directly: it should only ever be a
    // code. So the trade is now accepted rather than avoided, and it is worth
    // writing down plainly — A BROKEN CODE SERVICE BLOCKS NEW SIGN-UPS. That is
    // the same trade the rest of this app makes, refusing a payout it cannot
    // verify rather than approximating one, and it is only tolerable because
    // the room has a door after all:
    //
    //   · the screen SAYS the send failed rather than pretending it worked,
    //   · "Send it again" retries it,
    //   · "Start over" signs out, so the address can be freed and reused,
    //   · and the failure files a fault (`verify-nocode` / `verify-code`), so
    //     it is in the error panel within the hour rather than waiting for
    //     somebody to mention their inbox.
    //
    // The first three are asserted in verifyEmailGate.test.jsx; the fourth in
    // verificationFallback.test.js. What is checked HERE is only that sign-up
    // does not quietly post a second kind of proof.
    authH.callableError = Object.assign(new Error('nope'), { code: 'functions/not-found' });
    await signUp();
    expect(authH.created, 'the account was never created').toBeTruthy();
    expect(authH.sentTo, 'fell back to a link behind the code flow').toEqual([]);
    expect(authH.calledFunctions, 'never even asked for a code')
      .toEqual(['sendVerificationCode']);
  });

  it('and lands on the screen that waits for it', async () => {
    await signUp();
    expect(authH.navigated).toContain('/verify-email');
  });
});

/**
 * ── THE PRISTINE FORM SAYS NOTHING ──────────────────────────────────────────
 *
 * `errors` is worked out on every render, which is right for the button and
 * was ALSO what painted the red text — so a brand-new player opening this
 * screen was greeted by "Enter a valid email address" and "Password must be
 * at least 8 characters" under boxes they had not touched. Found by the site
 * QA pass, in a screenshot of the untouched form. A message now waits for the
 * field to be left, or for a submit attempt; the button's gating is unchanged.
 */
describe('field errors on a form nobody has touched', () => {
  const renderForm = () => render(<MemoryRouter><CreateAccount /></MemoryRouter>);
  const EMAIL_MSG = /valid email/i;
  const PASSWORD_MSG = /at least 8/i;

  it('SHOWS NO RED TEXT ON FIRST PAINT', () => {
    renderForm();
    expect(screen.queryByText(EMAIL_MSG), 'the email error is showing before anything was typed').toBeNull();
    expect(screen.queryByText(PASSWORD_MSG), 'the password error is showing before anything was typed').toBeNull();
  });

  it('shows a field\'s error once that field has been left', async () => {
    renderForm();
    const email = document.querySelector('input[name="email"]');
    await act(async () => { fireEvent.blur(email); });
    expect(screen.queryByText(EMAIL_MSG), 'leaving the empty email box said nothing').not.toBeNull();
    // Leaving email says nothing about the password, which is still untouched.
    expect(screen.queryByText(PASSWORD_MSG)).toBeNull();
  });

  it('still keeps the button shut on the pristine form, shown or not', () => {
    // The gate reads `errors` directly; hiding the text must not open it.
    renderForm();
    const button = screen.queryByText('SUBMIT');
    expect(button, 'no submit button').not.toBeNull();
    expect(button.closest('button').disabled).toBe(true);
  });
});
