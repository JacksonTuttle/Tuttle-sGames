/**
 * challengeHooks.js — the one place games talk to the challenge system.
 *
 * Each function here turns something that happened in a game into metric
 * counters. Games import from this file and nothing else, so the vocabulary
 * in challenges.js has exactly one translation layer in front of it instead
 * of a `bumpChallenge('golfBirdies', 1)` scattered through five screens that
 * nobody can audit.
 *
 * Everything is fire-and-forget. A challenge counter that fails to save must
 * never hold up a result screen or cost anyone a round — bumpChallenge
 * swallows its own errors, and nothing here is awaited.
 *
 * Deliberately absent: loot boxes. They were reported here and were dropped
 * from the catalogue, so the hook went with them — a hook feeding a metric no
 * challenge asks for is dead wiring that reads like a live feature.
 *
 * Daily Racer came back, but not as it was. The old `reportRace` was exported
 * from this file and called from nowhere, which left fifteen challenges
 * quietly unfinishable. What replaced it reports what a run actually produces
 * — its sector colours — and is called from the finish handler that computes
 * them, so the two cannot drift apart.
 */
import { bumpChallenge } from './challengeProgress';

/**
 * One finished golf hole, scored (not practice). `diff` is strokes relative
 * to par — the same number the coin payout is worked out from, deliberately,
 * so the two can't disagree about what happened.
 */
export function reportGolfHole(uid, diff) {
  bumpChallenge(uid, 'golfHoles', 1);
  if (diff <= 0) bumpChallenge(uid, 'golfPars', 1);
  if (diff === -1) bumpChallenge(uid, 'golfBirdies', 1);
  if (diff === -2) bumpChallenge(uid, 'golfEagles', 1);
  // Albatross or better. A condor is rarer still and counts as one — nobody
  // holing one should be told it doesn't count.
  if (diff <= -3) bumpChallenge(uid, 'golfAlbatross', 1);
}

/** A completed round of golf, daily or weekly. */
export function reportGolfRound(uid) {
  bumpChallenge(uid, 'golfRounds', 1);
}

/** A finished Word Hunt round, on either board. */
export function reportWordHuntRound(uid, points, found = []) {
  const words = found.length;
  bumpChallenge(uid, 'whRounds', 1);
  if (words > 0) bumpChallenge(uid, 'whWords', words);
  // A 'best' metric: the highest single round today, not the sum. Three
  // 2,000-point rounds are not a 6,000-point round.
  if (points > 0) bumpChallenge(uid, 'whPoints', points);
  // Long words are where Word Hunt's scoring really lives — a 6-letter word
  // is worth eight 3-letter ones — so they're worth asking for directly.
  const long = found.filter(w => (w.word || '').length >= 6).length;
  if (long > 0) bumpChallenge(uid, 'whLongWords', long);
  const best = Math.max(0, ...found.map(w => w.points || 0));
  if (best > 0) bumpChallenge(uid, 'whBestWord', best);
}

/**
 * A finished card game. `won` and `vsHuman` come straight from
 * recordGameResult's own view of the game, so "beat a real person" means the
 * same thing to a challenge as it does to the win payout.
 */
export function reportCardGame(uid, played, won, vsHuman) {
  // Playing counts even when you lose — a challenge that only moved on a win
  // is a challenge that punishes you for the game going badly, which is not
  // what "play three games of Five Crowns" should mean.
  if (played) bumpChallenge(uid, 'cardGames', 1);
  if (!won) return;
  bumpChallenge(uid, 'cardWins', 1);
  if (vsHuman) bumpChallenge(uid, 'humanWins', 1);
}

/**
 * One settled round of a wagering game — a hand, a spin, a roll.
 *
 * Each table also counts on its own, so a challenge can ask for slots
 * specifically rather than only for "the casino". Both always move together:
 * a slots spin is a casino round too.
 *
 * Named one function per table rather than taking the metric as an argument,
 * so this file remains the only place a metric name is written down. That is
 * what lets a test prove every metric is reported by something — with the
 * names passed in from the callers, the test would have to guess where to
 * look, and a metric wired nowhere would slip through as a challenge whose
 * bar never moves.
 */
function reportTableRound(uid, table, rounds) {
  bumpChallenge(uid, 'casinoPlays', rounds);
  bumpChallenge(uid, table, rounds);
}

export const reportSlotsSpin = (uid, n = 1) => reportTableRound(uid, 'slotsSpins', n);
export const reportCrapsRoll = (uid, n = 1) => reportTableRound(uid, 'crapsRolls', n);
export const reportRouletteSpin = (uid, n = 1) => reportTableRound(uid, 'rouletteSpins', n);

/**
 * One finished Daily Racer run, and how its three sectors came out.
 *
 * PRACTICE RUNS COUNT, and that is the point rather than an oversight: the
 * official run is once a day, so challenges keyed to it alone would be
 * unattemptable for anyone who had already used theirs. `sectorColors` is the
 * same array the results screen paints, so a challenge can never credit a
 * purple the player wasn't shown.
 *
 * A PURPLE COUNTS AS A GREEN TOO, and it has to.
 *
 * The two colours are not separate achievements, they are the same one at two
 * strengths: green is beating your own best today, purple is beating the whole
 * field's — and the field includes you, so a purple has almost always beaten
 * your own best on the way past. Counting them apart meant a player who took
 * all three sectors purple made ZERO progress on "set 11 green sectors", which
 * is a challenge getting harder the better you drive. The screen still paints
 * the sector purple, because that is the prouder of the two facts.
 */
export function reportRacerRun(uid, sectorColors = []) {
  bumpChallenge(uid, 'racerRuns', 1);
  const colors = Array.isArray(sectorColors) ? sectorColors : [];
  const purple = colors.filter(c => c === 'purple').length;
  const green = colors.filter(c => c === 'green').length;
  if (purple > 0) {
    bumpChallenge(uid, 'racerPurples', purple);
    // 'best': the most in ONE run, so three separate purples don't read as a
    // perfect lap.
    bumpChallenge(uid, 'racerPurpleRun', purple);
  }
  if (green + purple > 0) bumpChallenge(uid, 'racerGreens', green + purple);
}
