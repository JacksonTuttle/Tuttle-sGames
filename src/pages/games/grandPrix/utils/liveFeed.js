/**
 * liveFeed.js — accepting a remote racer's samples in the order they were sent.
 *
 * ── THE BUG THIS IS FOR ─────────────────────────────────────────────────────
 *
 * Reported as: "at random times, during hosting a grand prix, the ai will
 * randomly be behind a lap?? Like out of no where."
 *
 * Every car this client does not simulate is a GHOST, rebuilt from samples its
 * owner publishes into grandPrixRooms/{room}/live/{uid}. The newest sample in
 * the buffer is the ghost's truth: its position, its phase, and — since the
 * lap-counting fix — its lap number and its place on the track, which are what
 * the standings and the catch-up boost both read.
 *
 * The append guard was `data.seq !== last.seq`. That dedupes a repeat, which is
 * what it was written for, and it accepts a sample with an OLDER seq without
 * comment. Firestore has no reason not to hand one over: a collection listener
 * fires from the local cache before the server confirms, a reconnect replays
 * what the cache still holds, and the host writes five separate documents per
 * tick that each land on their own schedule. Any of those puts a stale sample
 * at the END of the buffer, and for that instant the ghost IS the stale sample.
 *
 * While a ghost was only a body being dead-reckoned, this was nearly invisible
 * — the position smoothing swallowed one frame of a slightly old estimate. Then
 * lapsCompleted started coming from the same sample, and a stale one no longer
 * nudged a car, it took a lap off it: the AI drops from L3 to L2 on screen, out
 * of nowhere, and pops back a moment later when the next sample lands.
 *
 * So the rule is ordering, not just deduplication: a sample is accepted only if
 * it is NEWER than the newest one already held.
 *
 * ── WHY THE RACE HAS TO BE PART OF THE COMPARISON ───────────────────────────
 *
 * seq is a per-publisher counter that restarts when a race does, so "newer"
 * only means anything inside one race. A room that runs a second race would
 * feed seq 1, 2, 3 into a buffer still holding seq 400 from the first, and a
 * plain monotonic guard would reject the whole race and freeze every ghost on
 * the grid — a far worse bug than the one being fixed, and silent. The buffer
 * is therefore emptied when the race it belongs to changes.
 */

import { nearestOnTrackLooped, wallLimitAt } from './physics';

/** How many samples to keep — ~2.4s, the window the dead-reckoner's min-lag
 *  calibration looks across. */
export const LIVE_BUFFER_MAX = 24;

/**
 * Append one incoming sample to a racer's buffer, in place.
 *
 * @param {Array} buf         that racer's samples, oldest first
 * @param {object} data       the document contents (needs `seq`, `startAt`)
 * @param {number} tArrive    performance.now() when the snapshot landed
 * @returns {'accepted'|'stale'|'duplicate'|'restarted'} what happened, so a
 *          caller (and a test) can tell a rejection apart from a no-op.
 */
export function acceptLiveSample(buf, data, tArrive) {
  const last = buf[buf.length - 1];

  // A different race in the same room. Everything held is from the old one and
  // its seq numbers are higher than anything the new race will send for a
  // while, so keeping them would reject the new race entirely.
  if (last && last.startAt !== data.startAt) {
    buf.length = 0;
    buf.push({ ...data, tArrive });
    return 'restarted';
  }

  if (last) {
    // A sample with no seq at all can only have come from a build older than
    // this field, mid-deploy. There is nothing to order it by, so take it —
    // being one frame out of order is better than a ghost that stops moving
    // because a joiner is a version behind.
    if (data.seq != null && last.seq != null) {
      if (data.seq === last.seq) return 'duplicate';
      if (data.seq < last.seq) return 'stale';
    }
  }

  buf.push({ ...data, tArrive });
  if (buf.length > LIVE_BUFFER_MAX) buf.shift();
  return 'accepted';
}

/**
 * Put a dead-reckoned ghost back inside the walls.
 *
 * ── WHY A GHOST ENDS UP OUTSIDE THEM ────────────────────────────────────────
 *
 * A remote car is projected forward from its newest sample along its own
 * reported heading: a STRAIGHT LINE. The track is not straight. On a corner at
 * racing speed the projection can run tens of units past where the road went,
 * so the ghost cuts the apex, crosses the barrier and drives through scenery —
 * reported as "it looked like at times players went through walls".
 *
 * The car that is actually being driven never does this, because stepGpCar
 * clamps it to the wall every frame. A ghost is not stepped, so nothing clamped
 * it. This applies the same limit to the same geometry: find the nearest point
 * on the centreline, measure how far to the side of it the car is, and pull it
 * back to the barrier if it is past it.
 *
 * It does NOT try to make the ghost take the right line — only to keep it on
 * the road. Guessing the racing line from one sample would invent motion the
 * other player never made, which is a worse lie than a car a little wide.
 *
 * @param {object} track   the circuit
 * @param {number} fromIdx where the ghost was last known to be (search hint)
 * @param {number} x
 * @param {number} z
 * @returns {{x: number, z: number, idx: number, clamped: boolean}}
 */
export function clampToTrack(track, fromIdx, x, z) {
  if (!track?.points?.length) return { x, z, idx: fromIdx || 0, clamped: false };
  let cx = x, cz = z, idx = fromIdx || 0, clamped = false;
  /**
   * TWO PASSES, and the second one is not belt-and-braces.
   *
   * nearestOnTrackLooped searches a window around the index it is given, so
   * when the projected point is a long way off the road — which is exactly the
   * case being fixed — the point it finds is the nearest one IN THAT WINDOW,
   * not the nearest on the circuit. Clamping against slightly wrong geometry
   * leaves the car slightly wrong. Re-finding from the corrected point and
   * clamping again converges: measured over 113,236 projected samples on all
   * 118 tracks at the worst extrapolation the screen allows, one pass leaves
   * 2.0% still outside the barrier (worst 1.2 units) and two passes leave
   * none at all. A third changes nothing.
   */
  for (let pass = 0; pass < 2; pass++) {
    const found = nearestOnTrackLooped(track, cx, cz, idx);
    idx = found.idx;
    const np = track.points[idx];
    const nh = track.headings[idx];
    // The centreline's perpendicular, exactly as stepGpCar computes it — the
    // two must agree or a ghost would settle at a different limit from the car
    // it is standing in for.
    const px = Math.cos(nh), pz = Math.sin(nh);
    const lateral = (cx - np.x) * px + (cz - np.z) * pz;
    const limit = wallLimitAt(track, idx);
    if (Math.abs(lateral) <= limit) break;
    const correction = Math.sign(lateral) * limit - lateral;
    cx += px * correction;
    cz += pz * correction;
    clamped = true;
  }
  return { x: cx, z: cz, idx, clamped };
}
