/**
 * commitTurn.js — writing a turn to a shared room, and not losing it.
 *
 * ── WHY A RETRY, AND WHY ONLY HERE ──────────────────────────────────────────
 *
 * Most writes in this app are safe to drop. A friend nudge that fails is a
 * courtesy nobody notices; a stats increment that fails costs a number on a
 * profile page. There is a `catch` with a written-down reason on every one of
 * them, and that is the right treatment.
 *
 * A TURN IS NOT ONE OF THOSE. It is the only write in the app that several
 * people are waiting on, and it is the one write nobody can retry by hand:
 * there is no button for "commit that move again", because from the player's
 * side the move already happened — they watched the card leave their hand.
 *
 * The AI's turn is worse still, and it is where this came from. The host
 * commits it on the AI's behalf, so a failure there does not lose one player's
 * move — the AI never moves, and the game STOPS. Everybody sits watching a
 * turn that will never end, on a screen with nothing wrong with it.
 *
 * ── WHAT IT DOES AND DOES NOT PROMISE ───────────────────────────────────────
 *
 * Three attempts, backing off, then it gives up and SAYS SO. That is the whole
 * design. It fixes the realistic failure — a phone that dropped a packet in a
 * lift — and it does not pretend to fix a room somebody else has already
 * finished, or a permission that will be refused as firmly on the tenth try as
 * on the first.
 *
 * IT IS NOT IDEMPOTENT AND IT DOES NOT NEED TO BE. Every one of these writes
 * sets the whole `gameState` to a value computed from the state that was read;
 * writing it twice lands the same document twice. That is what makes a blind
 * retry safe here and unsafe for something like a coin increment.
 */

/** How long to wait before each retry. Two retries, then it is a real failure. */
export const RETRY_DELAYS_MS = [400, 1200];

/**
 * Run `write`, retrying a couple of times before giving up.
 *
 * @param write   () => Promise — the write itself; called again on failure
 * @param onFail  (error) => void — told once, only if every attempt failed
 * @param sleep   injected for tests, which must not wait 1.6 real seconds
 * @returns true if the write landed, false if it did not
 */
export async function commitWithRetry(write, { onFail, sleep = defaultSleep } = {}) {
  let lastError;
  // One attempt more than there are delays: the delays sit BETWEEN attempts.
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      await write();
      return true;
    } catch (e) {
      lastError = e;
      // Nothing after the final attempt — sleeping and then giving up is just
      // a slower failure.
      if (attempt < RETRY_DELAYS_MS.length) await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
  // ONLY ONCE, and only after everything has been tried. Telling somebody
  // about the first failed attempt of three would report a problem that fixed
  // itself half a second later.
  try { onFail?.(lastError); } catch { /* a failure handler that throws must not become the failure */ }
  return false;
}

const defaultSleep = (ms) => new Promise(resolve => { setTimeout(resolve, ms); });
