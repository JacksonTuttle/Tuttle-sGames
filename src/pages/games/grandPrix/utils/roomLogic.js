/**
 * roomLogic.js — Grand Prix room/lobby helpers. Pure functions only; the
 * Firestore doc shape they operate on is documented in GrandPrixRace.jsx /
 * GrandPrixHostGame.jsx.
 */
import { raceProgress, MAX_SPEED } from './physics';

export { generateRoomCode } from '../../golf/utils/gameLogic';

/** Staggers starting spots into a two-wide grid behind the start line so
 *  cars don't spawn stacked on top of each other (and immediately bump) —
 *  gridIndex 0/1 are front row (left/right), 2/3 the row behind, etc. */
export function startingGridPosition(track, gridIndex) {
  const pts = track.points;
  const row = Math.floor(gridIndex / 2);
  const side = gridIndex % 2 === 0 ? -1 : 1;
  const idxBack = row * 3; // ~3 centerline samples (~18 units) behind the start per row
  const idx = ((pts.length - idxBack) % pts.length + pts.length) % pts.length;
  const p = pts[idx];
  const h = track.headings[idx];
  const px = Math.cos(h), pz = Math.sin(h);
  return { x: p.x + px * side * 3, z: p.z + pz * side * 3, heading: h };
}

/**
 * A stable reference pace for turning a distance gap into seconds.
 *
 * ── WHY A CONSTANT AND NOT THE CHASING CAR'S SPEED ──────────────────────────
 *
 * This used `Math.max(25, |racer.speed|)` — the chasing car's INSTANTANEOUS
 * speed — and it made the HUD lie whenever a car slowed down.
 *
 * Race pace is around 90 units a second; the floor was 25. So the moment a car
 * spun, clipped a wall, or simply lifted for a corner, the same distance was
 * divided by a number nearly four times too small and the gap on screen jumped:
 *
 *     gap of 5% of a lap    real 1.3s     displayed 4.8s
 *     gap of 15% of a lap   real 4.0s     displayed 14.4s
 *     gap of 30% of a lap   real 8.0s     displayed 28.8s
 *
 * Then the car got going again and it snapped back. Reported as "the AI
 * randomly dropped like 10 seconds... it then fixed but it was weird", which is
 * exactly the arithmetic above: nothing happened to the car, only to the
 * divisor.
 *
 * A constant is the honest fix rather than a bigger floor. The gap is then a
 * pure function of DISTANCE, so it moves when the cars move and at no other
 * time — which is the entire job of a delta on a timing screen. It reads as
 * "this far behind, in seconds of racing", and it can never swing because the
 * car it describes touched a kerb.
 */
export const GAP_PACE = MAX_SPEED;

/**
 * Live standings gap for the in-race HUD: how far `racer` is behind `leader`,
 * as a display string. Whole laps read "+N lap(s)"; sub-lap gaps are converted
 * from track distance to a seconds estimate at GAP_PACE (an F1-style delta, not
 * a precise split — plenty for "how close is everyone" at a glance). Both args
 * take the broadcast-position shape { lap, progress, speed, phase, finishedAt }.
 *
 * A racer with NO position yet returns '—' rather than a number. See the note
 * on `unknown` in GrandPrixRace's standings: a car whose sample has not arrived
 * used to be rendered as lap 0 at the start line, which showed as a gap of
 * several whole laps until the next sample landed.
 */
export function formatGap(leader, racer, trackLength) {
  if (racer?.unknown || leader?.unknown) return '—';
  if (leader.phase === 'finished' && racer.phase === 'finished'
      && leader.finishedAt != null && racer.finishedAt != null) {
    return `+${((racer.finishedAt - leader.finishedAt) / 1000).toFixed(1)}s`;
  }
  const gap = (leader.lap + leader.progress) - (racer.lap + racer.progress);
  if (gap >= 1) {
    const laps = Math.floor(gap);
    return `+${laps} lap${laps > 1 ? 's' : ''}`;
  }
  if (gap <= 0) return '+0.0s';
  return `+${((gap * trackLength) / GAP_PACE).toFixed(1)}s`;
}

/**
 * Ranks race entries into final results: finished racers first (by time),
 * then anyone still on track when the race was called (by laps + progress).
 * Grand Prix has no crash/DNF — every car is either finished or still racing.
 *
 * @param {{ uid: string, rs: object }[]} entries
 * @returns {{ uid, place, lapsCompleted, timeMs }[]}
 */
export function computeResults(entries) {
  const finished = entries.filter((e) => e.rs.phase === 'finished')
    .sort((a, b) => a.rs.timeMs - b.rs.timeMs);
  const racing = entries.filter((e) => e.rs.phase !== 'finished')
    .sort((a, b) => raceProgress(b.rs) - raceProgress(a.rs));

  return [...finished, ...racing].map((e, i) => ({
    uid: e.uid,
    place: i + 1,
    lapsCompleted: e.rs.lapsCompleted,
    timeMs: e.rs.phase === 'finished' ? e.rs.timeMs : null,
  }));
}
