/**
 * lobbyReady.js — who a lobby is still waiting on, said in words.
 *
 * "Five Crowns, Golf the card game, and racing should all have the similar
 * look / ready-up system like how it is in Word Hunt."
 *
 * All three already had the system — a `ready` map every member may write
 * their own entry into, and a Start button gated on it. What they had instead
 * of Word Hunt's "Waiting on 3 of 3" was one sentence, identical in all three
 * files: "Waiting for all players to ready up...".
 *
 * ── WHY THAT SENTENCE IS THE PROBLEM, NOT THE WORDING ──────────────────────
 *
 * It is the same line whether you are waiting on one person or five, and it
 * never says who. In a lobby of two that makes it unanswerable: the host can
 * see somebody is not ready and has no idea whether to wait, chase them, or
 * assume the game is broken. The roster above it knows the answer, and the
 * line directly under the roster does not use it.
 *
 * So: one person gets NAMED, and more than one gets counted. Naming a single
 * straggler is the whole value — "Waiting on Brayden" is something a host can
 * act on, and it is the overwhelmingly common case in a family's lobby.
 *
 * Pure, and shared by all three screens, so the three cannot drift into three
 * slightly different sentences the way the ready visuals did.
 */
import { shortName } from '../format';

/**
 * The players still to ready up, in roster order.
 *
 * `ready` is the room's map; anything other than a literal true is "not
 * ready", because an absent key and a `false` mean the same thing to a player
 * looking at the screen.
 */
export function waitingOn(players = [], ready = {}) {
  return (players || []).filter(p => p && ready[p.uid] !== true);
}

/**
 * Is the room ready to start?
 *
 * ── THE HOST COUNTS, AND THAT IS THE WHOLE CHANGE ───────────────────────────
 *
 * The three card/racing lobbies asked `nonHostPlayers.every(...)` — the host
 * was exempt because pressing Start WAS their ready. Reported as "for the
 * racing, five crowns and golf there is no ready up system even for the
 * host", which is the same complaint from the other end: the one person whose
 * state the roster could not show was the one deciding when to go.
 *
 * So every human in the room readies up, the host included, exactly as Word
 * Hunt has always done it (allReady in wordHuntRoom.js is the same predicate;
 * this is its home for the games that do not want the Word Hunt bundle).
 *
 * An EMPTY room is not ready — `every` on an empty list is true, and a lobby
 * with nobody in it would otherwise report itself good to go.
 */
export function everyoneReady(players = [], ready = {}) {
  const list = players || [];
  return list.length > 0 && list.every(p => p && ready[p.uid] === true);
}

/**
 * The sentence under the roster, or null when nobody is being waited on.
 *
 * Null rather than an empty string so the caller renders nothing at all: an
 * empty info box on a lobby that is ready to go is a gap where a message used
 * to be, and it reads as something having failed to load.
 */
export function waitingLabel(players = [], ready = {}) {
  const left = waitingOn(players, ready);
  if (!left.length) return null;
  if (left.length === 1) {
    return `Waiting on ${shortName(left[0].name || 'one player')} to ready up…`;
  }
  return `Waiting on ${left.length} of ${players.length} to ready up…`;
}
