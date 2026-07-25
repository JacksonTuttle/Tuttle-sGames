/**
 * scoring.js — Daily Golf display/scoring helpers (pure, unit-testable).
 */

/** Compass arrow for the HUD wind indicator. */
export function windArrow({ dx, dy }) {
  const deg = ((Math.atan2(dy, dx) * 180 / Math.PI) + 360) % 360;
  return ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'][Math.round(deg / 45) % 8];
}

/** Scorecard chip class for a hole result (condor → double). */
export function chipClass(strokes, par) {
  const d = strokes - par;
  if (d <= -4) return 'condor';
  if (d === -3) return 'albatross';
  if (d === -2) return 'eagle';
  if (d === -1) return 'birdie';
  if (d ===  0) return 'par';
  if (d ===  1) return 'bogey';
  return 'double';
}

/** Hole-result label shown on the end-of-hole popup. */
export function scoreLabel(diff) {
  return diff <= -4 ? 'Condor' : diff === -3 ? 'Albatross' : diff === -2 ? 'Eagle'
       : diff === -1 ? 'Birdie' : diff === 0 ? 'Par'
       : diff === 1 ? 'Bogey' : diff === 2 ? 'Double Bogey' : `+${diff}`;
}

/** Coins awarded for a hole result, Par or better — officially-scored
 *  rounds only (not practice). Albatross-or-better (incl. Condor) all pay
 *  the same top rate since anything past Albatross is vanishingly rare. */
export function coinsForDiff(diff) {
  if (diff <= -3) return 10; // Albatross or better
  if (diff === -2) return 8;  // Eagle
  if (diff === -1) return 4;  // Birdie
  if (diff === 0) return 2;   // Par
  return 0;
}

/** 1 game unit ≈ 1 yard — straight-line tee→cup distance for the scorecard. */
export function holeYards(h) {
  return Math.round(Math.hypot(h.cup.x - h.tee.x, h.cup.y - h.tee.y));
}

/** Shift a YYYY-MM-DD date string by whole days (noon anchor avoids DST edges). */
export function shiftDate(ds, delta) {
  const d = new Date(`${ds}T12:00:00`);
  d.setDate(d.getDate() + delta);
  return d.toLocaleDateString('en-CA');
}

/** Celebration line for the round-complete screen. */
export function roundWord(rel) {
  if (rel <= -4) return 'Incredible!';
  if (rel === -3) return 'Amazing round!';
  if (rel === -2) return 'Great round!';
  if (rel === -1) return 'Solid round!';
  if (rel ===  0) return 'Even par!';
  if (rel ===  1) return 'Just over par';
  if (rel <=  3)  return 'Good effort!';
  return 'Keep at it!';
}
