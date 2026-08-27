/**
 * verificationCodes.test.js — the limits that make six digits mean anything.
 *
 * ── A CODE IS NOT SECURITY. THE COUNTING AROUND IT IS ───────────────────────
 *
 * There are a million six-digit codes and a script can try a million of
 * anything in an afternoon. Everything that makes this worth doing is a limit,
 * and every limit is a number that can be got wrong by one:
 *
 *   · ATTEMPTS — five guesses. Without it the code length is irrelevant.
 *   · EXPIRY — fifteen minutes. A code read out of an old email is not
 *     evidence that anybody still has that mailbox.
 *   · SENDS — a cooldown and an hourly cap, because "resend" is otherwise a
 *     button that mails a stranger on demand as often as you like.
 *
 * So this file is mostly about the boundaries, and about the order things are
 * checked in — a dead code must not answer differently depending on whether the
 * guess was right, or the last attempt becomes an oracle.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import {
  generateCode, newSalt, hashCode, newRecord, recordAfterResend, canSend,
  verdictFor, attemptsLeft,
  CODE_TTL_MS, MAX_ATTEMPTS, RESEND_COOLDOWN_MS, MAX_SENDS_PER_HOUR,
} from '../../../functions/lib/codes.js';

const NOW = Date.parse('2026-08-27T12:00:00Z');
const make = (over = {}) => {
  const salt = newSalt();
  return { ...newRecord({ code: '123456', salt, email: 'a@b.c', now: NOW }), ...over };
};

describe('the code itself', () => {
  it('is six digits', () => {
    for (let i = 0; i < 200; i++) expect(generateCode()).toMatch(/^\d{6}$/);
  });

  it('KEEPS THE LEADING ZEROES — 000123 is a code like any other', () => {
    // Drawing from 100000..999999 instead would throw away a tenth of the
    // space for the sake of how it looks.
    expect(generateCode(() => 123)).toBe('000123');
    expect(generateCode(() => 0)).toBe('000000');
    expect(generateCode(() => 999999)).toBe('999999');
  });

  it('COMES FROM A CRYPTOGRAPHIC SOURCE, not Math.random', () => {
    // Math.random is seeded predictably enough that a run of codes can be
    // reconstructed from a few observed ones, and a code that can be predicted
    // verifies nothing. Swapping it in was caught only by accident before this
    // — by the leading-zero test, which is not what that test is for.
    // COMMENTS STRIPPED FIRST. The prose above generateCode explains at length
    // why Math.random() is the wrong source, so scanning the raw file finds the
    // very thing it forbids and fails on a perfectly correct implementation.
    // The first two versions of this test did exactly that — once matching the
    // name, then the call, and the comment contains both.
    const src = fs.readFileSync('functions/lib/codes.js', 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(src, 'the code generator calls Math.random').not.toMatch(/Math\.random/);
    expect(src, 'nothing pulls randomness from node:crypto').toMatch(/from 'node:crypto'/);
    expect(src).toMatch(/randomInt/);
  });

  it('IS NOT STORED AS ITSELF', () => {
    const salt = newSalt();
    const rec = newRecord({ code: '424242', salt, email: 'a@b.c', now: NOW });
    expect(JSON.stringify(rec)).not.toContain('424242');
    expect(rec.hash).toBe(hashCode('424242', salt));
  });

  it('hashes differently under different salts, so two records never match', () => {
    expect(hashCode('123456', 'aaa')).not.toBe(hashCode('123456', 'bbb'));
  });
});

describe('guessing', () => {
  it('accepts the right code', () => {
    const salt = newSalt();
    const rec = newRecord({ code: '654321', salt, email: 'a@b.c', now: NOW });
    expect(verdictFor(rec, '654321', NOW)).toBe('ok');
  });

  it('refuses a wrong one', () => {
    expect(verdictFor(make(), '000000', NOW)).toBe('wrong');
  });

  it('refuses anything that is not six digits, without pretending it matched', () => {
    for (const bad of ['', '12345', '1234567', 'abcdef', '12 34 56', null, undefined]) {
      expect(verdictFor(make(), bad, NOW)).toBe('wrong');
    }
  });

  it('RUNS OUT AFTER FIVE TRIES', () => {
    const locked = make({ attempts: MAX_ATTEMPTS });
    expect(verdictFor(locked, '123456', NOW)).toBe('locked');
  });

  it('IS STILL ALIVE ON THE FIFTH TRY, not the fourth', () => {
    // The off-by-one that would quietly cost everybody a guess.
    expect(verdictFor(make({ attempts: MAX_ATTEMPTS - 1 }), '123456', NOW)).toBe('ok');
  });

  it('EXPIRES, AND EXACTLY WHEN IT SAYS', () => {
    const rec = make();
    expect(verdictFor(rec, '123456', NOW + CODE_TTL_MS)).toBe('ok');
    expect(verdictFor(rec, '123456', NOW + CODE_TTL_MS + 1)).toBe('expired');
  });

  it('SAYS THE SAME THING TO A RIGHT GUESS AND A WRONG ONE ONCE IT IS DEAD', () => {
    // Otherwise the last attempt is an oracle: a caller who has run out could
    // still learn whether their final guess was correct, and go on to use it
    // somewhere the count had reset.
    const expired = make();
    const late = NOW + CODE_TTL_MS + 1;
    expect(verdictFor(expired, '123456', late)).toBe(verdictFor(expired, '999999', late));

    const locked = make({ attempts: MAX_ATTEMPTS });
    expect(verdictFor(locked, '123456', NOW)).toBe(verdictFor(locked, '999999', NOW));
  });

  it('reports nothing waiting rather than throwing', () => {
    expect(verdictFor(null, '123456', NOW)).toBe('missing');
  });

  it('counts down the tries left, for the screen to warn with', () => {
    expect(attemptsLeft({ attempts: 0 })).toBe(MAX_ATTEMPTS);
    expect(attemptsLeft({ attempts: MAX_ATTEMPTS })).toBe(0);
    expect(attemptsLeft({ attempts: MAX_ATTEMPTS + 3 })).toBe(0);
  });
});

describe('sending', () => {
  it('allows the first one', () => {
    expect(canSend(null, NOW).ok).toBe(true);
  });

  it('HOLDS A RESEND FOR A MINUTE', () => {
    const rec = make({ lastSentAt: NOW });
    expect(canSend(rec, NOW + 1000)).toMatchObject({ ok: false, reason: 'cooldown' });
    expect(canSend(rec, NOW + RESEND_COOLDOWN_MS).ok).toBe(true);
  });

  it('CAPS THE HOUR — otherwise resend mails a stranger on demand', () => {
    const rec = make({
      sends: MAX_SENDS_PER_HOUR,
      windowStartedAt: NOW,
      lastSentAt: NOW,
    });
    const past = NOW + RESEND_COOLDOWN_MS + 1;   // cooldown satisfied
    expect(canSend(rec, past)).toMatchObject({ ok: false, reason: 'too-many' });
  });

  it('and lets the hour roll over', () => {
    const rec = make({
      sends: MAX_SENDS_PER_HOUR,
      windowStartedAt: NOW,
      lastSentAt: NOW,
    });
    expect(canSend(rec, NOW + 60 * 60 * 1000 + 1).ok).toBe(true);
  });

  it('A RESEND DOES NOT REFRESH ITS OWN ALLOWANCE', () => {
    // The bug this shape is written to avoid: if each resend reset the window,
    // the hourly cap would never be reached by anybody sending steadily, which
    // is precisely the pattern it exists to stop.
    let rec = make({ sends: 1, windowStartedAt: NOW, lastSentAt: NOW });
    for (let i = 2; i <= MAX_SENDS_PER_HOUR; i++) {
      rec = recordAfterResend(rec, {
        code: '111111', salt: newSalt(), email: 'a@b.c', now: NOW + i * 60_000,
      });
      expect(rec.sends).toBe(i);
      expect(rec.windowStartedAt, 'the window moved with the resend').toBe(NOW);
    }
    expect(canSend(rec, NOW + 10 * 60_000)).toMatchObject({ ok: false, reason: 'too-many' });
  });

  it('starts a fresh window once the old one has passed', () => {
    const old = make({ sends: MAX_SENDS_PER_HOUR, windowStartedAt: NOW, lastSentAt: NOW });
    const later = NOW + 2 * 60 * 60 * 1000;
    const next = recordAfterResend(old, {
      code: '222222', salt: newSalt(), email: 'a@b.c', now: later,
    });
    expect(next.sends).toBe(1);
    expect(next.windowStartedAt).toBe(later);
  });

  it('RESETS THE ATTEMPTS when a new code is sent', () => {
    // A new code is a new secret; carrying the old guess count across would
    // make a resend useless to somebody who had simply mistyped five times.
    const spent = make({ attempts: MAX_ATTEMPTS, lastSentAt: NOW });
    const next = recordAfterResend(spent, {
      code: '333333', salt: newSalt(), email: 'a@b.c', now: NOW + RESEND_COOLDOWN_MS,
    });
    expect(next.attempts).toBe(0);
  });

  it('and the new code is the one that works, not the old one', () => {
    const salt = newSalt();
    const first = newRecord({ code: '111111', salt, email: 'a@b.c', now: NOW });
    const second = recordAfterResend(first, {
      code: '222222', salt: newSalt(), email: 'a@b.c', now: NOW + RESEND_COOLDOWN_MS,
    });
    expect(verdictFor(second, '222222', NOW + RESEND_COOLDOWN_MS)).toBe('ok');
    expect(verdictFor(second, '111111', NOW + RESEND_COOLDOWN_MS)).toBe('wrong');
  });
});
