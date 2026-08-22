/**
 * tourSeen.js — has this player already been shown a game's walkthrough?
 *
 * One record per game per player. A walkthrough opens BY ITSELF the first time
 * somebody starts a game fresh, and this is the thing that stops it opening a
 * second time — which is the difference between a tutorial and an ambush.
 *
 * MARKED WHEN IT OPENS, NOT WHEN IT FINISHES. Callers do that, and it matters:
 * marking on the way out would mean anybody who closed the app thirty seconds
 * in, or was interrupted, or lost signal, gets the whole thing again next time.
 * That is how people learn where the Skip button is rather than read anything.
 *
 * PER DEVICE, in localStorage, and that is right rather than merely cheap: the
 * auto-open only ever fires for a player with NOTHING STARTED, so somebody who
 * already has a turtle or a base will not see it on a new device either way.
 *
 * The `game` key is part of the storage key, so the turtle's record and
 * Warfare's are separate — and 'tt' is the turtle's, unchanged from when this
 * lived in turtleTutorial.js, so nobody who has already seen that one gets it
 * again.
 */

const KEY = (game, uid) => `${game}.tour.${uid}`;

/**
 * Any storage failure reads as "yes, already shown".
 *
 * Deliberately that way round: the cost of being wrong here is one missed
 * tutorial, and the cost of being wrong the other way is a five-minute
 * tutorial that cannot be got rid of — private browsing, a full disk and an
 * embedded browser all land here.
 */
export function tourShown(game, uid) {
  try { return window.localStorage.getItem(KEY(game, uid)) === '1'; }
  catch { return true; }
}

export function markTourShown(game, uid) {
  try { window.localStorage.setItem(KEY(game, uid), '1'); } catch { /* see above */ }
}
