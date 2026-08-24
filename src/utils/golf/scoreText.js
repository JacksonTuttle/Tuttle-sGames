/**
 * scoreText.js — how a golf score READS. One definition each.
 *
 * ── WHY THIS FILE EXISTS ────────────────────────────────────────────────────
 *
 * Three display rules, and between them they had been written out by hand
 * NINETEEN times across five files:
 *
 *   toParText       ten copies — two of them already local helpers with
 *                   different names (`toPar` in statsView.js, `rel` in
 *                   GolfTournamentGame.jsx), the rest inline ternaries in JSX.
 *   scoreToneClass  seven copies: a hole popup, a running score strip and a
 *                   big end-of-round number in each game, plus the leaderboard
 *                   row. Three of the seven were only found by the scan in
 *                   scoreText.test.js — they use different variable names, so
 *                   searching for the text of one does not find the others.
 *   scoreLabel      two copies, byte-identical — and a third definition in
 *                   dailyGolf/utils/scoring.js that had roughly twenty
 *                   assertions against it and NO importers at all. The tested
 *                   one was the one nothing rendered.
 *
 * That last one is the reason this file is worth the import churn. A copied
 * display rule does not fail; it drifts. Golf's whole vocabulary is these
 * strings — a round that reads `-2` on the leaderboard and `E` on the score
 * strip is a bug report nobody can describe, and a scoring.test.js that proves
 * something no screen calls is decoration with a green tick on it.
 *
 * ── WHY HERE AND NOT IN dailyGolf/utils/scoring.js ──────────────────────────
 *
 * Because src/utils/statsView.js needs toParText too, and a utils file reaching
 * up into pages/ is the wrong direction — it would make the stats screen depend
 * on a game screen's folder. src/utils/golf/ is already where the tournament
 * model and the daily-golf date maths live, and both pages/ and utils/ can
 * import from it.
 *
 * chipClass deliberately stayed in scoring.js: it is the same shape as these
 * but it was never duplicated — one definition, imported by both games, which
 * is what this file is trying to get the other three to.
 */

/**
 * A score relative to par, the way golf writes it: `E`, `+3`, `-2`.
 *
 * Never `0`, which is the one output no scoreboard should ever show. The
 * String() is not decoration either — several call sites pass a value straight
 * out of Firestore, and a template literal on a negative number is the only
 * branch that was already implicitly stringifying.
 *
 * `level` exists because the two end-of-round cards spell level par out as
 * "Even" while every board and strip abbreviates it to "E". That is a real
 * difference and it predates this file — the big result card has a line to
 * itself and the leaderboard has a column. Rather than quietly making one look
 * like the other, the wording is a parameter, so the two spellings are one
 * rule with one deliberate exception instead of two copies that drifted.
 */
export function toParText(n, level = 'E') {
  const v = Number(n) || 0;
  return v === 0 ? level : v > 0 ? `+${v}` : String(v);
}

/**
 * under / even / over — the CSS tone for a score relative to par.
 *
 * Used for a single hole AND for a round in progress, which is why it takes the
 * difference rather than strokes and par: the two callers compute it from
 * different things and only agree on the sign.
 */
export function scoreToneClass(diff) {
  const v = Number(diff) || 0;
  return v < 0 ? 'under' : v === 0 ? 'even' : 'over';
}

/**
 * The name of a hole result, shown on the end-of-hole popup.
 *
 * Anything past a Condor keeps counting as a Condor rather than inventing a
 * word for it, and anything worse than a Double Bogey falls back to `+n` —
 * "Triple Bogey" and beyond are real terms but the popup has one line for them
 * and `+7` is what a player is looking for anyway.
 */
export function scoreLabel(diff) {
  const v = Number(diff) || 0;
  return v <= -4 ? 'Condor' : v === -3 ? 'Albatross' : v === -2 ? 'Eagle'
       : v === -1 ? 'Birdie' : v === 0 ? 'Par'
       : v === 1 ? 'Bogey' : v === 2 ? 'Double Bogey' : `+${v}`;
}
