/**
 * raceSetup.js — everything the pre-race screens offer, and what it is called.
 *
 * Was aiLevels.js for exactly one release. Renamed rather than extended when
 * the catch-up toggle arrived, because a file named aiLevels.js exporting a
 * CATCHUP description is how a module stops being findable — and both screens
 * that import it ask the same question of it: what are the choices on this
 * setup screen, and what do I call them?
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


/**
 * ── THE CATCH-UP BOOST IS A RACE SETTING ────────────────────────────────────
 *
 * On by default, and it is a setting rather than a fixed rule because the two
 * things it is asked to do genuinely pull against each other and no single
 * number splits them. Measured over 472 races — the Verstappen level taking
 * each grid slot in turn against three Hard:
 *
 *     catch-up off   296 wins / 472    the field finishes 1.10s apart
 *     catch-up on    227 wins          0.96s apart
 *
 * That is the whole trade, and it is not a bug in the tuning: the leader is the
 * only car that never gets help, so a mechanic that keeps races close must cost
 * the fastest driver something. Retuning the table does not escape it — a
 * softer 6/3/2 measured 229 wins and a stronger 14/7/4 measured 281, neither
 * cleanly better, and a gap-scaled version was worse on both counts (see the
 * note in physics.js).
 *
 * So it is offered instead of decided. A family race wants the field together;
 * somebody trying to beat Verstappen fairly wants it off.
 */
export const CATCHUP_LABEL = { on: 'Catch-up on', off: 'Catch-up off' };
export const CATCHUP_DESC = {
  on: 'Fall behind and you get some speed back — last +10%, 3rd +5%, 2nd +3%. Keeps races close.',
  off: 'No help for anyone. The fastest driver wins by as much as they earn.',
};

/**
 * ── WHAT THE CATCH-UP BOOST SHOULD DEFAULT TO FOR A GIVEN DIFFICULTY ────────
 *
 * On for everything except Verstappen, where it is off.
 *
 * The reason is in the numbers above: that level is +0.42s a lap over Hard,
 * the boost hands the cars behind up to 10%, and over a race the second is
 * larger than the first. Racing it from the back of the grid against three
 * Hard, over 118 tracks, it wins 98 with the boost off and 43 with it on —
 * against Hard's own 45. So a player who picks the hardest opponent in a
 * default race is choosing a driver whose advantage the very next setting then
 * cancels, and gets a race that is not noticeably different from Medium.
 *
 * Two settings that quietly undo each other is worse than either default, so
 * picking a difficulty moves this one to whatever suits it — UNLESS the player
 * has already touched it themselves, in which case their choice stands. An
 * explicit tap is a decision; a default is only a starting point.
 */
export const CATCHUP_DEFAULT_FOR = (level) => level !== 'verstappen';
