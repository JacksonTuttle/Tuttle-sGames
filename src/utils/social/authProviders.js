/**
 * authProviders.js — signing in with a Google or an Apple account.
 *
 * One button instead of a first name, a last name, an email, a password, a
 * confirmation and a strength meter. Nothing else about the app changes: a
 * provider sign-in produces an ordinary Firebase user with a uid, and every
 * screen in this game already asks nothing more than that.
 *
 * ── WHAT A NEW PROVIDER USER GETS, AND WHY NOTHING HAD TO BE BUILT FOR IT ───
 *
 * Their `users/{uid}` document does not exist yet, and that is already the
 * normal state: createUserWithEmailAndPassword does not write one either. The
 * document is created lazily by syncDisplayName on the next app start, and a
 * missing `coins` field reads as STARTING_COINS wherever it is read. So a
 * Google account lands in exactly the state a fresh email account lands in.
 *
 * They are not guests, either, and that is worth stating because it is the one
 * thing that could have gone wrong quietly: `isGuest` is `user.isAnonymous`,
 * which is false for every provider sign-in. Coins, friends and daily
 * challenges are open to them from the first tap.
 *
 * ── POPUP FIRST, REDIRECT ONLY AS A FALLBACK ────────────────────────────────
 *
 * The usual advice is the opposite, and it is wrong for this app. This is a
 * game played mostly on iPhones, and `signInWithRedirect` is the flow that
 * breaks on Safari: it needs the auth domain's storage to survive a round trip
 * that Safari's tracking prevention cuts off, which fails as a sign-in that
 * simply never completes. A popup carries the credential back through the
 * window that opened it and does not touch third-party storage at all.
 *
 * The redirect is still there for the cases where a popup cannot open — a
 * blocker, or a browser that has no window to open one in — because "nothing
 * happened when I tapped it" is the worst possible outcome for a sign-in
 * button.
 *
 * ── WHAT HAS TO BE TRUE IN THE FIREBASE CONSOLE ─────────────────────────────
 *
 * Google needs the provider switched on, and that is the whole of it.
 *
 * APPLE NEEDS MORE THAN A TOGGLE, and the code cannot do any of it: a paid
 * Apple Developer account, a Services ID, and a signing key uploaded to
 * Firebase. So Apple is built and tested but NOT OFFERED — see OFFERED below.
 * A sign-in button that can only fail is worse than no button, on the one
 * screen where a player cannot tell a setup step from a broken app.
 *
 * The error copy for it stays regardless, because a provider being switched off
 * is reportable the moment somebody adds it back — the same way guest mode
 * already reports the Anonymous provider being off.
 */
import {
  GoogleAuthProvider, OAuthProvider,
  signInWithPopup, signInWithRedirect, getRedirectResult,
} from 'firebase/auth';
import { auth } from '../../firebase';

/** Everything this file knows how to sign in with. */
export const ALL_PROVIDERS = [
  { id: 'google', name: 'Google' },
  { id: 'apple', name: 'Apple' },
];

/**
 * WHICH OF THEM THE SCREENS ACTUALLY OFFER.
 *
 * Apple is built, tested and ready, and it is not offered — because it needs a
 * paid Apple Developer account, a Services ID and a signing key before its
 * Firebase toggle means anything, and until that exists the button can only
 * fail. A sign-in button that cannot work is worse than no button: it is the
 * first thing a new player sees, and the one screen where they have no way to
 * tell a setup step from a broken app.
 *
 * TURNING IT ON IS ADDING 'apple' TO THIS LIST. Nothing else changes — the
 * provider, the scopes, the error copy and their tests all stay where they are,
 * so the path back is one string rather than a feature to write again.
 */
export const OFFERED = ['google'];

export const AUTH_PROVIDERS = ALL_PROVIDERS.filter(p => OFFERED.includes(p.id));

/** Reads the FULL list, not the offered one: an error about Apple should say
 *  "Apple" even in a build that is not showing the button. */
export const providerName = (id) =>
  ALL_PROVIDERS.find(p => p.id === id)?.name || id;

/** A configured provider object. Throws on an id nobody offers, rather than
 *  handing Firebase something it will refuse in a less obvious way. */
export function providerFor(id) {
  if (id === 'google') {
    const p = new GoogleAuthProvider();
    // ALWAYS ASK WHICH ACCOUNT. Without this, a phone that has signed in once
    // goes straight back into that account on every later tap — which on a
    // shared family device is somebody else's coins.
    p.setCustomParameters({ prompt: 'select_account' });
    return p;
  }
  if (id === 'apple') {
    const p = new OAuthProvider('apple.com');
    // Apple only ever sends these on the FIRST authorisation, and never again.
    // Asking for them is what gets a display name at all — without the name
    // scope every Apple player would arrive called by their email prefix.
    p.addScope('email');
    p.addScope('name');
    return p;
  }
  throw new Error(`No such sign-in provider: ${id}`);
}

/** Errors that mean "they changed their mind", not "it broke". */
const CANCELLED = [
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/user-cancelled',
];

/** Errors that mean a popup could not be opened — worth trying the redirect. */
const NO_POPUP = [
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
];

export const wasCancelled = (err) => CANCELLED.includes(err?.code);

/**
 * Sign in with a provider.
 *
 * Resolves with the user, or with null when the person closed the window —
 * cancelling is not an error and must not paint one on the screen. Anything
 * else throws, and providerErrorMessage turns it into a sentence.
 *
 * A redirect never resolves at all: the page navigates away and comes back
 * signed in, which onAuthStateChanged picks up. Returning null there is
 * accurate — there is no user to hand back yet.
 */
export async function signInWithProvider(id, {
  popup = signInWithPopup, redirect = signInWithRedirect,
} = {}) {
  const provider = providerFor(id);
  try {
    const credential = await popup(auth, provider);
    return credential?.user || null;
  } catch (err) {
    if (wasCancelled(err)) return null;
    if (NO_POPUP.includes(err?.code)) {
      await redirect(auth, provider);
      return null;
    }
    throw err;
  }
}

/**
 * Pick up a sign-in that finished by redirect, so its failure has somewhere to
 * be shown. A successful one needs nothing from here — onAuthStateChanged has
 * already fired — but an error would otherwise vanish and the player would be
 * back at a login screen that never says why.
 */
export async function completeRedirectSignIn(get = getRedirectResult) {
  try {
    const credential = await get(auth);
    return { user: credential?.user || null, error: null };
  } catch (err) {
    return { user: null, error: err };
  }
}

/**
 * What went wrong, in a sentence.
 *
 * Setup problems say they are setup problems. The alternative — one "sign-in
 * failed" for everything — is what makes a provider that was never switched on
 * look like a bug in the game, which is exactly the confusion guest mode
 * already avoids by naming the console toggle.
 */
export function providerErrorMessage(err, id) {
  const name = providerName(id);
  switch (err?.code) {
    case 'auth/operation-not-allowed':
      return `${name} sign-in isn't switched on yet. Enable it in Firebase.`;
    case 'auth/unauthorized-domain':
      return "This site isn't on Firebase's authorised domains list yet.";
    case 'auth/account-exists-with-different-credential':
      // NOT offered as an automatic link. Linking silently would join two
      // accounts on the strength of a matching email, and the email is the one
      // thing an account is worth taking over for.
      return `You already have an account with that email. Sign in the way you did the first time.`;
    case 'auth/network-request-failed':
      return "Couldn't reach Firebase. Check your connection and try again.";
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in window. Allow pop-ups and try again.';
    case 'auth/invalid-credential':
      return `${name} refused that sign-in. Try again.`;
    default:
      return `Couldn't sign in with ${name}. Try again.`;
  }
}
