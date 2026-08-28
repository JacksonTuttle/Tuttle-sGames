/**
 * verificationFallback.test.js — there is no fallback, and this is what holds
 * it that way.
 *
 * ── THE NAME IS KEPT ON PURPOSE ─────────────────────────────────────────────
 *
 * This file was written to pin the fallback: a code service that could not be
 * reached handed back to Firebase's own LINK email, and the screen turned into
 * a link-and-"I've confirmed it" flow. That was right while the Cloud Functions
 * did not exist — without it, shipping the code screen would have broken
 * signing up for everybody until somebody finished a console setup.
 *
 * It is gone now, asked for directly: it should only ever be a code. So every
 * test here is inverted, and the file keeps its name because what it guards is
 * the same seam — what happens when the code service cannot be used — and a
 * rename would lose the history of why that seam is delicate.
 *
 * ── WHAT WENT WRONG WHILE THE FALLBACK EXISTED ──────────────────────────────
 *
 * Twice, and both times it was the SILENCE rather than the substitution:
 *
 *   · The first deploy half-succeeded. A gen-2 callable is a Cloud Run service
 *     and `firebase deploy` makes it reachable in two steps; the second needs
 *     roles/run.admin, which Editor does not include. Both functions existed,
 *     answered, and refused everybody with 403 → `permission-denied`.
 *   · Then a Gmail app password Google would not accept. The function ran,
 *     wrote the code, and threw at `sendMail` → `internal`, 535 EAUTH, visible
 *     only in the Cloud Run log.
 *
 * Both times the app quietly mailed a link instead and said nothing, so the
 * only symptom was somebody noticing the wrong email hours later. The proof
 * being asked for now never changes, and a failure to send is a fault with a
 * label on it.
 *
 * ── THE HALF THAT WAS ALWAYS RIGHT ──────────────────────────────────────────
 *
 * The refusals the functions genuinely raise — a cooldown, an hourly cap, an
 * expired token — must NOT be treated as "the service is broken". They are the
 * function working, they carry a message worth reading, and they are not
 * faults. That half of the file is unchanged.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  /** What the next callable invocation does. */
  callableResult: null,
  callableError: null,
  /** Who Firebase's own link email was sent to, in order. */
  linksSentTo: [],
  linkThrows: null,
  calledFunctions: [],
  logged: [],
}));

vi.mock('../../firebase', () => ({ app: {}, auth: { currentUser: null } }));
vi.mock('../../utils/errorLog', () => ({
  logClientError: (entry) => { h.logged.push(entry); return Promise.resolve(true); },
}));

vi.mock('firebase/functions', () => ({
  getFunctions: () => ({}),
  httpsCallable: (_fns, name) => async () => {
    h.calledFunctions.push(name);
    if (h.callableError) throw h.callableError;
    return { data: h.callableResult };
  },
}));

vi.mock('firebase/auth', () => ({
  sendEmailVerification: async (u) => {
    if (h.linkThrows) throw h.linkThrows;
    h.linksSentTo.push(u?.email);
  },
}));

const { sendVerification, BY_CODE } = await import('../../utils/auth/verificationCode');

const USER = { uid: 'u1', email: 'jack@example.com' };

/** An error shaped the way the callable SDK shapes one. */
const fnError = (code, message = 'nope', details) =>
  Object.assign(new Error(message), { code, details });

beforeEach(() => {
  h.callableResult = null;
  h.callableError = null;
  h.linksSentTo = [];
  h.linkThrows = null;
  h.calledFunctions = [];
  h.logged = [];
});

describe('when the code service is not usable', () => {
  // The list, one case each, so that removing any single entry from the set
  // fails a test that names it.
  const unusable = [
    ['functions/permission-denied', 'deployed but nobody is allowed to call it'],
    ['functions/not-found', 'no such callable in this project'],
    ['functions/unimplemented', 'the callable is not there'],
    ['functions/unavailable', 'the service is down'],
  ];

  for (const [code, why] of unusable) {
    it(`SAYS SO rather than mailing a link on ${code} — ${why}`, async () => {
      h.callableError = fnError(code);

      const res = await sendVerification(USER);

      // ── THE FALLBACK IS GONE, AND THAT IS THE POINT OF THIS FILE NOW ───────
      //
      // It used to send Firebase's link email here and return BY_LINK, so the
      // screen changed shape into a link-and-"I've confirmed it" flow. Which
      // proof somebody was asked for depended on a thing they could not see,
      // and a broken code service silently became a different product rather
      // than a reported fault.
      expect(res.method, `${code} switched the proof out mid-signup`).toBe(BY_CODE);
      expect(h.linksSentTo, `${code} mailed a link`).toEqual([]);
      // Told, in words that do not name a Firebase error code.
      expect(res.error, `${code} failed silently`).toMatch(/could not send a code/i);
      // And written down, under the label that says the service is MISSING as
      // opposed to present-and-throwing. See the BROKEN set.
      expect(h.logged.length, `${code} was swallowed with no trace`).toBe(1);
      expect(h.logged[0].where).toBe('verify-nocode');
    });
  }

  it('DEPLOYED AND BROKEN IS REPORTED under its own label', async () => {
    // `internal` was once on the not-deployed list, described as "a project
    // with no functions at all". It is not that — a missing callable answers
    // not-found. `internal` is a function that RAN AND THREW: a bad SMTP
    // password, a refused write, any unhandled error. That is exactly what a
    // Gmail app password Google refuses looks like from the browser, and it
    // took reading the Cloud Run log to find out.
    for (const code of ['functions/internal', 'functions/deadline-exceeded']) {
      h.logged = [];
      h.linksSentTo = [];
      h.callableError = fnError(code, 'boom');

      const res = await sendVerification(USER);

      expect(res.method, code).toBe(BY_CODE);
      expect(h.linksSentTo, code).toEqual([]);
      expect(h.logged.length, `${code} was swallowed`).toBe(1);
      expect(h.logged[0].where).toBe('verify-code');
    }
  });

  it('NEVER shows the raw error for a broken service', async () => {
    // `internal` carries no useful detail to the browser on purpose. Putting it
    // on screen would show somebody signing up the word "INTERNAL".
    h.callableError = fnError('functions/internal', 'INTERNAL');
    const res = await sendVerification(USER);
    expect(res.error).toMatch(/could not send a code/i);
    expect(res.error).not.toMatch(/internal/i);
  });

  it('does not mail a link under ANY failure', async () => {
    // The property the whole change rests on, checked across every code this
    // file knows about rather than one at a time.
    for (const code of ['functions/permission-denied', 'functions/not-found',
      'functions/unimplemented', 'functions/unavailable', 'functions/internal',
      'functions/deadline-exceeded', 'functions/resource-exhausted',
      'functions/unauthenticated', 'functions/failed-precondition', '']) {
      h.linksSentTo = [];
      h.callableError = fnError(code, 'no');
      await sendVerification(USER);
      expect(h.linksSentTo, `${code || '(no code)'} mailed a link`).toEqual([]);
    }
  });
});

describe('when the code service is working and refuses', () => {
  // Every code functions/index.js actually throws. None of these may fall back:
  // swapping the proof out from under somebody mid-signup, as a consequence of
  // a cooldown, is a worse bug than the one this file is named for.
  const realRefusals = [
    ['functions/resource-exhausted', 'the one-minute resend cooldown'],
    ['functions/unauthenticated', 'the token expired mid-signup'],
    ['functions/failed-precondition', 'the account has no email address'],
    ['functions/invalid-argument', 'a wrong code'],
  ];

  for (const [code, why] of realRefusals) {
    it(`stays on the code screen for ${code} — ${why}`, async () => {
      h.callableError = fnError(code, 'A code was just sent. Give it a moment.');

      const res = await sendVerification(USER);

      expect(res.method).toBe(BY_CODE);
      expect(h.linksSentTo, 'sent a link behind the code screen').toEqual([]);
      expect(res.error).toBe('A code was just sent. Give it a moment.');
      // A refusal the function meant is not a fault. resource-exhausted is the
      // one-minute resend cooldown; logging it would fill the panel with the
      // rate limiter doing its job.
      expect(h.logged, `${code} was reported as a fault`).toEqual([]);
    });
  }

  it('passes the wait back so the screen can count it down', async () => {
    h.callableError = fnError('functions/resource-exhausted', 'wait', { waitMs: 42000 });
    expect((await sendVerification(USER)).waitMs).toBe(42000);
  });
});

describe('when the code service works', () => {
  it('asks for a code and says so', async () => {
    const res = await sendVerification(USER);
    expect(res.method).toBe(BY_CODE);
    expect(h.calledFunctions).toEqual(['sendVerificationCode']);
    expect(h.linksSentTo).toEqual([]);
  });

  it('reports an already-verified address rather than mailing again', async () => {
    h.callableResult = { alreadyVerified: true };
    const res = await sendVerification(USER);
    expect(res).toMatchObject({ method: BY_CODE, alreadyVerified: true });
    expect(h.linksSentTo).toEqual([]);
  });

  it('does not call anything when nobody is signed in', async () => {
    const res = await sendVerification(null);
    expect(res.method).toBe(BY_CODE);
    expect(res.error).toBeTruthy();
    expect(h.calledFunctions).toEqual([]);
    expect(h.linksSentTo).toEqual([]);
  });
});
