/**
 * firebase/auth, signed in as a fixed fake player.
 *
 * Screens read auth.currentUser to decide what to show; a null user sends most
 * of them to a sign-in redirect instead of the game.
 *
 * IT HAS TO EXPORT EVERYTHING THE APP IMPORTS, not just what it calls. Rollup
 * resolves named imports at build time, so one missing export fails the whole
 * build rather than the one screen that uses it — which is how the provider
 * sign-in helpers turned up here: the screenshot harness never rendered them,
 * and the e2e build, which is the real app, does.
 */
// emailVerified AND a creationTime well before the verification cutoff: the
// harness must land on the app, not on the confirm-your-email screen. Both are
// needed — see src/utils/auth/emailVerification.js.
const user = {
  uid: 'shot', displayName: 'You', email: 'you@example.com', isAnonymous: false,
  emailVerified: true,
  providerData: [{ providerId: 'password' }],
  metadata: { creationTime: 'Mon, 01 Jan 2024 00:00:00 GMT' },
  reload: () => Promise.resolve(),
};
// The sign-in screen is the one page that needs NOBODY signed in: it watches
// onAuthStateChanged and sends a signed-in visitor straight to /home, so with
// the fixed user above it could never be photographed — every shot of "/"
// was the home page. A route carrying `signedout` (e.g. `/?signedout=1`)
// reports no user instead. Read from the hash because the app is a
// HashRouter and the harness puts the route there.
const signedOut = () => /signedout/i.test(globalThis.location?.hash || '');
const who = () => (signedOut() ? null : user);
export const getAuth = () => ({ currentUser: who(), onAuthStateChanged: (cb) => { cb(who()); return () => {}; } });
export const onAuthStateChanged = (_a, cb) => { cb?.(who()); return () => {}; };
export const signInAnonymously = () => Promise.resolve({ user });
export const signOut = () => Promise.resolve();
export const GoogleAuthProvider = class {};
export const signInWithPopup = () => Promise.resolve({ user });
export const signInWithEmailAndPassword = () => Promise.resolve({ user });
export const createUserWithEmailAndPassword = () => Promise.resolve({ user });
export const updateProfile = () => Promise.resolve();
export const sendPasswordResetEmail = () => Promise.resolve();
export const confirmPasswordReset = () => Promise.resolve();
export const verifyPasswordResetCode = () => Promise.resolve('you@example.com');

// ── The provider sign-in path (src/utils/social/authProviders.js) ───────────
export const OAuthProvider = class { constructor(id) { this.providerId = id; } };
export const EmailAuthProvider = class {
  static credential(email, password) { return { email, password }; }
};
export const signInWithRedirect = () => Promise.resolve();
export const getRedirectResult = () => Promise.resolve(null);
export const fetchSignInMethodsForEmail = () => Promise.resolve([]);
export const reauthenticateWithCredential = () => Promise.resolve({ user });
export const updatePassword = () => Promise.resolve();

// ── Account deletion (src/utils/account/deleteAccount.js) ───────────────────
// Inert, like every other write in this harness. It exists because Rollup
// resolves named imports at build time: one missing export fails the whole
// build, not the one screen that would have called it.
export const deleteUser = () => Promise.resolve();
export const reauthenticateWithPopup = () => Promise.resolve({ user });
export const sendEmailVerification = () => Promise.resolve();

// Persistence: the sign-in screen sets it on load and on the Remember Me
// toggle (utils/auth/rememberMe.js). Inert here, like everything else.
export const setPersistence = () => Promise.resolve();
export const browserLocalPersistence = { type: 'LOCAL' };
export const browserSessionPersistence = { type: 'SESSION' };
