/**
 * emailVerification.test.js — who gets held at the confirm-your-email screen.
 *
 * ── THE DANGEROUS HALF IS NOT "DOES IT GATE" ────────────────────────────────
 *
 * It is who ELSE it gates. This check sits in ProtectedRoute, which wraps every
 * private page in the app, so a rule that is one clause too broad does not
 * degrade anything — it locks people out of the whole game with no way back
 * except an email they may not be able to receive.
 *
 * There are three groups it must never touch, and each has a different reason:
 *
 *   · GUESTS have no email address at all. Gating them ends guest play.
 *   · GOOGLE sign-ins arrive already verified, by Google.
 *   · EVERY ACCOUNT THAT ALREADY EXISTED has emailVerified false, because
 *     nobody was ever asked. A naive check locks out the entire current player
 *     base on the day it deploys — the family included.
 *
 * So most of what is below is about refusing to gate rather than about gating,
 * and the dates are pinned rather than read from the clock: a test whose
 * verdict changes with the calendar is not a test.
 */
import { describe, it, expect } from 'vitest';
import {
  needsEmailVerification,
  signedUpWithPassword,
  REQUIRED_FOR_ACCOUNTS_CREATED_FROM,
} from '../../utils/auth/emailVerification';

const CUTOFF = Date.parse('2026-08-27T00:00:00Z');
const BEFORE = 'Mon, 01 Jan 2024 00:00:00 GMT';
const AFTER = 'Fri, 28 Aug 2026 12:00:00 GMT';

/** A Firebase user, shaped the way Firebase shapes one. */
const user = (over = {}) => ({
  uid: 'u1',
  email: 'someone@example.com',
  emailVerified: false,
  isAnonymous: false,
  providerData: [{ providerId: 'password' }],
  metadata: { creationTime: AFTER },
  ...over,
});

describe('who must confirm their email', () => {
  it('A BRAND-NEW EMAIL-AND-PASSWORD ACCOUNT MUST', () => {
    expect(needsEmailVerification(user(), CUTOFF)).toBe(true);
  });

  it('and stops being asked once they have', () => {
    expect(needsEmailVerification(user({ emailVerified: true }), CUTOFF)).toBe(false);
  });
});

describe('who must NOT be — every one of these is a lockout if it breaks', () => {
  it('NOT A GUEST — an anonymous account has no address to confirm', () => {
    // Gating guests would not inconvenience them, it would end guest play:
    // there is no inbox to send a link to and no way for them to ever pass.
    expect(needsEmailVerification(user({ isAnonymous: true, email: null }), CUTOFF))
      .toBe(false);
  });

  it('NOT A GOOGLE SIGN-IN — Google has already done it', () => {
    expect(needsEmailVerification(user({
      emailVerified: true,
      providerData: [{ providerId: 'google.com' }],
    }), CUTOFF)).toBe(false);
  });

  it('NOT A GOOGLE SIGN-IN EVEN IF THE FLAG IS SOMEHOW FALSE', () => {
    // There is no verification email we could usefully send a provider account,
    // and no screen it could ever leave. A dead end is worse than a gap.
    expect(needsEmailVerification(user({
      emailVerified: false,
      providerData: [{ providerId: 'google.com' }],
    }), CUTOFF)).toBe(false);
  });

  it('NOT AN ACCOUNT THAT ALREADY EXISTED — the whole current player base', () => {
    // This is the one that matters most. Everyone who signed up before this
    // shipped has emailVerified false, and the check reading only that flag
    // would bounce every single one of them on the day it went live.
    expect(needsEmailVerification(user({ metadata: { creationTime: BEFORE } }), CUTOFF))
      .toBe(false);
  });

  it('not a signed-out visitor', () => {
    expect(needsEmailVerification(null, CUTOFF)).toBe(false);
  });

  it('NOT AN ACCOUNT WITH NO CREATION TIME — unknown reads as old, not as new', () => {
    // Firebase always supplies one, so this is a hand-made object. The safe
    // reading of "I do not know when this was made" is to let somebody in, not
    // to lock them out on a missing field.
    expect(needsEmailVerification(user({ metadata: {} }), CUTOFF)).toBe(false);
    expect(needsEmailVerification(user({ metadata: { creationTime: 'nonsense' } }), CUTOFF))
      .toBe(false);
  });
});

describe('the cutoff itself', () => {
  it('is exactly at the boundary, not a day either side', () => {
    const at = new Date(CUTOFF).toUTCString();
    const justBefore = new Date(CUTOFF - 1000).toUTCString();
    expect(needsEmailVerification(user({ metadata: { creationTime: at } }), CUTOFF)).toBe(true);
    expect(needsEmailVerification(user({ metadata: { creationTime: justBefore } }), CUTOFF))
      .toBe(false);
  });

  it('CAN BE SET TO ZERO TO REQUIRE IT OF EVERYBODY', () => {
    // The documented way to change the policy. If this stops working, the
    // comment in emailVerification.js is telling somebody a lie.
    expect(needsEmailVerification(user({ metadata: { creationTime: BEFORE } }), 0))
      .toBe(true);
  });

  it('ships as a real date rather than zero', () => {
    expect(Number.isNaN(REQUIRED_FOR_ACCOUNTS_CREATED_FROM)).toBe(false);
    expect(REQUIRED_FOR_ACCOUNTS_CREATED_FROM).toBeGreaterThan(0);
  });
});

describe('signedUpWithPassword', () => {
  it('reads the provider list', () => {
    expect(signedUpWithPassword(user())).toBe(true);
    expect(signedUpWithPassword(user({ providerData: [{ providerId: 'google.com' }] })))
      .toBe(false);
  });

  it('survives a user with no provider list at all', () => {
    expect(signedUpWithPassword({})).toBe(false);
    expect(signedUpWithPassword(null)).toBe(false);
  });
});
