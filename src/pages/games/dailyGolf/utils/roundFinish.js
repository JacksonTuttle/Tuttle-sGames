/**
 * roundFinish.js — what happens when eighteen holes are done.
 *
 * ── WHY THIS IS A FUNCTION AND NOT AN `if` IN THE SCREEN ────────────────────
 *
 * It was an `if` in the screen, and it cost people their challenges.
 *
 * The weekly course only STORES a round that beats your best — a worse card
 * changes nothing, so there is nothing to write. `reportGolfRound` had been
 * put inside that same branch, which quietly made "finish a round of golf"
 * mean "finish your best round of golf yet". Once somebody's best got good,
 * most of their rounds counted for nothing at all, and the challenge sat at
 * 0/3 while they played golf all afternoon.
 *
 * The two decisions look alike and are not:
 *
 *   · WAS IT WORTH STORING is about the leaderboard, and a worse round is not.
 *   · DID THEY PLAY A ROUND is about the player, and they did.
 *
 * Keeping them in one place, named apart, is what stops the second from being
 * accidentally answered by the first again. Everything here is derived — no
 * writes, no Firestore — so the whole table can be checked without a golf
 * course.
 */

/**
 * @param {object} o
 * @param {boolean} o.tour        was this a tournament round?
 * @param {object|null} o.myBest  the stored best card, if any
 * @param {number} o.totalStrokes what was just shot
 */
export function roundFinishPlan({ tour = false, myBest = null, totalStrokes = 0 } = {}) {
  const beatBest = !myBest
    || typeof myBest.totalStrokes !== 'number'
    || totalStrokes < myBest.totalStrokes;
  return {
    /**
     * ALWAYS. Every finished round is a finished round: a bad one, a
     * tournament attempt that came second, a weekly card that beat nothing.
     * There is deliberately no condition here, because every condition anyone
     * has tried to attach to it has been about the SCOREBOARD rather than
     * about whether the golf was played.
     */
    countsAsRound: true,
    /** Tournament cards are posted whatever they scored — the attempt is
     *  spent either way, and the document keeps the better of the two. */
    postsTournamentCard: !!tour,
    /** The weekly board only stores an improvement; there is nothing to write
     *  for a round that did not beat what is already there. */
    submitsWeeklyBest: !tour && beatBest,
    /** What the result screen says about the round just played. */
    beatBest,
  };
}
