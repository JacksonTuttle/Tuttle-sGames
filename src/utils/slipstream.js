/**
 * slipstream.js — the sound of a tow.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "Add a boost sound too."
 *
 * Grand Prix has two boosts and only one of them is a moment. The catch-up
 * boost is a standing handicap by place — anyone running second or last has it
 * for the whole lap, and a sound on it would be a drone, which is the thing
 * the whole of this work has been taking out. The slipstream tow is the one
 * you DO something to get: tuck in behind a car and the physics multiplies
 * your speed while you hold it. That is a moment, the screen already lights
 * up for it, and it is the boost people mean.
 *
 * ── TWO PARTS: THE ENGAGE, AND THE HOLD ─────────────────────────────────────
 *
 * A tow starts and then lasts. The start is the part the ear needs told about
 * — a rising sweep, the way a turbo spools — and the hold is a whine that sits
 * there until the tow is lost. So this reports both: `on` for as long as the
 * physics says the tow is there, and `engaged` on the ONE frame it arrived,
 * because the sweep has to be started once and not restarted sixty times a
 * second for as long as the tow lasts.
 *
 * Pure, like the gearbox, the tyres and the grass, and for the same reason.
 */

const clamp01 = (n) => Math.max(0, Math.min(1, Number(n) || 0));

/**
 * Speed below which the tow makes no sound, as a fraction of top speed.
 *
 * The physics can flag a tow while the car is crawling — on the grid, or
 * creeping behind a stopped car — and a turbo whine on a car doing nothing is
 * a bug with a soundtrack. It only ever matters at speed anyway; that is what
 * a slipstream is.
 */
export const BOOST_MIN_SPEED = 0.25;

/**
 * Whether the tow is audible now, and whether this is the frame it began.
 *
 * `draftBoost` is the physics' own flag (0 or 1); `prevOn` is what this
 * returned last frame, which is the memory the engage needs — the same shape
 * as the gearbox's `shifted`.
 */
export function boostStep(draftBoost, frac, prevOn = false) {
  const on = (Number(draftBoost) || 0) > 0 && clamp01(frac) >= BOOST_MIN_SPEED;
  return { on, engaged: on && !prevOn };
}

/**
 * How loud the hold is, 0..1. Flat while on, not scaled by anything: the
 * physics multiplies speed by a constant while the tow lasts, so the sound is
 * a constant too — a whine that grew and shrank would be telling the player
 * the boost was changing when it was not.
 */
export function boostLevel(on) {
  return on ? 1 : 0;
}
