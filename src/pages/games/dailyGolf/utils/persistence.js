/**
 * persistence.js — localStorage save/restore for in-progress Daily Golf rounds.
 * Course overrides live in Firestore (see utils/dailyGolf.js) — only per-device
 * round progress is stored here.
 */

/**
 * WHICH SLOT A ROUND SAVES INTO.
 *
 * ── WHY THIS IS A FUNCTION AND NOT AN EXPRESSION ────────────────────────────
 *
 * It was an expression, written out twice inside WeeklyGolfGame — once to
 * build the key the round saves under, and once again forty lines later to
 * load from it. Two copies of a KEY is the worst kind of duplication this repo
 * has: if they ever disagree nothing crashes and nothing looks wrong. The
 * round saves perfectly well into a slot the loader never reads, so "Resume
 * Round" simply stops appearing, and the player finds out by losing a round.
 *
 * ── WHAT HAS TO BE IN IT, AND WHY ───────────────────────────────────────────
 *
 * THE TOURNAMENT AND THE ROUND, both. A key with only the tournament in it
 * would let Round 2 resume Round 1's half-finished card and post eighteen
 * holes from the wrong course to the wrong board. A key with neither would let
 * a tournament round resume as the weekly one, which is the same failure with
 * a bigger prize attached.
 *
 * Kept next to saveProgress rather than in the component because a key and the
 * store it addresses belong together — and because a pure function is a thing
 * a test can ask about at every round number, which a value computed inside a
 * `useState` initialiser at mount is not.
 */
export function roundSaveKey(tour, weekStr) {
  return tour ? `tour_${tour.tournamentId}_r${tour.round}` : `week_${weekStr}`;
}

export function saveProgress(date, holeIdx, holeStrokes, ballState = null, courseVersion = 0) {
  try { localStorage.setItem(`dg_save_${date}`, JSON.stringify({ holeIdx, holeStrokes, ballState, courseVersion })); } catch {
    // a round in progress is a convenience, not the score; the score is in
    // Firestore. Private mode and a full quota both throw
  }
}

export function loadProgress(date) {
  try { const v = localStorage.getItem(`dg_save_${date}`); return v ? JSON.parse(v) : null; } catch { return null; }
}

export function clearProgress(date) {
  try { localStorage.removeItem(`dg_save_${date}`); } catch {
    // nothing to clear is the same outcome as clearing it
  }
}
