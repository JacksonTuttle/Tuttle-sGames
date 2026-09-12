/**
 * engineGearbox.js — what makes an engine sound like an engine: gears.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "For the racing games, can we make it so that the sound shifts? Right now it
 * just sounds like a static noise."
 *
 * It did, and the reason is that the pitch was mapped straight off ROAD SPEED:
 * `55 + 155 * f * f`, where f is speed over top speed. A car in a race sits
 * near the top of that range almost the whole lap, so the note sat near the top
 * of its range almost the whole lap. Nothing about it moved, and a note that
 * does not move is a drone however carefully it was built.
 *
 * A real engine's pitch does not follow road speed. It follows REVS, and revs
 * are road speed divided by whichever gear is selected — so they climb, drop
 * off a cliff at the shift, and climb again. That sawtooth is the sound of a
 * car accelerating, and it is the entire thing the ear recognises. It is also
 * the thing you cannot get by making the drone louder or adding more
 * oscillators, which is why this is arithmetic and not audio.
 *
 * ── WHY IT IS ITS OWN FILE ──────────────────────────────────────────────────
 *
 * Because it can be tested and the audio cannot. Web Audio in jsdom is a
 * hand-written fake (see engineSound.test.js), and asserting through it that a
 * frequency went down is a long way from asserting that the gearbox shifts
 * where it should, does not flutter on a boundary, and never returns a rev
 * count outside its range. Those are pure functions of one number.
 */

const clamp01 = (n) => Math.max(0, Math.min(1, Number(n) || 0));

/**
 * Where each gear hands over, as a fraction of top speed.
 *
 * Short at the bottom and long at the top, like a real box: first gear is gone
 * almost immediately and top gear covers a fifth of the range on its own. Six
 * of them because that is how many shifts fit in a straight before the sound
 * starts changing faster than the car is — five was too few to hear on a short
 * track and eight turned the straight into a ringtone.
 */
export const GEAR_TOPS = [0.13, 0.27, 0.43, 0.61, 0.80, 1];

export const TOP_GEAR = GEAR_TOPS.length - 1;

/**
 * Where the revs land after an upshift, as a fraction of the rev range.
 *
 * This IS the shift, audibly. Too high and the drop is a wobble; too low and
 * the engine sounds like it stalled and recovered, which is worse than the
 * drone it replaced. A third of the way up is roughly where a real box with
 * these ratios puts it.
 */
export const REVS_AFTER_SHIFT = 0.34;

/**
 * How far speed has to fall back before a gear is given up.
 *
 * WITHOUT THIS THE GEARBOX FLUTTERS, and it flutters exactly where a car
 * spends its time: holding a steady speed that happens to sit on a shift point.
 * The gear would flip up and down every frame, the pitch with it, and the
 * result is a warble that sounds far more broken than the drone this replaces.
 * A real box has the same margin for the same reason.
 */
export const SHIFT_HYSTERESIS = 0.025;

/**
 * How much of the bottom of the range is spent getting off the line.
 *
 * A stopped car must idle, not sit at a third of its revs — so below this the
 * rev count is scaled toward zero. It is deliberately tiny: this is the moment
 * between releasing the brake and the clutch biting, not a gear.
 */
export const LAUNCH_FRAC = 0.04;

/**
 * Which gear this speed is in, given the one already selected.
 *
 * `prevGear` is what makes the hysteresis possible at all — the answer depends
 * on where you came from, which is the whole point of a gearbox and the reason
 * this cannot be a pure map from speed.
 */
export function gearFor(frac, prevGear = 0) {
  const f = clamp01(frac);
  let g = Math.max(0, Math.min(TOP_GEAR, Math.floor(Number(prevGear) || 0)));
  // Up through as many gears as the speed has passed. A loop rather than one
  // step because a frame can cover more than one boundary — a boost pad, or a
  // frame dropped on an old phone — and a gearbox that can only change by one
  // per frame would lag behind the car it is describing.
  while (g < TOP_GEAR && f > GEAR_TOPS[g]) g += 1;
  // And back down, past the margin.
  while (g > 0 && f < GEAR_TOPS[g - 1] - SHIFT_HYSTERESIS) g -= 1;
  return g;
}

/**
 * Revs, 0..1, for a speed in a gear.
 *
 * Linear WITHIN a gear on purpose. The old map curved f² to spend more of the
 * pitch at the top of the speed range, which was a workaround for having no
 * gears: with gears, every gear already sweeps the whole rev range, so curving
 * it again would just make each sweep sound uneven.
 */
export function revsFor(frac, gear) {
  const f = clamp01(frac);
  const g = Math.max(0, Math.min(TOP_GEAR, Math.floor(Number(gear) || 0)));
  const bottom = g === 0 ? 0 : GEAR_TOPS[g - 1];
  const top = GEAR_TOPS[g];
  // clamp01 covers the gap hysteresis opens up: while a downshift is being
  // held off, the speed is genuinely below this gear's bottom.
  const within = top > bottom ? clamp01((f - bottom) / (top - bottom)) : 0;
  const launch = Math.min(1, f / LAUNCH_FRAC);
  return launch * (REVS_AFTER_SHIFT + (1 - REVS_AFTER_SHIFT) * within);
}

/**
 * The whole gearbox in one call, which is what the audio loop wants: the gear
 * to remember, the revs to play, and whether this frame is a shift.
 *
 * `shifted` is reported rather than inferred by the caller comparing gears,
 * because the caller runs sixty times a second and the thing it does with it —
 * a momentary lift in volume — has to happen on the ONE frame the gear changed.
 * Downshifts are not reported: the pitch RISING is what a downshift sounds
 * like, and ducking the volume under it would read as a stumble.
 */
export function engineStep(frac, prevGear = 0) {
  const gear = gearFor(frac, prevGear);
  return { gear, revs: revsFor(frac, gear), shifted: gear > prevGear };
}
