/**
 * useEngineSound.js — the engine runs while the car is racing, and never after.
 *
 * ── WHY A HOOK AND NOT THREE COPIES OF AN EFFECT ────────────────────────────
 *
 * Three screens drive a car: Daily Racer, Grand Prix against the AI, and Grand
 * Prix against people. The engine's lifecycle rule is identical in all three
 * and it is not the one-line rule it looks like, so the first version of this
 * change pasted the same effect and the same twenty-line comment into each —
 * and the file-size gate caught DailyRacerGame going over its ceiling, which
 * was the honest signal that the duplication was the problem rather than the
 * ceiling.
 *
 * ── THE RULE, AND WHY IT IS NOT OBVIOUS ─────────────────────────────────────
 *
 * The engine is the first CONTINUOUS sound this app has. Every other one is a
 * one-shot that ends by itself, so nothing else here has ever had to be turned
 * off. This does, in three separate situations that are easy to handle in one
 * and forget in the others:
 *
 *   - the run ends — otherwise it idles on through the results screen, the
 *     crash overlay, and anything else that is not driving;
 *   - the screen is left mid-race, by quitting, the back gesture or a route
 *     change — a global audio node that outlives its screen is an engine note
 *     playing on the home page;
 *   - a NEW run starts on the same screen, which is the ordinary case in Daily
 *     Racer, where practice runs are unlimited.
 *
 * One effect covers all three, because React runs the previous cleanup before
 * the next body: false→true stops (a no-op) and then starts, true→false stops
 * twice, unmount stops once.
 */
import { useEffect } from 'react';
import { startEngineSound, stopEngineSound } from '../utils/engineSound';

/**
 * @param {boolean} racing — true exactly while the player's car is under way.
 */
export function useEngineSound(racing) {
  useEffect(() => {
    /**
     * NO EXPLICIT STOP ON THE WAY OUT OF A RUN, DELIBERATELY.
     *
     * It is the obvious line to write here and it was written, and breaking it
     * on purpose changed nothing: React runs the previous effect's cleanup
     * before the next body, so the racing→not-racing transition has already
     * stopped the engine by the time this branch is reached. Adding the call
     * back would be a second stop that only ever fires on a mount that was
     * never racing, when there is nothing to stop.
     */
    if (!racing) return undefined;

    /**
     * STARTING IS ASYNCHRONOUS, SO IT CAN FINISH AFTER THIS SCREEN IS GONE.
     *
     * startEngineSound awaits ensureCtx, which awaits ctx.resume() when the
     * browser has suspended the audio context — routine on a phone that has
     * been in a pocket. If the player leaves during that await, a plain
     * cleanup calls stopEngineSound on an engine that does not exist yet, the
     * start then completes, and the oscillators run on with nothing left to
     * stop them. The flag is what makes the cleanup win that race.
     */
    let gone = false;
    startEngineSound().then(() => { if (gone) stopEngineSound(); });
    return () => { gone = true; stopEngineSound(); };
  }, [racing]);
}
