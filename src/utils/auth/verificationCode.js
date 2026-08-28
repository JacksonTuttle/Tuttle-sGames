/**
 * verificationCode.js — asking the server for a code, and offering one back.
 *
 * ── IT IS A CODE OR IT IS NOTHING ───────────────────────────────────────────
 *
 * This used to fall back to Firebase's own LINK email whenever the code service
 * was unavailable, and that was the right call while the Cloud Functions did
 * not exist yet: shipping a screen that asks for a code nothing will ever send
 * would have broken signing up for everybody in the meantime.
 *
 * The functions are deployed now, and the fallback turned out to cost more than
 * it bought. A person signing up was shown a screen offering a six-digit box,
 * or a link and an "I've confirmed it" button, depending on something they
 * could not see and had no way to influence — and when the code service broke,
 * the flow silently became a different flow rather than reporting a fault. The
 * mail said "follow this link" while everything else in the product had been
 * built to say "type these six digits".
 *
 * So there is one way in now. If the code cannot be sent, that is an error,
 * said out loud on the screen and written to the error log — not a quiet
 * substitution of one proof for another mid-signup.
 *
 * THE PRICE, STATED PLAINLY: a broken code service now blocks new sign-ups
 * instead of degrading to links. That is deliberate. It is the same trade the
 * rest of this app makes — a payout that cannot be verified is refused rather
 * than approximated — and it means the failure is loud, in the error panel,
 * the same hour rather than whenever somebody happens to read their email.
 *
 * `functions/not-found` and `unimplemented` are what a callable that does not
 * exist answers with. `internal` is NOT one of those — see the BROKEN set
 * below, which is the distinction between a code service that was never
 * deployed and one that is deployed and failing.
 */
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, auth } from '../../firebase';
import { logClientError } from '../errorLog';

/** Must match the region the functions are deployed to (functions/index.js). */
const REGION = 'us-central1';

/**
 * How a caller should ask the person to prove the address.
 *
 * There is only one, and the constant is kept rather than inlined because every
 * caller reads `res.method` and a bare string there would be the sort of thing
 * that quietly grows a second value again. BY_LINK was removed with the
 * fallback — see the header.
 */
export const BY_CODE = 'code';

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
 * Both of these are reported, and both now STOP the sign-up rather than turning
 * it into a link flow. They are separated from NOT_DEPLOYED only so the error
 * panel can tell "the code service is missing" from "the code service threw" —
 * the person on the screen is told the same thing either way, because there is
 * nothing different for them to do about it.
 */
const BROKEN = new Set([
  'functions/internal',
  'functions/deadline-exceeded',
]);

const callable = (name) => httpsCallable(getFunctions(app, REGION), name);

/**
 * Ask the server to mail a six-digit code.
 *
 * @returns {Promise<{ method: 'code', error?: string, waitMs?: number,
 *                     alreadyVerified?: boolean }>}
 *   `method` is always BY_CODE — it is kept so callers have one shape to read
 *   and so a second proof cannot quietly reappear. An `error` means the send
 *   failed and can be retried; `waitMs` is how long a cooldown has left.
 */
export async function sendVerification(user = auth.currentUser) {
  if (!user) return { method: BY_CODE, error: 'Nobody is signed in.' };

  try {
    const res = await callable('sendVerificationCode')();
    if (res?.data?.alreadyVerified) return { method: BY_CODE, alreadyVerified: true };
    return { method: BY_CODE };
  } catch (e) {
    const code = e?.code || '';
    if (BROKEN.has(code)) {
      // Deployed and throwing. `internal` carries no detail to the browser on
      // purpose, so there is nothing here worth putting on screen — the reason
      // is in the Cloud Run log, and the fault in the panel is what points
      // somebody at it.
      logClientError({ error: e, where: 'verify-code' });
      return {
        method: BY_CODE,
        error: 'We could not send a code just now. Try again in a moment.',
      };
    }

    if (NOT_DEPLOYED.has(code)) {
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
      // away. The fallback worked perfectly and left no evidence. (The answer,
      // in the end, was a Gmail app password Google was refusing: 535 EAUTH,
      // visible only in the function's own log.)
      //
      // The functions are deployed now and the deploy proves on every run that
      // a browser can call them, so reaching here means something has BROKEN
      // rather than something not being set up yet — a revision that lost its
      // invoker binding, a region change, a network refusing the preflight.
      // That is a fault, and the panel should say so within the hour instead of
      // it taking a person noticing their email.
      //
      // errorLog's own flood guard — one per fingerprint per ten minutes —
      // bounds this even if every sign-up in the family hits it at once.
      logClientError({ error: e, where: 'verify-nocode' });
      return {
        method: BY_CODE,
        error: 'We could not send a code just now. Try again in a moment.',
      };
    }

    // The service is there and refused — a cooldown, an hourly cap, or a
    // genuine fault. Say so, in its own words: those messages ("A code was just
    // sent. Give it a moment.") are the ones worth reading.
    return {
      method: BY_CODE,
      error: e?.message || 'Could not send a code just now.',
      waitMs: e?.details?.waitMs,
    };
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
