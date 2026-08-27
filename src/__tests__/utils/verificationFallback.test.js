/**
 * verificationFallback.test.js — a code service that is not usable must hand
 * back to the link email, and one that is usable must never be talked over.
 *
 * ── THE BUG THIS EXISTS FOR ─────────────────────────────────────────────────
 *
 * The first real deploy of the Cloud Functions half-succeeded. A gen-2 callable
 * is a Cloud Run service and `firebase deploy` makes it reachable in two steps:
 * create the service, then grant allUsers the invoker role. The second step
 * needs roles/run.admin; the deploy service account had Editor, which does not
 * include it. So both functions existed, answered, and refused every caller
 * with HTTP 403 — which the callable SDK reports as
 * `functions/permission-denied`.
 *
 * That code was not on the not-deployed list, so it landed in the branch that
 * means "the service is there and refused you": the screen stayed on the code
 * form, announced that a six-digit code had been sent, and offered a box for a
 * code that nothing had ever sent. The only mail in the inbox was the link
 * CreateAccount sends at sign-up, which still worked — so it was recoverable,
 * and it looked exactly like a broken app while it lasted.
 *
 * ── WHY THE OTHER HALF OF THIS FILE MATTERS JUST AS MUCH ────────────────────
 *
 * The lazy fix is to fall back on any error at all, and that is worse than the
 * bug. A cooldown ("a code was just sent, give it a moment") would then mail a
 * LINK instead — silently changing which proof is being asked for, mid-signup,
 * as a reward for pressing resend too fast. So the refusals the functions
 * genuinely raise are pinned here too, and they must NOT fall back.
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

const { sendVerification, BY_CODE, BY_LINK } = await import('../../utils/auth/verificationCode');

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
  // The list, one case each. permission-denied is the one that was missing and
  // the reason this file exists; the rest are here so that removing any single
  // entry from the set fails a test that names it.
  const unusable = [
    ['functions/permission-denied', 'deployed but nobody is allowed to call it'],
    ['functions/not-found', 'no such callable in this project'],
    ['functions/unimplemented', 'the callable is not there'],
    ['functions/unavailable', 'the service is down'],
  ];

  for (const [code, why] of unusable) {
    it(`falls back to the link email on ${code} — ${why}`, async () => {
      h.callableError = fnError(code);

      const res = await sendVerification(USER);

      expect(res.method, 'stayed on the code screen').toBe(BY_LINK);
      // Saying BY_LINK is not enough on its own: the caller shows link wording
      // either way, and a screen that says "we sent you a link" having sent
      // nothing is the same dead end in different words. The mail must go.
      expect(h.linksSentTo, 'no link email was actually sent').toEqual([USER.email]);
      expect(res.error).toBeFalsy();
      // ── THIS USED TO ASSERT SILENCE, AND THE SILENCE COST A WHOLE EVENING ──
      //
      // The reasoning was sound when it was written: before the functions
      // existed, reporting this would have filed a fault on every sign-up about
      // a thing nobody had set up yet, and a log full of those is a log nobody
      // reads.
      //
      // Then somebody reported still getting the LINK email, and answering
      // "why" took reading the gh-pages bundle to prove the call had shipped,
      // the Cloud Run log to prove the function was never invoked, and a fresh
      // CORS preflight probe to rule that out — because the one place that knew
      // what the browser had actually been told had thrown it away. The
      // fallback worked perfectly and left no evidence anywhere.
      //
      // The functions are deployed now, and the deploy proves on every run that
      // a browser can call them. So reaching here means something BROKE rather
      // than something not being set up yet, and that is a fault.
      expect(h.logged.length, `${code} was swallowed with no trace`).toBe(1);
      expect(h.logged[0].where).toBe('verify-nocode');
      // A DIFFERENT LABEL FROM `verify-code`, on purpose. "There is no code
      // service" and "the code service threw" have different causes and
      // different fixes, and one label covering two writes is the exact mistake
      // that made ch-claim unanswerable.
      expect(h.logged[0].where).not.toBe('verify-code');
    });
  }

  it('DEPLOYED AND BROKEN IS REPORTED, not silently treated as absent', async () => {
    // `internal` was on the not-deployed list, described as "a project with no
    // functions at all". It is not that — a missing callable answers not-found.
    // `internal` is a function that RAN AND THREW: a bad SMTP password, a
    // refused write, any unhandled error. Treating it as absent meant a code
    // service that was failing looked exactly like one that had never been
    // deployed, and nothing anywhere said otherwise.
    for (const code of ['functions/internal', 'functions/deadline-exceeded']) {
      h.logged = [];
      h.linksSentTo = [];
      h.callableError = fnError(code, 'boom');

      const res = await sendVerification(USER);

      // Still falls back — nobody signing up is stranded because mail is down.
      expect(res.method, code).toBe(BY_LINK);
      expect(h.linksSentTo, code).toEqual([USER.email]);
      // ...but somebody finds out.
      expect(h.logged.length, `${code} was swallowed`).toBe(1);
      expect(h.logged[0].where).toBe('verify-code');
    }
  });

  it('still reports a problem if the link email ALSO fails', async () => {
    h.callableError = fnError('functions/permission-denied');
    h.linkThrows = Object.assign(new Error('no'), { code: 'auth/too-many-requests' });

    const res = await sendVerification(USER);

    expect(res.method).toBe(BY_LINK);
    expect(res.error).toMatch(/too many/i);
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

      expect(res.method, 'quietly switched to a link').toBe(BY_CODE);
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
    expect(res.method).toBe(BY_LINK);
    expect(res.error).toBeTruthy();
    expect(h.calledFunctions).toEqual([]);
    expect(h.linksSentTo).toEqual([]);
  });
});
