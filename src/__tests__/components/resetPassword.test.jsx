/**
 * resetPassword.test.jsx — whose password a reset link resets.
 *
 * ── THE WORRY, AND WHAT WAS ACTUALLY THERE ──────────────────────────────────
 *
 * Reported as a way in: "make sure someone isn't able to type in someone else's
 * email and change their password." Worth being exact about, because the answer
 * changes what the fix is for.
 *
 * It was never possible. confirmPasswordReset takes the oobCode and a new
 * password — the ACCOUNT comes out of the code, which Firebase issued and
 * mailed to that address, and never out of anything typed on the page. A
 * stranger typing a victim's address into this form could not have reached the
 * victim's account, because they could not have the victim's code.
 *
 * What the typed field really did was make people prove their own address to a
 * form that already knew it, and answer a mistype with "Email does not match
 * this reset request" — an accusation, on the one screen where somebody is
 * already locked out. So the field is now an ANSWER: filled in, read-only.
 *
 * These tests pin the part that matters and would matter however the screen is
 * rewritten: the account reset is the one in the code.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({ confirmed: [], signedIn: [], codeEmail: 'owner@example.com' }));

vi.mock('react-router-dom', async (io) => ({
  ...(await io()),
  useNavigate: () => () => {},
}));
vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('firebase/auth', () => ({
  verifyPasswordResetCode: async (_a, code) => {
    if (!code) throw new Error('bad code');
    return h.codeEmail;
  },
  confirmPasswordReset: async (_a, code, password) => { h.confirmed.push({ code, password }); },
  signInWithEmailAndPassword: async (_a, email) => { h.signedIn.push(email); },
}));

const { default: ResetPassword } = await import('../../pages/auth/Resetpassword');

/** Open the screen with a reset code in the URL, as the mailed link does. */
const openWithCode = async (code = 'CODE-123') => {
  window.location.hash = `#/reset-password?oobCode=${code}`;
  const out = render(<MemoryRouter><ResetPassword /></MemoryRouter>);
  // The screen waits 150ms before reading the hash, so the bundle has loaded.
  await act(async () => { await new Promise(r => setTimeout(r, 200)); });
  return out;
};

const typeInto = async (el, value) => {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const emailField = () => document.querySelector('input[type="email"]');
const passwordFields = () => [...document.querySelectorAll('input[type="password"]')];

beforeEach(() => {
  h.confirmed = [];
  h.signedIn = [];
  h.codeEmail = 'owner@example.com';
});

describe('a reset link resets the account it was sent to', () => {
  it('SHOWS WHOSE ACCOUNT IT IS, filled in from the code', async () => {
    await openWithCode();
    expect(emailField(), 'no email shown at all').toBeTruthy();
    expect(emailField().value, 'the screen does not say whose password this is')
      .toBe('owner@example.com');
  });

  it('AND WILL NOT LET IT BE CHANGED', async () => {
    // The request, and the honest reason for it: there is nothing a different
    // value could do, so offering the edit only invites the question.
    await openWithCode();
    expect(emailField().readOnly, 'the email can still be typed over').toBe(true);
  });

  it('RESETS THE CODE OWNER, whatever the page says', async () => {
    /**
     * THE PROPERTY THAT ACTUALLY PROTECTS ANYBODY, and the one that survives a
     * redesign of this screen. Even with the field forced to a different
     * address — which is exactly what a determined person with the inspector
     * would do — the reset that goes out carries the CODE, and the code is what
     * names the account.
     */
    await openWithCode('OWNER-CODE');
    const [pw, confirm] = passwordFields();
    await typeInto(pw, 'N3wPassword!');
    await typeInto(confirm, 'N3wPassword!');

    // FORCED STRAIGHT ONTO THE NODE, with no input event — which is what
    // somebody with the inspector open actually does, and unlike typeInto it
    // leaves the value in place instead of letting React restore it. A version
    // that dispatched an event proved nothing here: React put the address back
    // before submit, so the sabotage of this very line survived the test.
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')
      .set.call(emailField(), 'victim@example.com');
    expect(emailField().value, 'the tamper did not take').toBe('victim@example.com');

    await act(async () => {
      document.querySelector('form').dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(h.confirmed, 'the reset never went through').toHaveLength(1);
    expect(h.confirmed[0].code, 'it reset something other than the code owner')
      .toBe('OWNER-CODE');
    // And the sign-in afterwards uses the code's address, not the typed one.
    expect(h.signedIn, 'it signed in as the address typed on the page')
      .toEqual(['owner@example.com']);
  });

  it('STILL REFUSES TWO PASSWORDS THAT DO NOT MATCH', async () => {
    // The check that was worth keeping. Dropping the email check must not have
    // taken this one with it — a typo'd new password locks somebody out of the
    // account they were in the middle of recovering.
    await openWithCode();
    const [pw, confirm] = passwordFields();
    await typeInto(pw, 'N3wPassword!');
    await typeInto(confirm, 'N3wPassw0rd!');
    await act(async () => {
      document.querySelector('form').dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(h.confirmed, 'it reset the password to one of two different strings')
      .toHaveLength(0);
    expect(document.body.textContent).toMatch(/do not match/i);
  });

  it('says so when the link is expired, and offers a new one', async () => {
    await openWithCode('');
    expect(document.body.textContent).toMatch(/invalid|expired/i);
    expect(document.querySelector('form'), 'it offered the form for a dead link')
      .toBeFalsy();
  });
});
