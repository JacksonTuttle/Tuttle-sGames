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
  on: 'Fall behind and you get some speed back — last +20%, 3rd +15%, 2nd +8%. Keeps races close.',
  off: 'No help for anyone. The fastest driver wins by as much as they earn.',
};

/**
 * ── WHAT THE CATCH-UP BOOST DEFAULTS TO: ON, FOR EVERY DIFFICULTY ───────────
 *
 * Including Verstappen. This briefly defaulted to OFF for that one level, on
 * the measurement above — the boost is worth more over a race than the level's
 * +0.42s a lap, so with it on the hardest opponent finishes about as often as
 * Hard (43 wins against 45, over 118 races from the back of the grid; 98
 * against 60 with it off).
 *
 * The owner asked for it back on, having played both, and that is the right
 * call to defer to: the numbers say what the setting COSTS, not what a race is
 * like to be in, and the person racing it is the one who knows. Close racing
 * against a driver who never makes a mistake is a different thing from a
 * procession behind one, even when the procession is the harder challenge.
 *
 * Kept as a function rather than folded into the useState default so the
 * measurement above stays attached to the decision. If a level ever wants a
 * different default again, this is where it goes and the numbers are already
 * here.
 */
export const CATCHUP_DEFAULT_FOR = () => true;

/**
 * ── THE TRACK BOTH SETUP SCREENS OPEN ON ────────────────────────────────────
 *
 * Asked for by name by the owner, who plays it. Held here rather than as
 * TRACKS[0] in two files because that index means "whatever happens to be
 * first", and TRACKS is a hand-ordered list of 118 circuits that gets appended
 * to — a default that moves when somebody reorders the list is a default
 * nobody chose.
 *
 * Both screens resolve an unknown name back to TRACKS[0], so renaming the
 * circuit cannot break the screen; it just returns the default to the top of
 * the list, loudly enough to notice and harmlessly enough to ship.
 */
export const DEFAULT_TRACK_NAME = 'Boulevard Blast';
