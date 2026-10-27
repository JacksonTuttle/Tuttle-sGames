/**
 * moveWrite.js — a move the database refused must not disappear in silence.
 *
 * ── THE FAULT THIS IS FOR ───────────────────────────────────────────────────
 *
 * From the error log: "Missing or insufficient permissions.", `where: promise`,
 * route `/golf/game/:id`, build 2.141.0.0, 04:15 UTC — a late-night game. The
 * whole stack was inside Firebase's own RPC code (the frame that BUILDS the
 * FirestoreError), because the rejection crossed an async boundary with nothing
 * holding it, so not one frame named this app. A report that says a permission
 * was refused somewhere on the golf screen, and nothing else.
 *
 * It got there because every move handler on both card screens was written
 *
 *     const handleDrawDeck = useCallback(async () => { ... await updateDoc(...) })
 *
 * and hung off `onClick`. React calls it, gets a promise back and drops it, so
 * a refusal goes straight to `window.onunhandledrejection`. Three things were
 * wrong with that at once:
 *
 *   - THE PLAYER WAS TOLD NOTHING. They tapped a card, the card did not move,
 *     and the screen carried on as if they had not tapped at all. This is the
 *     same hole PayoutRefused closed in the casino — "the machine said +400 and
 *     the balance did not move, and there was no way to find out why".
 *   - THE LOG LEARNED NOTHING. No `where` that names a screen, no action, no
 *     stack. One line that proves something broke.
 *   - AND IT WAS RETRIED. commitWithRetry's callers aside, a bare `updateDoc`
 *     is one attempt; but where a retry WAS used it spent 1.6 seconds on a
 *     verdict. See isRefusal in commitTurn.js.
 *
 * ── WHY A MOVE IS REFUSED AT ALL, WHICH IS NOT A BUG ────────────────────────
 *
 * The rules let a non-host write `gameState` only while `currentPlayerUid` is
 * them (cardMemberOk in firestore.rules). That is the control that stops a
 * player rewriting the deck on somebody else's turn, and it is measured
 * against the document as the SERVER holds it — not against the snapshot the
 * phone is looking at.
 *
 * So there is an honest race, and it is the one this family hits: a player
 * stalls, the host's AFK timer converts their seat to AI, the AI's turn
 * commits and the turn moves on — all before their phone has been told any of
 * it. They tap. `isMyTurn` is true on their screen and false in the database,
 * and the write is refused exactly as designed.
 *
 * Nothing here tries to prevent that; it cannot be prevented from the losing
 * side of a race. What it does is make the outcome legible: the player is told
 * the game had already moved on (the incoming snapshot then corrects the board
 * under them, which otherwise looks like the app undoing their move), and the
 * log gets a line that names the game and the action instead of a bare
 * "Missing or insufficient permissions."
 *
 * ── THE ACTION NAMES ARE A FIXED SET, ON PURPOSE ────────────────────────────
 *
 * errorLog groups on a fingerprint of the message, so anything variable in
 * here — a room code, a card, a uid — would make every refused tap a new fault
 * document. `action` is one of a handful of literals written at the call
 * sites, which is what lets the log say WHICH tap without turning one fault
 * into hundreds. Same rule, same reason, as likelyCause in gamblingLedger.js.
 */
import { commitWithRetry, isRefusal } from './commitTurn';
import { logClientError } from '../errorLog';

/** What the player is told when the rules refused it — i.e. the board they
 *  were looking at is behind the one the database holds. */
export const REFUSED_MSG = 'That move didn’t go through — the game had already moved on';

/** And when it simply never landed. Worth separating: one of these is fixed by
 *  waiting a second and the other is fixed by a better connection. */
export const DROPPED_MSG = 'That move didn’t save — check your connection';

/**
 * Send one player move, and say so if it does not land.
 *
 * @param game   'golf' | 'fivecrowns' — which screen, for the log line
 * @param action a short literal naming the tap ('draw', 'take discard', ...)
 * @param write  () => Promise — the updateDoc/transaction itself
 * @param onFail (message, refused) => void — told once, only on failure
 * @returns true if the write landed
 */
export function sendMove({ game, action, write, onFail }) {
  return commitWithRetry(write, {
    onFail: (error) => {
      const refused = isRefusal(error);
      logClientError({
        error: new Error(`${game} ${action} ${refused ? 'refused' : 'failed'}`
          + `: ${error?.message || error}`),
        // Sixteen characters is errorLog's ceiling for this field, and
        // 'card-move' says both halves of what is wanted: a move, on one of
        // the two card games, as opposed to the anonymous 'promise'.
        where: 'card-move',
      });
      // AFTER the log line, deliberately. onFail paints a toast, and a toast
      // that throws must not take the report with it — commitWithRetry already
      // guards this whole callback (see its own `try { onFail?.(...) }`), so
      // putting the screen first would lose the only durable record.
      onFail?.(refused ? REFUSED_MSG : DROPPED_MSG, refused);
    },
  });
}
