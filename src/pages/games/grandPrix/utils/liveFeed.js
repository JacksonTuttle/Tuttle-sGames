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
