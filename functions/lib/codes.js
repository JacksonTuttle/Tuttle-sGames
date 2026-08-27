/**
 * codes.js — the arithmetic of a six-digit email code, with no Firebase in it.
 *
 * ── WHY THIS IS A SEPARATE FILE ─────────────────────────────────────────────
 *
 * Everything that decides whether somebody gets in lives here, and none of it
 * needs a network, a database or a mail server. Kept apart from index.js so it
 * can be tested as arithmetic — the rules that matter are all about counting
 * and clocks, and those are exactly the things that are miserable to test
 * through a deployed function and trivial to test directly.
 *
 * ── WHAT MAKES A SIX-DIGIT CODE SAFE AT ALL ─────────────────────────────────
 *
 * On its own, nothing: there are only a million of them, and a script can try a
 * million of anything. A code is only as good as the three limits around it,
 * and each is here for a specific attack:
 *
 *   · ATTEMPTS. Five guesses per code. Without this, a million requests walks
 *     straight in — the code length is irrelevant to a machine.
 *   · EXPIRY. Fifteen minutes. A code read off an old email months later is
 *     not evidence that anybody still controls that mailbox.
 *   · SENDS. A cooldown and an hourly cap, because "resend" is otherwise a
 *     button that mails a stranger on demand, as many times as you like.
 *
 * ── AND THE CODE IS STORED HASHED ───────────────────────────────────────────
 *
 * With a random salt. A six-digit space is small enough to brute-force offline,
 * so the hash is not the protection — the document is server-only and the
 * client can never read it. The hash is there so that a code is not sitting in
 * plaintext in a database backup, in an export, or on the screen of anybody who
 * opens the Firestore console for an unrelated reason.
 */
import { createHash, randomInt, randomBytes, timingSafeEqual } from 'node:crypto';
// Imported rather than taken as a global. Buffer IS global in Node, but this
// file is also read by the app's test suite, whose lint config describes a
// browser — where it is not. An explicit import is true in both.
import { Buffer } from 'node:buffer';

/** How long a code is worth typing. */
export const CODE_TTL_MS = 15 * 60 * 1000;

/** Guesses allowed against one code before it is dead. */
export const MAX_ATTEMPTS = 5;

/** The wait between one mail and the next. */
export const RESEND_COOLDOWN_MS = 60 * 1000;

/** How many codes one account may be sent in an hour. */
export const MAX_SENDS_PER_HOUR = 5;
const HOUR_MS = 60 * 60 * 1000;

/**
 * A six-digit code, drawn from a cryptographic source.
 *
 * randomInt, not Math.random(): Math.random is seeded predictably enough that
 * a sequence of codes can be reconstructed from a few observed ones, and a
 * verification code that can be predicted is not a verification of anything.
 *
 * Padded rather than drawn from 100000..999999, so that 000123 is as likely as
 * any other code — excluding the leading-zero codes would throw away a tenth of
 * the space for the sake of the display.
 */
export function generateCode(rand = randomInt) {
  return String(rand(0, 1000000)).padStart(6, '0');
}

/** A per-code random salt. */
export const newSalt = () => randomBytes(16).toString('hex');

/** How a code is stored: never as itself. */
export function hashCode(code, salt) {
  return createHash('sha256').update(`${salt}:${code}`).digest('hex');
}

/** A fresh record for a code that has just been sent. */
export function newRecord({ code, salt, email, now }) {
  return {
    hash: hashCode(code, salt),
    salt,
    email,
    createdAt: now,
    expiresAt: now + CODE_TTL_MS,
    attempts: 0,
    sends: 1,
    lastSentAt: now,
    // The window the hourly cap is counted over. Rolled forward rather than
    // reset per code, or a resend would refresh its own allowance and the cap
    // would never bite.
    windowStartedAt: now,
  };
}

/** The same record after another mail goes out. */
export function recordAfterResend(prev, { code, salt, email, now }) {
  const fresh = newRecord({ code, salt, email, now });
  const windowOpen = now - (prev?.windowStartedAt ?? now) < HOUR_MS;
  return {
    ...fresh,
    sends: windowOpen ? (prev?.sends ?? 0) + 1 : 1,
    windowStartedAt: windowOpen ? prev.windowStartedAt : now,
  };
}

/**
 * May another code be sent right now?
 *
 * @returns {{ ok: boolean, reason?: 'cooldown'|'too-many', waitMs?: number }}
 */
export function canSend(prev, now) {
  if (!prev) return { ok: true };

  const since = now - (prev.lastSentAt ?? 0);
  if (since < RESEND_COOLDOWN_MS) {
    return { ok: false, reason: 'cooldown', waitMs: RESEND_COOLDOWN_MS - since };
  }

  const windowOpen = now - (prev.windowStartedAt ?? 0) < HOUR_MS;
  if (windowOpen && (prev.sends ?? 0) >= MAX_SENDS_PER_HOUR) {
    return {
      ok: false,
      reason: 'too-many',
      waitMs: HOUR_MS - (now - prev.windowStartedAt),
    };
  }
  return { ok: true };
}

/** Constant-time compare of two hex digests of equal length. */
function sameHash(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

/**
 * Judge a submitted code.
 *
 * ORDER MATTERS AND IS DELIBERATE. Expiry and lockout are checked BEFORE the
 * code is compared, so that a dead code cannot be used to learn anything: a
 * caller who has run out of attempts gets the same answer whether they guessed
 * right or wrong, and cannot use the last guess as an oracle.
 *
 * @returns {'ok'|'wrong'|'expired'|'locked'|'missing'}
 */
export function verdictFor(record, submitted, now) {
  if (!record) return 'missing';
  if (now > record.expiresAt) return 'expired';
  if ((record.attempts ?? 0) >= MAX_ATTEMPTS) return 'locked';
  if (!/^\d{6}$/.test(String(submitted ?? ''))) return 'wrong';
  return sameHash(hashCode(String(submitted), record.salt), record.hash) ? 'ok' : 'wrong';
}

/** Guesses left to report back, so the screen can warn before the last one. */
export function attemptsLeft(record) {
  return Math.max(0, MAX_ATTEMPTS - (record?.attempts ?? 0));
}
