import BestWordBoard from './BestWordBoard';

/**
 * DayAnswers — what a daily board was actually worth, shown once its day is
 * over.
 *
 * ── THE REQUEST, AND THE SENTENCE THAT SHAPES IT ────────────────────────────
 *
 * "Can you add something so after you finish the day's Word Hunt you can see
 * the max possible score? And the longest word? Only once the day has passed
 * you are able to see this."
 *
 * The second sentence is why this could not exist before. The daily board is
 * the same grid for everybody all day, so its answers shown to the first
 * person who finishes are handed to everyone who plays after them — which is
 * the reason bestWord.js has always been for Play for Fun and Friends only.
 *
 * A board whose day is over cannot be spoiled, because nobody can still play
 * it. So this lives on the leaderboard's PAST days, which already only walk
 * backwards: the `›` is disabled on today, and the caller renders this only
 * when the date it is looking at is not today. Two gates, because one of them
 * is a disabled button.
 *
 * ── WHAT THE NUMBER MEANS, SAID ON THE CARD ─────────────────────────────────
 *
 * "Max possible score" is the sum of every distinct word on the grid, and it
 * is a figure nobody has ever come close to: measured across real boards it
 * runs from about 4,600 points to over 110,000, against daily scores in the
 * low thousands. Printed bare it reads as a target that everybody missed, so
 * it is given its scale — how many words it is spread across, and what the
 * day actually produced.
 *
 * THE COMPARISON IS A NUMBER, NOT A PERCENTAGE. The first version said "the
 * day's best took 4%", which is true, is what the arithmetic gives, and is a
 * horrible thing to show somebody who had a good round. The two scores side
 * by side say the same thing without grading anyone.
 */
export default function DayAnswers({ board, stats, skin, foundBy, topScore }) {
  if (!stats || !Array.isArray(board)) return null;
  const { longest, maxScore, wordCount } = stats;
  // A board with no words at all is not a thing the dice can really produce,
  // but a dictionary that failed to load would look exactly like one, and a
  // card claiming the board was worth nothing is worse than no card.
  if (!longest || !maxScore) return null;

  return (
    <>
      <div className="dg-result-card" style={{ marginBottom: 16 }}>
        <div className="dg-result-title">What this board was worth</div>
        <div className="wh-best-word">{maxScore.toLocaleString()}</div>
        <p className="wh-best-note">
          every word on the grid — {wordCount.toLocaleString()} of them.
          {topScore > 0 && <> The day&apos;s best score was {topScore.toLocaleString()}.</>}
        </p>
      </div>
      {/* The same card the for-fun results use, so the trace is drawn by the
          one component that knows how — and wears the player's board skin. */}
      <BestWordBoard board={board} best={longest} skin={skin} foundBy={foundBy} />
    </>
  );
}
