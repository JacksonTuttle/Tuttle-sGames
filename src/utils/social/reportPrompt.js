/**
 * reportPrompt.js — "somebody wants to report this photo", as a tiny store.
 *
 * ── WHY A STORE AND NOT A PROP ──────────────────────────────────────────────
 *
 * The report control has to be reachable wherever a photo is, which is
 * everywhere: lobbies, chat, DMs, seats at a card table, and four different
 * leaderboards. PlayerAvatar is the one component all of those go through, so
 * that is where the gesture belongs.
 *
 * But an avatar is 30 pixels inside somebody else's row, and it must not own a
 * modal — twenty avatars on a leaderboard would be twenty portals, each able to
 * cover the screen. So PlayerAvatar asks, one host mounted beside GlobalDMToast
 * answers, and the question travels through here.
 *
 * Same shape as photoDirectory: read synchronously through useSyncExternalStore
 * rather than pushed through a context, because a context would re-render every
 * avatar in the app each time somebody opened the sheet.
 */

let target = null;              // { uid, name } | null
const listeners = new Set();

const emit = () => { for (const cb of [...listeners]) cb(); };

/** What is being reported, or null. */
export const reportTarget = () => target;

/** Ask for the sheet. Ignored without a uid — there is nobody to report. */
export function askToReport(uid, name) {
  if (!uid) return;
  target = { uid, name: name || 'this player' };
  emit();
}

export function closeReport() {
  target = null;
  emit();
}

export function watchReportPrompt(onChange) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/** Test seam — module state would otherwise leak between cases. */
export function _resetReportPrompt() {
  target = null;
  listeners.clear();
}
