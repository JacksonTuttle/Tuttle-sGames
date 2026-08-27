/**
 * emailVerification.js — who has to prove they own their email address.
 *
 * ── WHY NOT SIMPLY "EVERYONE UNVERIFIED" ────────────────────────────────────
 *
 * Because that locks out every account that already exists. Nobody who signed
 * up before this shipped has ever been asked to verify, so `emailVerified` is
 * false for all of them — the family included. A gate that reads only that flag
 * would, the moment it deployed, bounce every existing player to a screen
 * demanding they check their email, and would look exactly like the app being
 * broken.
 *
 * So the rule is: accounts created FROM the day this shipped must verify;
 * accounts older than that are left alone. `metadata.creationTime` comes from
 * Firebase's own record of the account, not from the device clock, so it cannot
 * be moved by changing a phone's date.
 *
 * TO REQUIRE IT OF EVERYBODY, set REQUIRED_FOR_ACCOUNTS_CREATED_FROM to 0.
 * That is the whole change. It is written as one constant precisely so that
 * decision is a decision and not a refactor.
 *
 * ── AND WHY GUESTS AND GOOGLE ARE NOT ASKED ─────────────────────────────────
 *
 * A guest is an anonymous Firebase user with no email address at all; there is
 * nothing to verify and gating them would end guest play outright. A Google
 * sign-in arrives with emailVerified already true, because Google has done it —
 * asking again would be asking somebody to verify an address they cannot
 * receive our mail at without first knowing which inbox we meant.
 *
 * ── WHAT THIS IS AND IS NOT ─────────────────────────────────────────────────
 *
 * It is a CLIENT gate, and worth being plain about that. The security rules are
 * not changed, so a determined person could keep a session alive with developer
 * tools and play unverified. That is deliberate: the rules already scope every
 * document to its owner's uid, so verification is not what stops anybody
 * reaching anybody else's data. What it buys is a real address behind each
 * account — which is what makes a password reset possible — and fewer junk
 * signups. Enforcing it in the rules would mean requiring
 * `request.auth.token.email_verified` on writes, which is one more clause on
 * users/{uid}, a path that has twice hit Firestore's expression budget, and
 * would still need this same cutoff to avoid locking out the existing players.
 */

/**
 * Accounts created at or after this instant must verify their email.
 *
 * 27 August 2026, the day the verification screen shipped. Set to 0 to require
 * it of every account regardless of age.
 */
export const REQUIRED_FOR_ACCOUNTS_CREATED_FROM = Date.parse('2026-08-27T00:00:00Z');

/** True when this user signed up with an email and a password. */
export function signedUpWithPassword(user) {
  return (user?.providerData || []).some(p => p?.providerId === 'password');
}

/**
 * Should this user be held at the verify screen?
 *
 * @param {import('firebase/auth').User|null} user
 * @param {number} [requiredFrom] - overridable so the tests can pin a date
 *   rather than depending on when they happen to run.
 */
export function needsEmailVerification(
  user,
  requiredFrom = REQUIRED_FOR_ACCOUNTS_CREATED_FROM,
) {
  if (!user) return false;
  if (user.isAnonymous) return false;        // a guest has no address to verify
  if (user.emailVerified) return false;      // done — or arrived that way, via Google
  if (!signedUpWithPassword(user)) return false;

  // An account with no creation time on it is treated as OLD rather than new.
  // Firebase always provides one, so this only happens to a hand-made object —
  // and the safe reading of "I do not know when this account was made" is to
  // let the person in, not to lock somebody out on a missing field.
  const created = Date.parse(user.metadata?.creationTime || '');
  if (Number.isNaN(created)) return false;

  return created >= requiredFrom;
}
