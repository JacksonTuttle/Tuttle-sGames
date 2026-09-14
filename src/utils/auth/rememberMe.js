/**
 * rememberMe.js — the "Remember me" box on the sign-in screen, and what it
 * actually controls.
 *
 * ── WHAT IT MEANS HERE ──────────────────────────────────────────────────────
 *
 * Firebase already keeps a sign-in across visits: its default persistence is
 * local storage, so a player who signed in last week is still signed in
 * today. Nothing on the screen said so, and nothing let anybody choose
 * otherwise — on a shared or borrowed phone there was no way to sign in for
 * one go. So the box is TICKED BY DEFAULT and ticked means what the app has
 * always done; unticking it switches the sign-in to SESSION persistence,
 * which ends when the browser is closed. That is the honest reading of the
 * label: the app forgets you when you leave.
 *
 * Ticked also remembers the address, so the email box is filled in next time.
 * The password is never stored — that is the browser's password manager's
 * job, and it does it better.
 *
 * ── PERSISTENCE IS SET BEFORE THE SIGN-IN, EVERY ROUTE ─────────────────────
 *
 * setPersistence only affects sign-ins that happen after it. The screen has
 * three ways in — email, Google, guest — and Google's button does its own
 * signing in, so the choice is applied when the screen loads and again
 * whenever the box is toggled, rather than inside one submit handler where
 * the other two routes would miss it.
 */
import { setPersistence, browserLocalPersistence, browserSessionPersistence } from 'firebase/auth';
import { auth } from '../../firebase';

const REMEMBER_KEY = 'tg.rememberMe';
const EMAIL_KEY = 'tg.rememberEmail';

/** What the box and the email field should start as. Ticked unless the
 *  player unticked it last time. */
export function loadRemember() {
  try {
    return {
      remember: localStorage.getItem(REMEMBER_KEY) !== '0',
      email: localStorage.getItem(EMAIL_KEY) || '',
    };
  } catch {
    return { remember: true, email: '' };
  }
}

/** Record the choice, and the address if it is to be remembered. Unticking
 *  clears a previously remembered address — "forget me" has to mean it. */
export function saveRemember(remember, email = '') {
  try {
    localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0');
    if (remember && email) localStorage.setItem(EMAIL_KEY, email);
    else localStorage.removeItem(EMAIL_KEY);
  } catch { /* private mode — the sign-in still works, it just is not remembered */ }
}

/**
 * Tell Firebase how long the NEXT sign-in should last. Never throws: a
 * persistence that cannot be set (an old WebView, storage blocked) must not
 * stop somebody signing in; they simply get Firebase's default.
 */
export async function applyPersistence(remember) {
  try {
    await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
    return true;
  } catch {
    return false;
  }
}
