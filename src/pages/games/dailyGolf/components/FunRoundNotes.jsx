/**
 * FunRoundNotes — what a for-fun round of golf just did for you.
 *
 * ── WHY THIS IS ITS OWN FILE ────────────────────────────────────────────────
 *
 * Two lines that only ever appear on a for-fun result card, lifted out of
 * DailyGolfGame because that file sits against the ceiling fileSize.test.js
 * keeps over it — 1049 lines against a 1050 limit, so adding the second of
 * these to it failed the build. That ratchet is one-directional on purpose, and
 * raising it to fit fifteen lines of explanation would be the wrong way round.
 *
 * ── AND WHY THE SECOND LINE EXISTS AT ALL ───────────────────────────────────
 *
 * Two people have now asked the same question — first "golf isn't counting
 * towards the challenges", then "eagles for golf challenge don't count from the
 * play for fun?" — and both times the code was doing exactly what it was
 * designed to.
 *
 * Per-hole challenges (eagles, birdies, pars, holes) are SCORED GOLF ONLY,
 * because for-fun deals unlimited holes and a challenge you can grind until it
 * lands is not a challenge. That rule is fine. What was wrong is that nothing
 * anywhere stated it, and the one thing for-fun holes genuinely do feed —
 * eighteen of them make one round — was tallied in localStorage and shown to
 * nobody. An invisible tally is indistinguishable from no tally, which is why
 * the honest answer both times looked like "it counts for nothing".
 *
 * So the note says both halves: what does not count, and what does. Leading
 * with the refusal alone would answer the question and leave the player worse
 * off than before they asked.
 */

/**
 * @param {number} earnedToday        for-fun coins taken so far today
 * @param {number} coinCap            the daily for-fun coin ceiling
 * @param {number|null} holesToNextRound  holes left before the next round
 *   credit; null until a hole has actually been reported this session, so the
 *   card never claims a number it has not read.
 */
export default function FunRoundNotes({ earnedToday, coinCap, holesToNextRound }) {
  return (
    <>
      <p className="dg-saved">
        {earnedToday >= coinCap
          ? "That's today's for-fun coins — the daily course and placements still pay in full"
          : `Coins earned · ${Math.max(0, coinCap - earnedToday).toLocaleString()} more available today`}
      </p>
      {holesToNextRound !== null && (
        <p className="dg-fun-note">
          Eagles, birdies and pars count on the daily course only — for-fun
          holes are unlimited. These count toward{' '}
          <strong>rounds</strong>: {holesToNextRound} more for the next one.
        </p>
      )}
    </>
  );
}
