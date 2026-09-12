/**
 * gamePlayLog.js — record that a game was opened.
 *
 * ── WHY THIS HANGS OFF setActiveGame AND IS NOT ITS OWN CALL ────────────────
 *
 * Twenty-five screens call setActiveGame on mount, one per game, and they
 * already carry exactly the two things this needs: the game key and whether the
 * player is playing it or standing next to it. A separate logGamePlay() would
 * mean twenty-five more call sites to add and, far worse, a twenty-sixth screen
 * one day that calls one and not the other.
 *
 * That is not a hypothetical here. updateRaceBoosts in the Grand Prix physics
 * carries a comment about the same trap for the same reason: the tow is
 * invisible, so a screen that forgot the call looked completely normal and
 * simply raced wrong. A missing play count is worse, because it is invisible
 * even in principle — the panel would just quietly report that nobody plays
 * Craps.
 *
 * ── WHAT COUNTS AS ONE PLAY ─────────────────────────────────────────────────
 *
 * One VISIT to a game screen in a playing state. Not one round: Daily Racer
 * gives unlimited practice runs without ever leaving the screen, and there is
 * no honest way to count those from here without teaching this file about
 * fifteen games' internals.
 *
 * "Visit" is the honest unit and it is the one the question needs — "what is
 * the most frequently played game" is about how often people REACH FOR a game,
 * and reaching for it is the mount. It is stated on the panel so the number is
 * never read as something it is not.
 *
 * The dedupe below is what makes that true rather than aspirational: the effect
 * that calls setActiveGame re-runs whenever its dependencies change, several
 * times in some screens, and without it Blackjack would score a play every time
 * a player sat down or stood up.
 */
import { doc, setDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { isGuest } from '../social/guest';
import { todayDateStr } from '../golf/dailyGolf';
import { isPlayingStatus, playIdFor, COUNTABLE_GAMES } from './gamePlays';

const COL = 'gamePlays';

/** The game whose visit is already counted, until the screen is left. */
let counted = null;

/**
 * Note a play, if this is one.
 *
 * Never throws and never blocks: it is called from inside setActiveGame, which
 * every game screen awaits on mount, and a stats write that can fail a game
 * screen is a stats write that is not worth having.
 */
export async function noteGamePlay(uid, info) {
  const game = info?.game;
  if (!game || !isPlayingStatus(info?.status)) return;
  if (counted === game) return;
  /**
   * GUESTS ARE NOT COUNTED, for the same reason perfSamples excludes them:
   * an anonymous sign-in gets a FRESH uid every session, so each guest visit
   * would create a document that is never written to again — an unbounded
   * collection keyed by something meaningless. The panel says so, because a
   * number that quietly omits a category is worse than one that admits it.
   */
  // auth.currentUser rather than a passed-in profile: setActiveGame is only
  // ever called for the signed-in player, and isGuest reads the Firebase user
  // object, which a bare uid cannot answer for. Same call perfMonitor makes.
  if (!uid || isGuest(auth.currentUser)) return;
  if (!COUNTABLE_GAMES.includes(game)) return;

  counted = game;
  try {
    const day = todayDateStr();
    /**
     * ── increment(), AND THE READ THAT USED TO BE HERE IS WHY NOBODY BUT THE
     *    ADMIN WAS EVER COUNTED ─────────────────────────────────────────────
     *
     * "The most played isn't working, it keeps saying one person."
     *
     * It was right. One person was all it ever had. This did a getDoc first to
     * find the day's running total and wrote total + 1 — and gamePlays is
     * `allow read: if isAdminEmail()`, because a play log is not something one
     * player should be able to read about another. So for EVERY non-admin the
     * read threw permission-denied before the write was even attempted, the
     * catch below swallowed it, and no play was ever recorded. The only rows in
     * the collection belonged to the one account that could read it.
     *
     * An increment needs no read. The rule's bounds still hold — Firestore
     * resolves the transform before evaluating request.resource, so `n is int`
     * and `n <= 500` are checked against the value that will actually land, the
     * same way every coin payout in this app is validated.
     *
     * WHAT IS LOST, stated plainly: the client can no longer clamp itself to
     * MAX_PLAYS_PER_DAY, because it no longer knows the total. The
     * five-hundred-and-first visit to one game in one day is refused by the
     * rule instead of quietly held at the ceiling. That is the same outcome —
     * the row stops climbing — for a player nobody has ever come close to
     * being.
     */
    await setDoc(doc(db, COL, playIdFor(uid, day, game)), {
      uid,
      day,
      game,
      n: increment(1),
      at: serverTimestamp(),
    }, { merge: true });
  } catch {
    // Offline, or rules refused it. A play that was not recorded is not a
    // fault worth surfacing to a player mid-game, and certainly not one worth
    // putting in the error panel — that would turn a Firestore hiccup into a
    // line in the log every time somebody opened a game on a bad connection.
    counted = null;
  }
}

/** The screen was left; the next visit to the same game is a new play. */
export function endGamePlay() {
  counted = null;
}

/** Test seam — module state would otherwise leak between cases. */
export function _resetGamePlayLog() {
  counted = null;
}
