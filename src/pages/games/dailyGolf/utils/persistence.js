/**
 * persistence.js — localStorage save/restore for in-progress Daily Golf rounds.
 * Course overrides live in Firestore (see utils/dailyGolf.js) — only per-device
 * round progress is stored here.
 */

export function saveProgress(date, holeIdx, holeStrokes, ballState = null, courseVersion = 0) {
  try { localStorage.setItem(`dg_save_${date}`, JSON.stringify({ holeIdx, holeStrokes, ballState, courseVersion })); } catch {}
}

export function loadProgress(date) {
  try { const v = localStorage.getItem(`dg_save_${date}`); return v ? JSON.parse(v) : null; } catch { return null; }
}

export function clearProgress(date) {
  try { localStorage.removeItem(`dg_save_${date}`); } catch {}
}
