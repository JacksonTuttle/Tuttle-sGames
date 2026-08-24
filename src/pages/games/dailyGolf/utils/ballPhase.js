/**
 * ballPhase.js — what happens when the ball stops moving.
 *
 * ── WHY THIS IS ONE FUNCTION AND NOT TWO ────────────────────────────────────
 *
 * The daily round and the weekly/tournament round are two components with two
 * copies of the same 160-line play screen. Almost all of that is HUD markup,
 * where the two drifting apart would be cosmetic. THIS BIT IS NOT COSMETIC.
 * It is the only part of the shared screen that changes what the GAME DOES:
 *
 *   · it saves the round — ball position, stroke count, which hole you are on;
 *   · it picks your next club, which is what you swing with if you do not
 *     change it.
 *
 * The two copies differed in exactly one token — which save key to write under
 * — and were otherwise character-for-character identical. That is the shape of
 * duplication this repo has already been bitten by twice: fix the auto-club in
 * the daily, miss the copy here, and a tournament round plays a different game
 * from the daily on the same holes with the same physics, with nothing on
 * screen saying so and no test that would notice.
 *
 * ── A FACTORY, NOT A HOOK, AND NOT A COMPONENT ──────────────────────────────
 *
 * It takes refs and setters and returns a plain handler. That keeps it out of
 * React entirely, which is the point: the rules above can now be tested with
 * three fake refs and no renderer, no canvas and no WebGL — none of which
 * jsdom has. The 160 lines of markup around it stay where they are, because
 * moving THOSE would be a large change to a 60fps imperative ref chain whose
 * uncovered half is exactly where a silent mistake would live.
 *
 * ── THE REFS ARE READ AT CALL TIME, DELIBERATELY ────────────────────────────
 *
 * `uiHoleIdxRef`, `holeStrokesRef` and `courseVersionRef` are refs rather than
 * values because this handler is installed once and then called for the rest
 * of the round. Closing over the values instead would save hole 1's numbers on
 * every hole — which is the reason they were refs in the components in the
 * first place, and would have been quietly undone by an extraction that
 * "simplified" them into arguments.
 */
import { autoSelectClub } from './physics';
import { saveProgress } from './persistence';

/**
 * @param saveKey   what to save under — the date for a daily, the tournament
 *                  round's key for a tournament. THE ONE THING that differed
 *                  between the two copies.
 * @param sounds    the four cues, injected so a test does not need the audio
 *                  layer and so a silent round is a thing a test can assert.
 */
export function makeBallPhaseHandler({
  saveKey, gsRef, uiHoleIdxRef, holeStrokesRef, courseVersionRef,
  setUiDist, setClub, sounds = {},
}) {
  const { hit, splash, cup } = sounds;
  return (phase) => {
    if (phase === 'flying' || phase === 'rolling') hit?.();
    if (phase === 'water' || phase === 'trees') splash?.();
    if (phase === 'scored') { cup?.(); setUiDist(0); }

    // COMING TO REST IS WHAT COMMITS THE SHOT. Anywhere earlier and a ball
    // still in the air would be saved as its landing place.
    if (phase !== 'idle') return;
    const gs = gsRef.current;
    if (!gs) return;

    // How far is left, for the yardage readout. Updated even on stroke zero,
    // which is the state the hole opens in.
    setUiDist(Math.round(Math.hypot(
      gs.ball.x - gs.hole.cup.x, gs.ball.y - gs.hole.cup.y)));

    // NOTHING IS SAVED BEFORE THE FIRST SHOT. A round saved at stroke zero
    // would make "resume" offer to put somebody back at the tee they had not
    // left, and on the tournament side that reads as an attempt already spent.
    if (!(gs.strokes > 0)) return;

    saveProgress(saveKey, uiHoleIdxRef.current, holeStrokesRef.current,
      { x: gs.ball.x, y: gs.ball.y, strokes: gs.strokes }, courseVersionRef.current);

    const next = autoSelectClub(gs);
    if (next) setClub(next);
  };
}
