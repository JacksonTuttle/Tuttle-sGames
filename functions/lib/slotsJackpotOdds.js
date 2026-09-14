/**
 * slotsJackpotOdds.js — the diamond odds of Tuttle Slot Time, in ONE file that
 * both the browser and the Cloud Function import.
 *
 * ── WHY THIS LIVES UNDER functions/ AND THE APP REACHES ACROSS FOR IT ──────
 *
 * The grand jackpot (five diamonds, the live progressive pot) is drawn on the
 * server — see rollSlotsJackpot in functions/index.js — while the reels, the
 * line wins and the three fixed tiers are still rolled on the phone. Both
 * sides therefore need the same per-cell diamond chance for the same bet, and
 * a copy on each side is exactly the shape that drifted in firestore.rules
 * before (the growth step, the tier amounts): the two numbers agree on the
 * day they are written and nobody notices when one moves.
 *
 * So there is one copy. `firebase deploy --only functions` uploads the
 * functions/ directory and nothing outside it, which is why the file sits here
 * rather than in src/ — the server cannot import upwards, but Vite can bundle
 * a file from anywhere in the repository. gameLogic.js re-exports everything
 * below so the rest of the app never has to know.
 *
 * Nothing in here may import Node or browser APIs. It is pure arithmetic.
 */

/** The top bet, and the bet at which diamonds land at full odds. */
export const JACKPOT_FULL_ODDS_BET = 500;

/**
 * Per-cell diamond chance at FULL odds. Tuned by Monte Carlo (see
 * gameLogic.test.js) to roughly: Mini ~1-in-50 max-bet spins, Major ~1-in-780,
 * and the grand tier ~1-in-11,000,000 — see grandJackpotChance below.
 */
export const JACKPOT_CELL_CHANCE = 0.008;

/**
 * The floor under the bet scaling. Strict proportionality gave a one-coin spin
 * 1/500th of the odds, which is a jackpot that does not exist for most of the
 * people playing; a floor of 20% recreated the min-bet exploit outright. Five
 * percent was measured, not chosen — see the long note in gameLogic.js.
 */
export const JACKPOT_MIN_ODDS_SHARE = 0.05;

/** How many cells a diamond can land on: 5 reels x 3 rows. */
export const JACKPOT_CELLS = 15;

/** Diamonds needed for the grand tier. Four is Major; the pot is deliberately
 *  held at five, because a 25,000,000 pot arriving every ~16,000 max-bet spins
 *  is not a jackpot, it is an income. */
export const GRAND_DIAMONDS = 5;

/**
 * Per-cell diamond chance for a given bet.
 *
 * Scaled by the SQUARE ROOT of the bet: a tier needs two diamonds so its
 * chance goes as p squared, and linear scaling made max bet arbitrage rather
 * than a preference (46% of turnover in jackpots at 500 against 1.2% at 25).
 * With p proportional to root(bet), the value per coin wagered is flat.
 *
 * `oddsMult` is the free-spin multiplier on the phone and 1 everywhere else;
 * the result is still a probability, so it is capped at 1.
 */
export function jackpotCellChance(bet, oddsMult = 1) {
  const raw = Math.sqrt(Math.min(1, Math.max(0, bet) / JACKPOT_FULL_ODDS_BET));
  const scale = Math.max(JACKPOT_MIN_ODDS_SHARE, raw);
  return Math.min(1, JACKPOT_CELL_CHANCE * scale * Math.max(0, oddsMult));
}

/** n choose k, exactly, for the small n used here. */
function choose(n, k) {
  let out = 1;
  for (let i = 1; i <= k; i++) out = (out * (n - k + i)) / i;
  return out;
}

/** P(X >= k) for X ~ Binomial(n, p). */
export function binomialTail(n, k, p) {
  if (k <= 0) return 1;
  if (k > n || p <= 0) return 0;
  if (p >= 1) return 1;
  let total = 0;
  for (let i = k; i <= n; i++) total += choose(n, i) * p ** i * (1 - p) ** (n - i);
  return Math.min(1, total);
}

/**
 * The chance that one paid spin at `bet` shows five or more diamonds — the
 * grand tier. This is EXACTLY the distribution the phone's own overlay would
 * produce if it were still allowed to roll the pot: fifteen independent cells
 * at jackpotCellChance(bet). The server draws one uniform against this number
 * instead of fifteen, which is the same coin with fewer flips.
 */
export function grandJackpotChance(bet) {
  return binomialTail(JACKPOT_CELLS, GRAND_DIAMONDS, jackpotCellChance(bet));
}
