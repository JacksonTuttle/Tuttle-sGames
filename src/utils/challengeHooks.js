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
export function reportWordHuntRound(uid, points, words) {
  bumpChallenge(uid, 'whRounds', 1);
  if (words > 0) bumpChallenge(uid, 'whWords', words);
  // A 'best' metric: the highest single round today, not the sum. Three
  // 2,000-point rounds are not a 6,000-point round.
  if (points > 0) bumpChallenge(uid, 'whPoints', points);
}

/** A finished race in Daily Racer. */
export function reportRace(uid) {
  bumpChallenge(uid, 'racerRaces', 1);
}

/**
 * A finished card game. `won` and `vsHuman` come straight from
 * recordGameResult's own view of the game, so "beat a real person" means the
 * same thing to a challenge as it does to the win payout.
 */
export function reportCardGame(uid, won, vsHuman) {
  if (!won) return;
  bumpChallenge(uid, 'cardWins', 1);
  if (vsHuman) bumpChallenge(uid, 'humanWins', 1);
}

/** One loot box opened, bought or free. */
export function reportLootOpen(uid) {
  bumpChallenge(uid, 'lootOpens', 1);
}

/** One settled round of a wagering game — a hand, a spin, a roll. */
export function reportCasinoRound(uid, rounds = 1) {
  bumpChallenge(uid, 'casinoPlays', rounds);
}
