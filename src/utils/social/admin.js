/**
 * admin.js — Admin-only game-availability controls + role-based access.
 *
 * Roles (stored in appConfig/roles.betaEmails):
 *   normal — default, sees 'enabled' games only
 *   beta   — email is in betaEmails list; also sees 'test-admin' games
 *   admin  — email in ADMIN_EMAILS; sees everything
 *
 * Game statuses (appConfig/games):
 *   enabled     — everyone can see & play
 *   test-all    — everyone can see & play, with a "Test Mode" note shown to all
 *   test-admin  — hidden from normal users; beta + admin can see it
 *   disabled    — hidden from everyone except admin
 */
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../../firebase';

// ONE ADDRESS. 'admin@gmail.com' used to sit alongside this one, here and in
// firestore.rules, and it was a placeholder nobody in this family owns — an
// UNCLAIMED account that would have made an admin of whoever registered it
// first. The rule is the control (this list is advice, as always), but a stale
// list here would put the badge and the admin screens in front of them too.
export const ADMIN_EMAILS = ['jacksontuttlemail@gmail.com'];
export const FOUNDER_EMAIL = 'jacksontuttlemail@gmail.com';

export function isFounder(user) {
  return !!user && user.email === FOUNDER_EMAIL;
}

/** Stamp founder:true on the founder's own users doc so every screen that
 *  resolves profiles from users/{uid} can render the Founder badge. */
export async function syncFounderFlag(user) {
  if (!isFounder(user)) return;
  try { await setDoc(doc(db, 'users', user.uid), { founder: true }, { merge: true }); } catch {
    // the founder badge re-syncs on the next sign-in
  }
}

/** Admin: overwrite another user's display name. `adminRenamed` stops the
 *  friends-page auth-name auto-sync from reverting it. Requires the
 *  admin-update clause on users/{uid} in the Firestore rules. */
export async function adminSetUserName(uid, displayName) {
  await setDoc(doc(db, 'users', uid), { displayName, adminRenamed: true }, { merge: true });
}

export const GAME_STATUSES = ['enabled', 'test-all', 'test-admin', 'disabled'];

/**
 * ── EVERY GAME THE ADMIN CAN TOGGLE, AND THE ONLY LIST OF THEM ──────────────
 *
 * THIS LIVED IN SettingsPage AND TURTLE WARFARE WAS NOT ON IT. Everything else
 * about Warfare was wired: its route sits behind a GameGate, the Games page
 * reads its status and hides the card, DEFAULT_STATUS starts it at
 * 'test-admin'. The one missing piece was a row of buttons — so the game was
 * held at whatever appConfig happened to say and there was no way in the app
 * to change it. A gate with no switch is worse than no gate: it is a game
 * nobody can turn on, and nothing anywhere reports it.
 *
 * It is here rather than in the screen because a screen is the wrong home for
 * a fact three other files depend on, and because a test can reach it here —
 * see adminGames, which reads the GameGate routes out of App.jsx and the
 * statusFor calls out of GamesPage and insists every one of them has a row.
 * That is the guard the next game needs; remembering is what failed this time.
 *
 * THE LABELS ARE THE ADMIN'S, not gameLabel's, and deliberately. "Golf" is two
 * different games here — a card game and a course — and the person deciding
 * which one to disable is the one person who has to be able to tell them
 * apart.
 */
export const ADMIN_GAMES = [
  { key: 'golf', label: 'Golf (Cards)' },
  { key: 'fivecrowns', label: 'Five Crowns' },
  { key: 'blackjack', label: 'Blackjack' },
  { key: 'craps', label: 'Craps' },
  { key: 'turtleTycoon', label: 'Turtle Traveler Tycoon' },
  { key: 'turtleWarfare', label: 'Turtle Warfare' },
  { key: 'roulette', label: 'Roulette' },
  { key: 'slots', label: 'Tuttle Slot Time' },
  { key: 'dailyGolf', label: 'Golf (Daily + Weekly)' },
  { key: 'dailyRacer', label: 'Daily Racer' },
  { key: 'dailyWordHunt', label: 'Word Hunt' },
  { key: 'grandPrix', label: 'Grand Prix' },
];

/** Just the keys, for the places that only need to know what is toggleable. */
export const ADMIN_GAME_KEYS = ADMIN_GAMES.map(g => g.key);

// Hidden from normal users (non-beta, non-admin)
export const HIDDEN_FOR_NON_ADMIN = ['test-admin', 'disabled'];
// Hidden even from beta users
export const HIDDEN_FOR_BETA = ['disabled'];

const DEFAULT_STATUS = { blackjack: 'test-admin', dailyGolf: 'test-admin', dailyRacer: 'test-admin', craps: 'test-admin', grandPrix: 'test-admin', roulette: 'test-admin', slots: 'test-admin', dailyWordHunt: 'test-admin', turtleTycoon: 'test-admin', turtleWarfare: 'test-admin' };

const VIEW_AS_PLAYER_KEY = 'viewAsPlayer';

/**
 * "View as player" — an admin previewing the app the way everyone else sees
 * it: no admin badges, no admin sections, no test-mode games, no reset
 * buttons.
 *
 * Implemented by overriding isAdmin() itself rather than threading a flag
 * through the thirteen places that ask. A screen that checks isAdmin gets
 * the preview for free, and one added later can't forget to honour it.
 *
 * Persisted, so a reload doesn't silently hand admin powers back — the whole
 * point is to forget you have them for a while. The Settings toggle is the
 * one thing that stays visible either way (it asks isRealAdmin), so there's
 * always a way back out.
 *
 * This is a VIEW, not a permission drop: the security rules still recognise
 * the account by email, so anything typed into a console would still be
 * allowed. It shows what a player sees; it doesn't make you one.
 */
export function isViewingAsPlayer() {
  try { return localStorage.getItem(VIEW_AS_PLAYER_KEY) === '1'; } catch { return false; }
}

export function setViewingAsPlayer(on) {
  try {
    if (on) localStorage.setItem(VIEW_AS_PLAYER_KEY, '1');
    else localStorage.removeItem(VIEW_AS_PLAYER_KEY);
  } catch { /* best-effort — preview just won't survive a reload */ }
}

/** Genuinely an admin, ignoring the preview toggle. Use this ONLY for the
 *  toggle itself; everything else should ask isAdmin so it previews. */
export function isRealAdmin(user) {
  return !!user && ADMIN_EMAILS.includes(user.email);
}

export function isAdmin(user) {
  return isRealAdmin(user) && !isViewingAsPlayer();
}

/** Returns true if the given email is in the beta list. Call with the list from useBetaEmails. */
export function isBetaEmail(email, betaEmails) {
  return Array.isArray(betaEmails) && betaEmails.includes(email);
}

/**
 * Streams the per-game status doc, defaulting any missing game to 'enabled'.
 *
 * ── AN ERROR NEVER TAKES BACK AN ANSWER THAT ALREADY ARRIVED ────────────────
 *
 * Both of these listeners used to answer a failed read by calling back with
 * the built-in fallback, and that is a worse thing than it looks. The
 * fallbacks are RESTRICTIVE — DEFAULT_STATUS is 'test-admin' for every game
 * that has an entry, and the beta list falls back to empty — so "we could not
 * read this" and "you are not allowed in here" arrived at every caller as the
 * same value.
 *
 * A player reported being thrown out of Word Hunt fifteen seconds into a
 * round, back to the home page, having done nothing. This is how: one dropped
 * listener — a phone walking out of wifi is enough — and GameGate was told the
 * game had become admin-only, so it navigated away and the round went with it.
 *
 * So a fallback is only ever sent when nothing has been delivered yet. Once a
 * real answer has arrived, a later error leaves it standing: the connection
 * being unavailable is not news about what the game's status is, and the
 * listener will deliver again when it recovers. Cold-start is unchanged — a
 * caller who has never had an answer still gets the conservative one rather
 * than being left with nothing to render.
 */
export function listenGameStatus(callback) {
  let answered = false;
  return onSnapshot(
    doc(db, 'appConfig', 'games'),
    snap => {
      answered = true;
      callback({ ...DEFAULT_STATUS, ...(snap.exists() ? snap.data() : {}) });
    },
    () => { if (!answered) callback({ ...DEFAULT_STATUS }); }
  );
}

export async function setGameStatus(game, status) {
  await setDoc(doc(db, 'appConfig', 'games'), { [game]: status }, { merge: true });
}

/** Streams the beta-user email list from Firestore. Same rule as above: a
 *  failed read does not retract a list that already arrived, because an empty
 *  beta list is the restrictive answer and a dropped connection is not a
 *  reason to stop being a beta tester. */
export function listenBetaEmails(callback) {
  let answered = false;
  return onSnapshot(
    doc(db, 'appConfig', 'roles'),
    snap => {
      answered = true;
      callback(snap.exists() ? (snap.data().betaEmails || []) : []);
    },
    () => { if (!answered) callback([]); }
  );
}

/** Admin: overwrite the full beta email list. */
export async function setBetaEmails(emails) {
  await setDoc(doc(db, 'appConfig', 'roles'), { betaEmails: emails }, { merge: true });
}

/** Status for a single game, defaulting to 'enabled' if not set. */
export function statusFor(gameStatus, game) {
  return gameStatus?.[game] || 'enabled';
}
