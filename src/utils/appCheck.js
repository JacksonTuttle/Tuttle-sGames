/**
 * appCheck.js — proving a request came from THIS app, not from a script.
 *
 * ── THE GAP THIS FILLS, AND WHY IT IS THE BIGGEST ONE ───────────────────────
 *
 * A Firebase web app's API key is not a secret. It is an identifier, it is in
 * the JavaScript bundle by design, and there is nothing to be done about that.
 * The consequence is the thing worth understanding: ANYBODY CAN TALK TO THE
 * DATABASE WITHOUT THE APP. Take the config out of the bundle, sign in with a
 * real account, and a twenty-line script has exactly the same access the
 * browser does — no screens, no buttons, no client-side checks.
 *
 * Which is why every control in this project is a Firestore rule and not a
 * check in the app. That was already the right design and it is unchanged.
 * What App Check adds is a second question in front of all of it: not "who are
 * you" but "are you the real app". Google hands the real app a token, Firestore
 * refuses requests without one, and the script above stops working even with a
 * valid login.
 *
 * ── IT IS DELIBERATELY INERT UNTIL A KEY EXISTS ─────────────────────────────
 *
 * SITE_KEY below is empty until somebody registers the app for reCAPTCHA
 * Enterprise in the Firebase console. Until then this does nothing at all, and the app
 * behaves exactly as it did — which is the only safe way to ship a control
 * whose failure mode is LOCKING EVERY PLAYER OUT.
 *
 * The site key is public. It appears in the page for every visitor by design,
 * exactly like the API key, so it lives in the repo rather than in a CI secret
 * — a build-time secret that only exists on one machine is how a deploy from
 * anywhere else silently ships an app with no App Check at all.
 *
 * ── AND ENFORCEMENT IS A SEPARATE, LATER STEP ───────────────────────────────
 *
 * Registering a key makes the app SEND tokens. It does not make Firestore
 * require them; that is a second switch in the console, and turning it on
 * before the console shows verified traffic locks out every real player — most
 * memorably the ones on old phones or with a browser extension that blocks
 * Google scripts. The order is: key → ship → watch the App Check metrics for a
 * few days → enforce.
 */
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { app } from '../firebase';

/**
 * The reCAPTCHA ENTERPRISE site key. Paste it here; it is public.
 *
 * ── WHY ENTERPRISE AND NOT PLAIN reCAPTCHA v3 ───────────────────────────────
 *
 * The Firebase App Check SDK offers both, and the plain one was the obvious
 * pick for an app this size: free, no Cloud setup, no billing. The console
 * settles it instead — registering for plain reCAPTCHA now shows "reCAPTCHA is
 * deprecated, please use reCAPTCHA Enterprise instead".
 *
 * Building a security control on a provider Google has already marked
 * deprecated is the wrong trade at any size. Something that is meant to be
 * switched on for years should not start life on the path being wound down —
 * the failure mode is not an outage, it is a control that quietly stops
 * verifying at a moment nobody is watching for it.
 *
 * The two are not interchangeable in code, which is the part worth flagging:
 * the provider class differs, and the two console forms even ask for different
 * things — plain reCAPTCHA wants the SECRET key (the pair is made elsewhere
 * first), Enterprise wants the SITE key. A key from the wrong flow pasted here
 * fails at runtime and nowhere else.
 *
 * Empty means "not set up yet", and everything below is skipped. It is set now:
 * the key is a Website, score-based, domain-verified Enterprise key for
 * tuttlesgames.com and localhost, and NOT a test key — a test key always
 * returns a passing score, which would make the whole control decorative while
 * looking exactly like it was working.
 */
export const SITE_KEY = '6LfH5Z4tAAAAAKk3UtRGrqYEI2gQkTY--gFoxW4j';

let started = false;

/**
 * Start App Check, if there is a key.
 *
 * The key is a parameter defaulting to SITE_KEY so the "a key exists" path can
 * be tested without one being committed. main.jsx calls it with no argument.
 *
 * NEVER THROWS. This runs before anything a player can see, and a security
 * control that can white-screen the app is worse than the risk it covers — a
 * blocked reCAPTCHA script, an offline first load, a key that has been revoked
 * are all things that must degrade to "no token" rather than to "no app".
 */
export function startAppCheck(key = SITE_KEY) {
  if (started || !key) return false;
  started = true;
  try {
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(key),
      // Refreshes the token in the background so a long session — a card game
      // that runs for an hour — does not start failing halfway through once
      // enforcement is on.
      isTokenAutoRefreshEnabled: true,
    });
    return true;
  } catch {
    return false;
  }
}

/** Test seam — module state would otherwise leak between cases. */
export function _resetAppCheck() { started = false; }
