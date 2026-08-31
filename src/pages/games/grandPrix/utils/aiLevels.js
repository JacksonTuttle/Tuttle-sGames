/**
 * aiLevels.js — the AI difficulties a player can pick, and what they are called.
 *
 * ── WHY THIS IS A FILE AND NOT TWO ARRAYS ───────────────────────────────────
 *
 * The list lived inline in BOTH GrandPrixAIGame.jsx and GrandPrixHostGame.jsx
 * as `['easy', 'medium', 'hard']`, and the descriptions lived in only one of
 * them. Adding a fourth level meant editing the same literal in two files and
 * remembering that one of them also has a DIFFICULTY_DESC map — which is the
 * exact shape of every constant in this repo that has drifted apart. One list,
 * imported twice.
 *
 * A `utils/` sibling rather than an export from either screen, because a
 * component file that also exports constants trips react-refresh and is the
 * single most common way lint goes above its baseline here.
 *
 * ── THE LABEL IS SEPARATE FROM THE KEY, DELIBERATELY ────────────────────────
 *
 * The other three levels render their own key with a capital letter, which is
 * fine for "Hard" and wrong for this one: the stored value is `verstappen` and
 * that is what goes in a room's settings document and into save data, so it
 * must not move. The NAME on the button is presentation and is expected to be
 * easier to change than the key — this is a real driver's name on a mode in an
 * app that is heading for public release with ads on it, so the label is the
 * one thing here written to be renamed in a single line without touching a
 * stored value or a Firestore document.
 */
export const AI_LEVELS = ['easy', 'medium', 'hard', 'verstappen'];

export const AI_LEVEL_LABEL = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  verstappen: 'Verstappen',
};

/**
 * What each level actually does, in the player's terms.
 *
 * The Verstappen line names the racing line and the tow specifically, because
 * both are things the player can also do — the slipstream has a whole scene in
 * the walkthrough about it — and "it is just faster" would be a lie: its car
 * has exactly the same top speed as everybody else's.
 */
export const AI_LEVEL_DESC = {
  easy: 'Loose line, brakes early. Good for beginners.',
  medium: 'Solid pace, occasional mistakes.',
  hard: 'Tight line, late braking. Good luck.',
  verstappen: 'Same car as yours, driven perfectly — a real racing line through '
    + 'every corner and it sits in your slipstream before it passes.',
};
