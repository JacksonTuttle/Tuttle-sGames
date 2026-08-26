/**
 * firebase/auth, signed in as a fixed fake player.
 *
 * Screens read auth.currentUser to decide what to show; a null user sends most
 * of them to a sign-in redirect instead of the game.
 */
const user = { uid: 'shot', displayName: 'You', email: 'you@example.com', isAnonymous: false };
export const getAuth = () => ({ currentUser: user, onAuthStateChanged: (cb) => { cb(user); return () => {}; } });
export const onAuthStateChanged = (_a, cb) => { cb?.(user); return () => {}; };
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
