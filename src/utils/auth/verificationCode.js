/**
 * verificationCode.js — asking the server for a code, and offering one back.
 *
 * ── IT FALLS BACK TO THE LINK, AND THAT IS THE IMPORTANT PART ───────────────
 *
 * The code flow needs a Cloud Function, which needs a billing plan, which is a
 * thing a person does in a console on some particular afternoon. Shipping a
 * screen that calls a function which is not deployed yet would break signing up
 * for everybody in the meantime — a new account would sit on a screen asking
 * for a code that nothing was ever going to send.
 *
 * So every call here is written to answer "the code service is not available"
 * as a normal outcome rather than as an error, and the caller falls back to
 * Firebase's own link email. The app works before the functions are deployed,
 * works after, and switches over by itself with nothing to remember.
 *
 * `functions/not-found` and `unimplemented` are what a callable that does not
 * exist answers with. `internal` is NOT one of those and used to be treated as
 * one — see the BROKEN set below, which is the distinction between a code
 * service that was never deployed and one that is deployed and failing.
 */
import { getFunctions, httpsCallable } from 'firebase/functions';
import { sendEmailVerification } from 'firebase/auth';
import { app, auth } from '../../firebase';
import { logClientError } from '../errorLog';

/** Must match the region the functions are deployed to (functions/index.js). */
const REGION = 'us-central1';

/** How a caller should ask the person to prove the address. */
export const BY_CODE = 'code';
export const BY_LINK = 'link';

/**
 * Error codes that mean "there is no code service here", not "it said no".
 *
 * `permission-denied` IS ON THIS LIST, AND THAT IS NOT AN OVERSIGHT. A gen-2
 * callable is a Cloud Run service, and `firebase deploy` makes it reachable in
 * two separate steps: it creates the service, then it grants allUsers the
 * invoker role. The second step needs roles/run.admin, and a deploy run by a
 * service account that has Editor but not that role does the first and fails
 * the second — leaving two functions that exist, answer, and refuse every
 * caller with HTTP 403. The callable SDK maps 403 to `functions/permission-
 * denied`, so what reached this file was "the service is there and said no".
 *
 * That is exactly the branch below that stays on the code screen and reports a
 * failure, so the screen announced "we sent a six-digit code" and offered a box
 * for a code that nothing had sent — while the only mail actually in the
 * inbox was the link CreateAccount sends at sign-up. It happened on the first
 * real deploy of these functions.
 *
 * It is safe to treat as "not deployed" because NEITHER function ever throws
 * permission-denied itself — see functions/index.js, which throws only
 * unauthenticated, failed-precondition, resource-exhausted and invalid-argument.
 * So permission-denied can only have come from the platform refusing the
 * invocation, which is a service that is not usable, which is this list.
 */
const NOT_DEPLOYED = new Set([
  'functions/not-found',
  'functions/unimplemented',
  'functions/unavailable',
  'functions/permission-denied',
]);

/**
 * ── DEPLOYED, AND BROKEN, WHICH IS NOT THE SAME THING ───────────────────────
 *
 * `internal` used to be on the list above, described as "covers a project with
 * no functions at all". It does not. A callable that is not there answers
 * `not-found`; `internal` is what a callable that RAN and THREW answers, and
 * the browser is told nothing else on purpose — a stack trace handed to a
 * client is an invitation.
 *
 * Conflating the two meant a code service that was failing — a bad SMTP
 * password, a Firestore write refused, any unhandled throw — was silently
 * indistinguishable from one that had never been deployed. It fell back to the
 * link, signing up kept working, and NOTHING ANYWHERE SAID the code service was
 * broken. That is the same shape as the daily-boxes bug: a failure handled so
 * gracefully that nobody could find out it was happening.
 *
 * So these still fall back — somebody signing up must not be stranded because a
 * mail server is down — but they are reported first, and land in the error
 * panel as an unresolved fault like anything else.
 */
const BROKEN = new Set([
  'functions/internal',
  'functions/deadline-exceeded',
]);

const callable = (name) => httpsCallable(getFunctions(app, REGION), name);

/**
 * Send whatever proof this project can send.
 *
 * @returns {Promise<{ method: 'code'|'link', error?: string, waitMs?: number }>}
 *   `method` says which screen to show. An `error` alongside a method means the
 *   send itself failed and can be retried — not that the method is unavailable.
 */
export async function sendVerification(user = auth.currentUser) {
  if (!user) return { method: BY_LINK, error: 'Nobody is signed in.' };

  try {
    const res = await callable('sendVerificationCode')();
    if (res?.data?.alreadyVerified) return { method: BY_CODE, alreadyVerified: true };
    return { method: BY_CODE };
  } catch (e) {
    const code = e?.code || '';
    if (BROKEN.has(code)) {
      // Reported, then fallen back on. Both halves matter: the person gets in,
      // and somebody finds out.
      logClientError({ error: e, where: 'verify-code' });
    } else if (NOT_DEPLOYED.has(code)) {
      // ── "NOT DEPLOYED" IS ALSO WORTH A LINE, NOW THAT IT IS DEPLOYED ───────
      //
      // This branch was silent, deliberately: before the functions existed,
      // every single sign-up would have filed a fault about a thing nobody had
      // set up yet, and a log full of those is a log nobody reads.
      //
      // It cost a whole investigation. Somebody reported still getting the LINK
      // email, and answering "why" meant reading the gh-pages bundle to prove
      // the call had shipped, then the Cloud Run log to prove the function was
      // never invoked, then re-testing the CORS preflight — because the ONE
      // place that knew what the browser had actually been told had thrown it
      // away. The fallback worked perfectly and left no evidence.
      //
      // The functions are deployed now and the deploy proves on every run that
      // a browser can call them, so reaching here means something has BROKEN
      // rather than something not being set up yet — a revision that lost its
      // invoker binding, a region change, a network refusing the preflight.
      // That is a fault, and the panel should say so within the hour instead of
      // it taking a person noticing their email.
      //
      // Still falls back. Nobody signing up is stranded because the code
      // service is having a bad day; the only change is that it stops being
      // invisible. And errorLog's own flood guard — one per fingerprint per ten
      // minutes — bounds this even if every sign-up hits it at once.
      logClientError({ error: e, where: 'verify-nocode' });
    } else {
      // The service is there and refused — a cooldown, an hourly cap, or a
      // genuine fault. Stay on the code screen and say so; falling back to a
      // link here would quietly change the rules mid-signup.
      return {
        method: BY_CODE,
        error: e?.message || 'Could not send a code just now.',
        waitMs: e?.details?.waitMs,
      };
    }
  }

  // No code service deployed — Firebase's own link email instead.
  try {
    await sendEmailVerification(user);
    return { method: BY_LINK };
  } catch (e) {
    return { method: BY_LINK, error: e?.code === 'auth/too-many-requests'
      ? 'Too many requests just now. Wait a few minutes and try again.'
      : 'Could not send it. Check your connection and try again.' };
  }
}

/**
 * Offer a typed code.
 *
 * @returns {Promise<{ ok: boolean, error?: string, verdict?: string }>}
 */
export async function submitVerificationCode(code) {
  try {
    await callable('confirmVerificationCode')({ code: String(code || '').trim() });
    // The function has set emailVerified on the auth record; the client's
    // cached token has not heard about it yet, so reload before anybody reads
    // the flag. Without this the gate keeps holding somebody who has passed.
    await auth.currentUser?.reload();
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      verdict: e?.details?.verdict,
      error: e?.message || 'That did not work. Try again.',
    };
  }
}
