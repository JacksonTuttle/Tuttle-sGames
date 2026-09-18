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
import { todayDateStr } from '../golf/dailyGolf';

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

/**
 * A completed round of golf — the daily, the weekly course, or a tournament
 * round. EVERY finished round, whatever it scored.
 *
 * It used to be called from inside the weekly "did this beat your best?"
 * branch, which made "finish a round of golf" quietly mean "finish your best
 * round yet" — so once somebody's best got good, an afternoon of golf moved
 * the bar not at all. What decides now is roundFinishPlan, which answers that
 * question apart from the scoreboard's.
 */
export function reportGolfRound(uid) {
  bumpChallenge(uid, 'golfRounds', 1);
}

/**
 * ── FOR-FUN HOLES ADD UP TO ROUNDS ──────────────────────────────────────────
 *
 * The for-fun mode deals five holes at a time and is unlimited, so it is not
 * a round and never was: it pays coins per hole against a daily cap and posts
 * no card anywhere. But somebody who plays eighteen of them has played
 * eighteen holes of golf, and being told that counts for nothing is what
 * "golf isn't counting towards the challenges" meant.
 *
 * So they are TALLIED, and every eighteen becomes one round.
 *
 * THE TALLY IS PER DAY, AND PER DEVICE. Per day because the challenges it
 * feeds reset at Central midnight and a remainder carried over would hand out
 * a cheap round the next morning. Per device because localStorage is where it
 * lives — this is a counter of holes, not a score, and the alternative is a
 * Firestore write on every for-fun hole to store a number that is thrown away
 * seventeen times out of eighteen.
 *
 * Per-hole challenges — holes, pars, birdies — still only count in scored
 * golf. That is unchanged and deliberate: this converts for-fun play into the
 * one thing it genuinely is, a quantity of golf, and nothing more.
 */
export const FUN_HOLES_PER_ROUND = 18;

const FUN_TALLY_KEY = 'golf_fun_hole_tally';

function readFunTally(date) {
  try {
    const raw = JSON.parse(localStorage.getItem(FUN_TALLY_KEY) || 'null');
    // A tally from another day is not a tally, it is yesterday's leftovers.
    return raw && raw.date === date ? Math.max(0, Number(raw.holes) || 0) : 0;
  } catch { return 0; }
}

function writeFunTally(date, holes) {
  // Private mode, a full quota, an embedded browser. A challenge counter must
  // never be able to break a golf hole, so a tally that cannot be kept is
  // simply a tally that is not kept.
  try {
    localStorage.setItem(FUN_TALLY_KEY, JSON.stringify({ date, holes }));
  } catch { /* not worth a hole */ }
}

/**
 * How many more for-fun holes until the next round credit.
 *
 * Exported so the for-fun result screen can SAY it. The tally was invisible,
 * and an invisible tally is indistinguishable from no tally at all — which is
 * exactly what "golf isn't counting towards the challenges" meant the first
 * time, and what "eagles don't count from play for fun" meant the second. The
 * rule is not the problem; nothing ever told anybody what the rule was.
 */
export function funHolesToNextRound(date = todayDateStr()) {
  return FUN_HOLES_PER_ROUND - readFunTally(date);
}

/**
 * One finished for-fun hole. Returns how many rounds it just completed —
 * normally 0, and 1 on every eighteenth.
 */
export function reportFunGolfHole(uid, date = todayDateStr()) {
  const tally = readFunTally(date) + 1;
  const rounds = Math.floor(tally / FUN_HOLES_PER_ROUND);
  writeFunTally(date, tally % FUN_HOLES_PER_ROUND);
  if (rounds > 0) bumpChallenge(uid, 'golfRounds', rounds);
  return rounds;
}

/** How many for-fun holes are banked towards the next round, for the screen
 *  to show. Reading it must never disturb it. */
export const funHolesBanked = (date = todayDateStr()) => readFunTally(date);

/**
 * Beating a real person at something that is not a card game.
 *
 * `humanWins` was bumped from exactly one place - recordGameResult, which is
 * the card games' path - so "Beat a real person" could only be finished at a
 * card table, and winning a Word Hunt room counted for nothing. A friends
 * room is the most literal reading of that challenge there is. Kept apart
 * from reportCardGame because a Word Hunt room is not a card game and must
 * not touch `cardGames` or `cardWins`; it has no win streak either, which is
 * why it cannot simply ride recordGameResult.
 */
export function reportVersusWin(uid) {
  bumpChallenge(uid, 'humanWins', 1);
}

/** A finished Word Hunt round, on any board - the daily, for fun, or a room. */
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
