/**
 * ghostPath.js — where the ghost car is at a given moment of a replay.
 *
 * ── WHY THIS IS A FUNCTION AND NOT FOUR LINES INSIDE useFrame ───────────────
 *
 * It used to be inline in GhostCar's useFrame, and it threw
 * "Cannot read properties of undefined (reading 't')" on a real phone
 * (build 2.70.1.0, /daily-racer):
 *
 *   const a = trajectory[i], b = trajectory[i + 1];
 *   const span = b.t - a.t;                    // ← b was undefined
 *
 * `i` lived in a ref on a component that stays mounted across runs, and the
 * trajectory it indexes is REPLACED whenever a faster lap lands — the player
 * finishes, updateRacerGhostIfFaster uploads, and DailyRacerGame refetches the
 * ghost. Samples are recorded on a fixed 100ms clock (GHOST_SAMPLE_MS), so a
 * faster lap has FEWER samples: the ~300-entry array a run had walked to the
 * end of gets swapped for a ~280-entry one while the ref still says 298.
 *
 * The guard that was supposed to catch a fresh run couldn't see that:
 *
 *   if (elapsed < trajectory[idxRef.current]?.t) idxRef.current = 0;
 *
 * With the index past the end, `?.t` is undefined, `elapsed < undefined` is
 * false, and nothing rewound. The while-loop that walks forward is bounded by
 * `i < length - 2`, so it didn't move either, and the "past the finish" early
 * return didn't fire because a fresh run's elapsed is a few milliseconds
 * against a last sample tens of seconds in. Every path that could have
 * rescued the stale index was written assuming the index was in range.
 *
 * So the rule this file exists to hold: an index handed in from a previous
 * trajectory is a HINT, never a promise. Anything out of range for the array
 * in hand starts the search over at zero.
 */

/**
 * Position/heading of the ghost `elapsed` ms into its recorded lap.
 *
 * @param trajectory  recorded samples `{ t, x, z, h }`, ascending in `t`
 * @param elapsed     ms since this run's lights went out
 * @param fromIdx     where the last frame stopped searching — a hint only
 * @returns `{ idx, x, z, h }`, or null when there is nothing to replay.
 *          `idx` is what to hand back as `fromIdx` on the next frame.
 */
export function ghostPoseAt(trajectory, elapsed, fromIdx = 0) {
  if (!Array.isArray(trajectory) || trajectory.length < 2) return null;
  if (!Number.isFinite(elapsed)) return null;

  // The hint is only usable if it names a segment that exists in THIS array —
  // see the header: a shorter ghost replacing a longer one is the normal case,
  // not a corner one, because getting faster is the point of the game.
  const last = trajectory.length - 1;
  let i = Number.isInteger(fromIdx) && fromIdx >= 0 && fromIdx < last ? fromIdx : 0;
  if (elapsed < trajectory[i].t) i = 0; // fresh run — rewind to the start
  while (i < last - 1 && trajectory[i + 1].t <= elapsed) i++;

  const end = trajectory[last];
  if (elapsed >= end.t) return { idx: i, x: end.x, z: end.z, h: end.h };

  const a = trajectory[i], b = trajectory[i + 1];
  const span = b.t - a.t;
  const frac = span > 0 ? Math.max(0, Math.min(1, (elapsed - a.t) / span)) : 0;
  // Take the short way round the circle: a lap that crosses ±π would otherwise
  // spin the ghost the long way between two adjacent samples.
  let dh = b.h - a.h;
  while (dh > Math.PI) dh -= Math.PI * 2;
  while (dh < -Math.PI) dh += Math.PI * 2;

  return {
    idx: i,
    x: a.x + (b.x - a.x) * frac,
    z: a.z + (b.z - a.z) * frac,
    h: a.h + dh * frac,
  };
}
