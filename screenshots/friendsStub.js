/**
 * friendsStub.js — a friends list to photograph.
 *
 * ── WHY THIS SCREEN IS NOW IN THE SET ───────────────────────────────────────
 *
 * Friends shipped unstyled and stayed that way for a release. The shared UI
 * primitives it draws itself with — .golf-player-item, .golf-btn, .golf-info —
 * live in Golf.css, which after the bundle split only arrived with a game
 * chunk. Open the app, tap Friends, and the rows were a vertical stack of bare
 * text with profile photos at full screen width.
 *
 * Nothing in the suite could see it. jsdom loads no stylesheets, so every test
 * passed; and every screenshot was of a game, and games import Golf.css
 * themselves, so every picture looked right. The one screen that was broken was
 * the one nothing pointed a camera at.
 *
 * So it has a camera pointed at it now — but be clear about what that is worth,
 * because it was nearly written down wrong: THIS HARNESS COULD NOT HAVE CAUGHT
 * THAT BUG AND CANNOT CATCH THE NEXT ONE LIKE IT. It has its own entry point
 * and imports every scene eagerly, so all the CSS is always in its bundle no
 * matter what the real app's entry does. Shooting this screen with the fix
 * deliberately removed produces a byte-identical picture; that was tried.
 *
 * What guards the loading is scripts/ship.mjs, which now reads the built
 * stylesheet itself. What this screen guards is everything else — the rows, the
 * avatars, the spacing — which is worth a camera on its own account, since this
 * is a main screen and it had never had one.
 *
 * Everything here is inert: the listeners fire once and nothing writes.
 */
const now = Date.now();

const PROFILES = [
  { uid: 'f1', displayName: 'Brayden Alcott', photoURL: null, lastSeen: now - 21 * 60000, activeGame: null },
  { uid: 'f2', displayName: 'Alex Bunting', photoURL: null, lastSeen: now - 59 * 60000, activeGame: null },
  { uid: 'f3', displayName: 'Rhyann Oakes', photoURL: null, lastSeen: now - 30 * 1000, activeGame: 'blackjack' },
  { uid: 'f4', displayName: 'Cory Nunes', photoURL: null, lastSeen: now - 4 * 3600000, activeGame: null },
];

const once = (value) => (_a, cb) => {
  const fn = typeof cb === 'function' ? cb : _a;
  setTimeout(() => fn(value), 0);
  return () => {};
};

export const fetchOrCreateFriendCode = async () => 'TQSMEP';
export const findUidByFriendCode = async () => null;
export const sendFriendRequest = async () => {};
export const cancelFriendRequest = async () => {};
export const respondToFriendRequest = async () => {};
export const removeFriend = async () => {};
export const dismissGameInvite = async () => {};
export const syncFriendUids = async () => {};

export const listenFriendUids = once(PROFILES.map(p => p.uid));
export const listenIncomingRequests = once([]);
export const listenOutgoingRequests = once([]);
export const listenGameInvites = once([]);
export const listenUserProfiles = (_uids, cb) => { setTimeout(() => cb(PROFILES), 0); return () => {}; };
export const fetchUserProfiles = async () => PROFILES;
export const fetchFriendUids = async () => PROFILES.map(p => p.uid);
export const setActiveGame = () => {};
export const clearActiveGame = () => {};
