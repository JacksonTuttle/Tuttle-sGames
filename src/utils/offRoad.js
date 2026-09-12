/**
 * offRoad.js — how far off the road a car is, and what that should sound like.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "Add a rumble when the car goes off road too."
 *
 * Both racing games have grass between the painted road edge and the barrier
 * wall — a margin that varies per track segment, from wall-hugging to wide.
 * Nothing happened when you drove onto it. The wall makes a thump and scrubs
 * your speed, the road makes an engine note, and the grass in between made the
 * same engine note as the road, so the one place a lap goes wrong quietly was
 * the one place there was no sound.
 *
 * ── WHY IT IS A FRACTION AND NOT A FLAG ─────────────────────────────────────
 *
 * `rs.offRoad` was named in Daily Racer's state comment from the start and
 * never assigned — a flag that was always going to be true or false. A car
 * with two wheels on the grass and a car pinned against the wall are not the
 * same event, and a rumble that came on at full volume the moment the road
 * edge was crossed would read as a wall hit on every kerb. So this is how far
 * across the margin the car's centre is: 0 on the road, 1 at the wall line,
 * and the rumble grows across it.
 *
 * ── PURE, LIKE ITS TWO SIBLINGS ─────────────────────────────────────────────
 *
 * engineGearbox.js and tyreSqueal.js for the same reason: the physics passes
 * the numbers it already has, the audio cannot be tested, this can.
 */

const clamp01 = (n) => Math.max(0, Math.min(1, Number(n) || 0));

/**
 * 0 while the car's centre is inside the road, 1 at the wall line, linear in
 * between. `lateral` is the signed distance from the centreline the physics
 * already computes; the sign is dropped because grass is grass on either side.
 *
 * A margin of zero — a segment where the wall sits on the road edge — has no
 * grass to be on, so it is 0 rather than a division by nothing.
 */
export function offRoadFraction(lateral, roadHalf, wallLimit) {
  const l = Math.abs(Number(lateral) || 0);
  const road = Number(roadHalf) || 0;
  const wall = Number(wallLimit) || 0;
  if (wall <= road) return 0;
  return clamp01((l - road) / (wall - road));
}

/**
 * Speed below which the grass makes no sound, as a fraction of top speed.
 *
 * A car sitting still on the grass — parked after a spin, waiting at the
 * lights on a wide section — must not rumble. Rumble is the tyres going over
 * the ground, and it needs the going.
 */
export const RUMBLE_MIN_SPEED = 0.06;

/**
 * How loud the grass is, 0..1, for how far onto it the car is and how fast it
 * is moving. Loudness rises with both: the further out the rougher it gets,
 * the faster the more of it goes under the wheels a second.
 *
 * The speed term has a floor of a third once moving at all, on purpose. A
 * rumble that scaled straight with speed would be inaudible at the speed you
 * are usually doing when you have just left the road — because you have just
 * braked, or just hit something — which is exactly when it is worth hearing.
 */
export function rumbleFor(offRoad, frac) {
  const o = clamp01(offRoad);
  const f = clamp01(frac);
  if (o <= 0 || f < RUMBLE_MIN_SPEED) return 0;
  return clamp01(o * (0.34 + 0.66 * f));
}
