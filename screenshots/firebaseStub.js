/**
 * A Firebase that is not there.
 *
 * The harness renders game screens, and several of them import `db` or `auth`
 * at module scope even when the part being photographed never reads a document.
 * Aliased in vite.shots.config.js so the real SDK is never initialised: no
 * network, no auth, no chance of a screenshot run touching live data.
 *
 * Everything returns something inert rather than throwing, because a component
 * that calls onSnapshot on mount should get a no-op unsubscribe, not a crash.
 */
const noop = () => {};
export const db = {};
export const auth = { currentUser: { uid: 'shot', displayName: 'Player' }, onAuthStateChanged: () => noop };
export const app = {};   // exported by src/firebase.js for getFunctions(app)
export default { db, auth, app };
