/**
 * tyreSqueal.js — the sound of a car being asked to turn.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "Also change the sounds when the car moves as well, like during turns."
 *
 * Once the engine had gears, the thing still missing from a lap was the corner.
 * Nothing changed when you turned the wheel — the note followed speed, and a
 * car goes into a bend at much the same speed it came down the straight, so
 * the ear was told nothing had happened. What happens in a real car is the
 * tyres: pushed sideways hard enough, they squeal, and the squeal rises with
 * how hard they are being pushed.
 *
 * ── WHAT "HOW HARD" IS ──────────────────────────────────────────────────────
 *
 * Both racing games steer the same way: `heading += steer * rate * grip *
 * min(1, speed / 12)`. So the lateral load on the tyres is steering effort
 * times speed — full lock at walking pace is nothing, a quarter turn flat out
 * is a lot. That product is the whole input here, and it is the same product
 * the physics uses, which is why this cannot disagree with the car.
 *
 * ── WHY IT IS PURE, AND WHY IT HAS A THRESHOLD ──────────────────────────────
 *
 * Pure for the same reason as engineGearbox.js: the audio cannot be tested and
 * this can. The threshold is what stops it being a nuisance — a squeal that
 * started at the first degree of steering would play on every gentle sweep and
 * every correction, and the player would turn Sound off. It starts where the
 * physics itself starts to give up grip, and gentle driving stays silent.
 */

const clamp01 = (n) => Math.max(0, Math.min(1, Number(n) || 0));

/**
 * The lateral load at which the tyres start to complain, as a fraction of the
 * maximum (full lock at top speed). Below this, nothing.
 */
export const SQUEAL_THRESHOLD = 0.32;

/**
 * Steering effort times speed, 0..1. Full lock at top speed is 1; anything
 * with either the wheel straight or the car stopped is 0.
 */
export function cornerLoad(steer, frac) {
  const s = Math.abs(Number(steer) || 0);
  return clamp01(Math.min(1, s) * clamp01(frac));
}

/**
 * What the tyres should sound like: `level` is loudness 0..1, `pitch` is how
 * far up its range the screech sits, 0..1. Both rise with load past the
 * threshold; both are exactly zero below it, so a gentle corner is silent
 * rather than faintly hissing.
 *
 * Level rises faster than pitch on purpose. A squeal that got much higher as
 * it got louder turns into a whistle at full lock; the loudness is the
 * message, the pitch is the character.
 */
export function squealFor(steer, frac) {
  const load = cornerLoad(steer, frac);
  if (load <= SQUEAL_THRESHOLD) return { load, level: 0, pitch: 0 };
  const over = (load - SQUEAL_THRESHOLD) / (1 - SQUEAL_THRESHOLD);
  return { load, level: clamp01(Math.sqrt(over)), pitch: clamp01(over * 0.6) };
}
