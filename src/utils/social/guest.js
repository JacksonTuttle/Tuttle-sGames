/**
 * guest.js — guest mode: playing without an account.
 *
 * A guest is a Firebase *anonymous* auth user, not a separate identity
 * system. That matters because everything multiplayer is keyed on
 * `request.auth.uid` — rooms, presence, lobby seats. Inventing a fake
 * client-side identity would have meant a guest couldn't sit at a table at
 * all, so guests get a real uid that simply carries no account behind it.
 *
 * What a guest may do lives in ONE table below. Every screen asks this
 * module rather than testing `isAnonymous` inline, so the answer can't drift
 * between the games list, the route guard and the thing being guarded.
 *
 * The intent: a guest can taste the app — card games against AI or by
 * joining a friend, Grand Prix the same way — while everything that
 * accumulates (coins, stats, friends, daily standings) needs an account.
 * That split is deliberate: it's what gives someone a reason to sign up.
 *
 * SERVER-SIDE ENFORCEMENT IS SEPARATE. These checks shape the UI and stop
 * the ordinary paths, but a determined guest with a console could still
 * attempt a write. The matching restrictions in firestore.rules are what
 * actually enforce this, and they only take effect once those rules are
 * deployed.
 */
import { signInAnonymously, updateProfile } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from '../../firebase';

/** True when this session is a guest rather than a real account. */
export function isGuest(user = auth?.currentUser) {
  return !!user?.isAnonymous;
}

/**
 * Every capability a guest is denied, with the sales pitch for each.
 *
 * `reason` is shown to the guest verbatim when they hit the wall, so each
 * one names what they'd get by signing up rather than just refusing. The
 * key is what code asks for: `can('hostRoom')`.
 */
export const GUEST_LIMITS = {
  hostRoom: {
    title: 'Create an account to host',
    reason: 'Guests can join a game a friend hosts, but hosting is for members. Create a free account to start your own table.',
  },
  casino: {
    title: 'Create an account to play the casino',
    reason: 'Blackjack, Craps, Roulette and Slots all run on coins, and guests don\'t have a coin balance. Create a free account and start with 100 coins.',
  },
  daily: {
    title: 'Create an account to play the dailies',
    reason: "Daily Golf, the Weekly course, Daily Time Trial and Word Hunt's daily board all post to global leaderboards, which need an account to keep your scores. Golf's Play for Fun and Word Hunt's Play for Fun are open to everyone.",
  },
  idle: {
    title: 'Create an account to raise a turtle',
    reason: 'Turtle Traveler Tycoon and Turtle Warfare run for days at a time: your turtle keeps travelling and your base keeps mining while the app is shut, and there has to be an account to come back to. Create a free one and start hatching.',
  },
  friends: {
    title: 'Create an account to add friends',
    reason: 'Friends, invites and messages are tied to an account. Create a free one to add people and challenge them directly.',
  },
  shop: {
    title: 'Create an account to visit the shop',
    reason: 'The shop runs on coins, and guests don\'t have a coin balance. Create a free account to earn coins and spend them on looks, tags and loot boxes.',
  },
  shopBuy: {
    title: 'Create an account to shop',
    reason: 'Coins need an account. Create a free one to start earning and spend them here.',
  },
  leaderboards: {
    title: 'Create an account to see the leaderboards',
    reason: 'The daily boards rank members by their scores. Create a free account to post yours and see where you stand.',
  },
  earnCoins: {
    title: 'Create an account to earn coins',
    reason: 'Guest games don\'t pay out. Create a free account and every win starts counting.',
  },
  challenges: {
    title: 'Create an account to take on challenges',
    reason: 'Tuttle\'s Challenges pay loot boxes, and the progress they track is saved to your account. Create a free one and today\'s three are yours.',
  },
  account: {
    title: 'Create an account to have a profile',
    reason: 'A guest session is temporary: its name is made up, nothing in it is saved, and it ends when you sign out. There is no profile to edit and no account to delete. Create a free one to choose your name and photo.',
  },
  stats: {
    title: 'Create an account to track your record',
    reason: 'Wins, streaks and stats are saved to your account. Create a free one and your results start counting from your next game.',
  },
};

/**
 * Games a guest can't open at all. Card games and Grand Prix are absent
 * deliberately — those are the taste of the app guests are meant to get.
 *
 * Word Hunt is absent for a narrower reason: its Play for Fun mode records
 * nothing, ranks nothing and pays nothing, so there is no account for it to
 * need. A guest opens the game and gets that mode; the daily board inside it
 * is still gated on `can('daily')` like every other leaderboard game.
 */
export const GUEST_BLOCKED_GAMES = [
  'blackjack', 'craps', 'roulette', 'slots',
  'dailyGolf', 'dailyRacer',
];

/** Which limit a blocked game trips, for the right upsell copy. */
export function limitForGame(game) {
  if (!GUEST_BLOCKED_GAMES.includes(game)) return null;
  return ['dailyGolf', 'dailyRacer'].includes(game) ? 'daily' : 'casino';
}

/**
 * The one question the rest of the app asks.
 *
 * Signed-in users can do everything, so this is only ever restrictive for a
 * guest — callers don't need to check `isGuest` first.
 */
export function can(capability, user = auth?.currentUser) {
  if (!isGuest(user)) return true;
  return !(capability in GUEST_LIMITS);
}

/** The upsell copy for a capability, or null if it isn't a guest limit. */
export function limitCopy(capability) {
  return GUEST_LIMITS[capability] || null;
}

/**
 * A friendly, unmistakably-temporary name, so lobbies read "Guest 4821"
 * rather than an empty seat. Not unique by construction — it's a display
 * label, and the uid is what anything real is keyed on.
 */
export function randomGuestName() {
  return `Guest ${1000 + Math.floor(Math.random() * 9000)}`;
}

/**
 * Starts a guest session.
 *
 * Anonymous sign-in has to be enabled in the Firebase console (Authentication
 * → Sign-in method → Anonymous). If it isn't, Firebase answers
 * `auth/operation-not-allowed`, which is surfaced as its own error code so
 * the caller can say "guest mode isn't switched on yet" rather than showing
 * a generic failure.
 */
export async function signInAsGuest() {
  const cred = await signInAnonymously(auth);
  // Best-effort: a nameless guest still plays fine, it just reads worse.
  try { await updateProfile(cred.user, { displayName: randomGuestName() }); } catch { /* keep going */ }
  return cred.user;
}

/**
 * The hand-off from a guest session to the sign-up form.
 *
 * GuestUpsell signs the guest out (Firebase will not create an email account
 * over an anonymous session) and navigates to /create-account. Those two
 * race: ProtectedRoute answers the sign-out with <Navigate to="/" replace/>,
 * an urgent update, while React Router runs the navigation as a transition -
 * so a task's difference decided whether the guest landed on the form they
 * asked for or on the sign-in page, and in a headless walk-through it went
 * both ways. The marker is what makes the race harmless: whichever side
 * wins, ProtectedRoute sends a signed-out session carrying it to
 * /create-account, and the form clears it on mount. sessionStorage, so it
 * dies with the tab and can never redirect a later, unrelated sign-out.
 */
const SIGNUP_KEY = 'tg:guestSignup';
export function markGuestSignup() {
  try { sessionStorage.setItem(SIGNUP_KEY, '1'); } catch { /* private mode: the navigate still runs */ }
}
export function guestSignupPending() {
  try { return sessionStorage.getItem(SIGNUP_KEY) === '1'; } catch { return false; }
}
export function clearGuestSignup() {
  try { sessionStorage.removeItem(SIGNUP_KEY); } catch { /* nothing to clear */ }
}

/** True when a failed guest sign-in was "the provider is switched off". */
export function isGuestModeDisabled(error) {
  return error?.code === 'auth/operation-not-allowed';
}

/**
 * Stamps `guest: true` on a guest's own profile doc.
 *
 * Guests appear in lobbies like anyone else, so other players' screens need
 * some way to know not to treat them as an addable person. A session's own
 * anonymity is readable from its token, but NOBODY ELSE can see that —
 * neither another player's client nor a security rule inspecting a request
 * aimed at that player. The flag is what makes "is that player a guest?"
 * answerable from the outside.
 *
 * Mirrors syncFounderFlag: called on every auth state change, cheap when
 * already set, and best-effort because a missed stamp only costs a stale
 * button, never correctness — sendFriendRequest re-checks before writing.
 *
 * The rules let a guest set this to true and never back to false, so it
 * can't be cleared from a console to pose as a member.
 */
export async function syncGuestFlag(user) {
  if (!isGuest(user)) return;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists() && snap.data().guest === true) return;   // already stamped
    await setDoc(ref, { guest: true }, { merge: true });
  } catch { /* best-effort — retried on next app start */ }
}

/** Reads whether some OTHER user is a guest, from their profile doc. */
export function isGuestProfile(userDoc) {
  return userDoc?.guest === true;
}
