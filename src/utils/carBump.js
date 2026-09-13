/**
 * carBump.js — a car hitting another car, as something the sound can hear.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "Add a crash sound when you hit another car."
 *
 * The wall already thumps: the physics counts `wallHits` once per contact and
 * the race loop plays a sound when the count moves. Car-to-car contact had no
 * count at all. resolveCarCollisions pushed the cars apart, spun the victim,
 * scrubbed the speeds — and recorded nothing, so there was nothing for a loop
 * to key a sound off. This is that record.
 *
 * ── ONCE PER CONTACT, NOT ONCE PER FRAME ────────────────────────────────────
 *
 * Two cars in contact stay overlapping for several frames while the resolver
 * pushes them apart, and a side-by-side pass — the commonest touch in a race —
 * can rub for a second or more. Counting every frame would play the crash
 * sixty times a second for as long as the doors touched, which is a machine
 * gun, not a bump. The wall solves this with a `touchingWall` flag; a car has
 * many possible partners, so this gates on time instead: a car is bumped at
 * most once every BUMP_REPEAT_MS, whoever it hit.
 *
 * ── AND HOW HARD ────────────────────────────────────────────────────────────
 *
 * A nudge in a pass and a T-bone at full speed are not the same sound. The
 * resolver already computes the impact speed to decide how far to spin the
 * victim; the same number, as a fraction of top speed, is kept so the sound
 * can scale with it.
 */

const clamp01 = (n) => Math.max(0, Math.min(1, Number(n) || 0));

/** The least time between two counted bumps on one car, in milliseconds.
 *  Longer than a contact's worth of frames, shorter than two real hits. */
export const BUMP_REPEAT_MS = 250;

/**
 * Record a contact on one car. Returns true if it was counted — false if this
 * car was already bumped inside BUMP_REPEAT_MS, in which case nothing changes.
 *
 * Works on a state that has never been bumped (the fields default to nothing)
 * so a car from an older save or a ghost built by the network layer still
 * counts from zero rather than throwing.
 */
export function recordBump(rs, impactFrac, now) {
  if (!rs) return false;
  const last = Number(rs.lastBumpAt) || 0;
  const t = Number(now) || 0;
  if (rs.bumps > 0 && t - last < BUMP_REPEAT_MS) return false;
  rs.bumps = (Number(rs.bumps) || 0) + 1;
  rs.lastBumpAt = t;
  rs.lastBumpSpeed = clamp01(impactFrac);
  return true;
}

/** Both cars in a resolved pair, in one call — the resolver's one line. */
export function noteContact(a, b, impactFrac, now) {
  recordBump(a, impactFrac, now);
  recordBump(b, impactFrac, now);
}

/**
 * How loud the crash is, 0..1, for an impact at this fraction of top speed.
 *
 * A floor, so a touch at a crawl is still heard — a bump that played nothing
 * below a third of top speed would make the commonest contact in a race, the
 * rub in a slow corner, silent. Rising from there, on a square root so a
 * moderate hit already reads as one and the top of the range is a proper
 * crash rather than the only place anything happens.
 */
export const BUMP_FLOOR = 0.3;
export function bumpStrength(impactFrac) {
  const f = clamp01(impactFrac);
  return BUMP_FLOOR + (1 - BUMP_FLOOR) * Math.sqrt(f);
}
