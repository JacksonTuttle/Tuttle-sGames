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
 * Ranks race entries into final results: finished racers first (by time),
 * then anyone still racing when the race was called (by progress), then
 * DNFs (crashed out) last, also by progress as a tiebreak.
 *
 * @param {{ uid: string, rs: object }[]} entries
 * @returns {{ uid, place, lapsCompleted, timeMs, dnf }[]}
 */
export function computeResults(entries) {
  const finished = entries.filter((e) => e.rs.phase === 'finished')
    .sort((a, b) => a.rs.timeMs - b.rs.timeMs);
  const racing = entries.filter((e) => e.rs.phase !== 'finished' && e.rs.phase !== 'crashed')
    .sort((a, b) => raceProgress(b.rs) - raceProgress(a.rs));
  const dnf = entries.filter((e) => e.rs.phase === 'crashed')
    .sort((a, b) => raceProgress(b.rs) - raceProgress(a.rs));

  return [...finished, ...racing, ...dnf].map((e, i) => ({
    uid: e.uid,
    place: i + 1,
    lapsCompleted: e.rs.lapsCompleted,
    timeMs: e.rs.phase === 'finished' ? e.rs.timeMs : null,
    dnf: e.rs.phase === 'crashed',
  }));
}
