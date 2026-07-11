/**
 * roomLogic.js — Grand Prix room/lobby helpers. Pure functions only; the
 * Firestore doc shape they operate on is documented in GrandPrixRace.jsx /
 * GrandPrixHostGame.jsx.
 */
import { raceProgress } from './physics';

export { generateRoomCode } from '../../golf/utils/gameLogic';

/** Broadcast-ready `positions` map for a fresh race — every player starts
 *  at the same point/heading as Daily Racer's createRaceState, before any
 *  starting-grid stagger is applied. */
export function buildInitialPositions(players, track) {
  const p0 = track.points[0];
  const h0 = track.headings[0];
  const positions = {};
  players.forEach((p) => {
    positions[p.uid] = { x: p0.x, z: p0.z, heading: h0, speed: 0, lap: 0, phase: 'prestart', finishedAt: null, t: 0 };
  });
  return positions;
}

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
 * Live standings gap for the in-race HUD: how far `racer` is behind
 * `leader`, as a display string. Whole laps read "+N lap(s)"; sub-lap gaps
 * are converted from track distance to a rough seconds estimate using the
 * chasing car's current pace (an F1-style delta, not a precise split —
 * plenty for "how close is everyone" at a glance). Both args take the
 * broadcast-position shape { lap, progress, speed, phase, finishedAt }.
 */
export function formatGap(leader, racer, trackLength) {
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
  const pace = Math.max(25, Math.abs(racer.speed ?? 0));
  return `+${((gap * trackLength) / pace).toFixed(1)}s`;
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
