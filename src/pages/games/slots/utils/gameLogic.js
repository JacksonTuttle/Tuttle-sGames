/**
 * gameLogic.js — Tuttle Slot Time: a 5-reel × 3-row slot machine,
 * pure-function engine mirroring Craps'/Roulette's shape. Every spin is
 * independent: the outcome (reel stops, line wins, bonus prizes) is fully
 * decided the instant Spin is tapped — the reel animation and the bonus
 * pick-em screen are pure reveal theater on top of an already-resolved
 * result, same fairness architecture as DiceRollOverlay/WheelSpinOverlay.
 *
 * Payout model (documented, deliberate):
 *  - 9 fixed paylines, always all active — no line selection. The bet is
 *    the TOTAL bet, split evenly across the lines, so a line win pays
 *    PAYTABLE[symbol][count] × (bet ÷ 9) — exactly how real multi-line
 *    slots work, and the only model where these multipliers produce a
 *    sane return. (Paying 10-500× the *total* bet per line across nine
 *    simultaneous lines would return several times the wager on average.)
 *  - Wins pay left-to-right consecutive from reel 1 only; no wilds.
 *  - Two scatter features, both counted ANYWHERE on the grid (not lines):
 *    3+ turtles start the FREE SPINS bonus (10 spins, line wins doubled,
 *    2+ turtles during a free spin add more), and 3+ coin symbols open
 *    the pick-em COIN BONUS (pick 3 of 9 to reveal prizes). If both land
 *    on one spin (vanishingly rare), free spins take priority and the
 *    coins are ignored. Coins never pay on a line.
 *  - Total payout of any one spin/feature chain is capped at 500 × bet
 *    (a full screen of turtles pays exactly this), which keeps the
 *    Firestore rule's balance-scaled bound truthful.
 */

// ── SYMBOLS & PAYTABLE ───────────────────────────────────────────────────────

// display: emoji for picture symbols, styled text glyph for card ranks.
export const SYMBOLS = {
  turtle: { display: '🐢', name: 'Turtle', kind: 'emoji' },
  coin:   { display: '🪙', name: 'Coin', kind: 'emoji' },
  chest:  { display: '💰', name: 'Treasure Chest', kind: 'emoji' },
  anchor: { display: '⚓', name: 'Anchor', kind: 'emoji' },
  ring:   { display: '🛟', name: 'Life Ring', kind: 'emoji' },
  jackpot: { display: '💎', name: 'Diamond', kind: 'emoji' },
  A:  { display: 'A',  name: 'Ace',   kind: 'rank', color: '#e05252' },
  K:  { display: 'K',  name: 'King',  kind: 'rank', color: '#e08b3a' },
  Q:  { display: 'Q',  name: 'Queen', kind: 'rank', color: '#a06be0' },
  J:  { display: 'J',  name: 'Jack',  kind: 'rank', color: '#4f83e0' },
  10: { display: '10', name: 'Ten',   kind: 'rank', color: '#4fc06a' },
};

// Multiplier of the LINE bet (total bet ÷ 9) for a left-to-right run of
// 3/4/5 on a payline. Numbers match the cabinet art exactly. The coin
// scatter is deliberately absent — it only triggers the pick-em bonus.
export const PAYTABLE = {
  // THE HOUSE EDGE COMES OFF HERE, which is where a slot's edge belongs.
  //
  // The machine measured 116-150% return depending on stake — it paid out more
  // than it took, at every stake, which is not a generous slot but a coin
  // faucet with a lever. The features are what people play FOR, so the
  // correction is taken from the constant drip instead: the low symbols are
  // down about a fifth, and a spin feels no different one at a time.
  //
  // THE TURTLE ROW IS DELIBERATELY UNTOUCHED. It is the headline prize, and a
  // full screen of turtles is what makes MAX_WIN_MULT exactly true — nine
  // lines at 500 times the line bet is 500 times the total bet. Trimming it
  // would have quietly made the advertised ceiling unreachable.
  //
  // A tenth off, not a fifth: the first attempt at this cut them by about a
  // fifth and landed the machine at 81%, which is a worse mistake in the other
  // direction. These are play-money coins whose only use is the shop.
  turtle: { 3: 50, 4: 150, 5: 500 },
  chest:  { 3: 28, 4: 90,  5: 225 },
  anchor: { 3: 22, 4: 72,  5: 180 },
  ring:   { 3: 18, 4: 55,  5: 135 },
  A:  { 3: 13, 4: 36, 5: 90 },
  K:  { 3: 13, 4: 36, 5: 90 },
  Q:  { 3: 9, 4: 27, 5: 68 },
  J:  { 3: 9, 4: 27, 5: 68 },
  10: { 3: 9, 4: 27, 5: 68 },
};

// Hard ceiling on any single spin's total payout, as a multiple of the
// total bet (see doc-comment above).
export const MAX_WIN_MULT = 500;

export const BET_OPTIONS = [1, 5, 10, 25, 50, 100, 250, 500];

export const NUM_REELS = 5;
export const NUM_ROWS = 3;

// ── REELS ────────────────────────────────────────────────────────────────────

// Symbol counts per 40-entry reel strip. Turtle (free-spins trigger + top
// prize) and coin (pick-em trigger) are the rarest; low card ranks the
// most common. Each reel favors DIFFERENT symbols so the same symbol
// rarely lines up across reels — this de-correlation is what controls
// the hit frequency.
const REEL_WEIGHTS = [
  { Q: 9, J: 9, 10: 8, A: 2, K: 3, anchor: 2, ring: 2, chest: 1, turtle: 2, coin: 2 },
  { J: 9, 10: 8, Q: 9, K: 2, A: 3, ring: 2, chest: 2, anchor: 2, turtle: 2, coin: 1 },
  { 10: 9, Q: 9, J: 8, K: 3, A: 2, chest: 2, anchor: 2, ring: 1, turtle: 2, coin: 2 },
  { K: 4, 10: 8, Q: 8, J: 8, A: 3, ring: 3, anchor: 2, chest: 1, turtle: 2, coin: 1 },
  { A: 4, 10: 8, Q: 8, J: 8, K: 3, anchor: 3, ring: 3, chest: 1, turtle: 1, coin: 1 },
];

/** Expands a weight map into a 40-entry strip with each symbol's copies
 *  spread evenly (no clumps — a clump would put 3 of a kind in one
 *  reel's visible window far too often). Deterministic. */
function buildStrip(weights) {
  const placed = [];
  for (const [sym, count] of Object.entries(weights)) {
    for (let i = 0; i < count; i++) {
      placed.push({ sym, pos: ((i + 0.5) / count) * 40 });
    }
  }
  placed.sort((a, b) => a.pos - b.pos);
  return placed.map(p => p.sym);
}

export const REEL_STRIPS = REEL_WEIGHTS.map(buildStrip);

// ── PROGRESSIVE JACKPOT (the diamond symbol) ─────────────────────────────────
// A diamond can land on ANY cell, independent of the normal reel strips — a
// tiny per-cell chance overlaid after the strip spins (below), so it never
// dilutes the carefully-tuned odds of the existing symbols/RTP. Diamonds
// never pay on a line (pure trigger, like coins — evaluateSpin's payline
// loop already skips any symbol absent from PAYTABLE). How many land
// anywhere on the screen this spin decides the tier: 3 = Mini or Minor
// (Minor is the rarer of the two — the split is resolved separately, see
// resolveJackpotTier), 4 = Major, 5 = the big progressive Jackpot.
// ── THE ODDS THEMSELVES LIVE IN functions/lib/slotsJackpotOdds.js ───────────
//
// The grand tier (five diamonds, the live pot) is drawn by the rollSlotsJackpot
// Cloud Function rather than by this file — see slotsJackpot.js for why — and
// the server needs the same per-cell chance for the same bet as the reels use
// here. Two copies is the shape that drifted in firestore.rules before, so
// there is one, under functions/ because `firebase deploy` uploads only that
// directory while Vite can bundle a file from anywhere in the repository.
// Re-exported here so nothing else in the app has to know where it lives.
//
// Per-cell diamond chance at FULL odds. Tuned via Monte Carlo (see
// gameLogic.test.js) to roughly: Mini ~1-in-1000 spins, Minor ~1-in-4400,
// Major ~1-in-16000, Jackpot ~1-in-445000.
//
// JACKPOT_FULL_ODDS_BET: bet at which diamonds land at the full chance — the
// max bet. Below it the chance scales down, so **the more you bet, the better
// your jackpot odds**. Required, not flavour: the tiers pay FLAT coin amounts,
// so at a fixed chance a 1-coin spin would return ~26x on average and
// minimum-bet spamming would mint coins without limit.
//
// JACKPOT_MIN_ODDS_SHARE: the floor under that scaling. Strict proportionality
// gave a one-coin spin two diamonds once every 26,000 spins — a jackpot that
// does not exist for most of the people playing. FIVE PERCENT WAS MEASURED,
// NOT CHOSEN: 20% recreated the exploit outright (a one-coin spin at 356%
// return); at 5% the machine measures 1.20 at a one-coin bet against 1.28 at
// the top, so a small stake is never the better way to play. Re-measure if any
// of these numbers move.
export {
  JACKPOT_CELL_CHANCE, JACKPOT_FULL_ODDS_BET, JACKPOT_MIN_ODDS_SHARE,
  jackpotCellChance, grandJackpotChance,
} from '../../../../../functions/lib/slotsJackpotOdds.js';
import {
  JACKPOT_FULL_ODDS_BET, JACKPOT_CELL_CHANCE, GRAND_DIAMONDS,
} from '../../../../../functions/lib/slotsJackpotOdds.js';

/**
 * DIAMONDS LAND TWICE AS OFTEN DURING FREE SPINS.
 *
 * They already appeared on free-spin grids — the runner has always used the
 * ordinary spin — but nothing ever read them: evaluateFreeSpin returned line
 * wins and retriggers and no jackpot level at all, so a screen full of diamonds
 * during the bonus was decoration and paid nothing. Doubling the rate without
 * also scoring them would have doubled a decoration.
 *
 * So free spins now roll diamonds at twice the rate AND award the tier. It is
 * the one place in the game where the two best things can happen at once, which
 * is what a bonus round should feel like.
 */
export const FREE_SPIN_JACKPOT_MULT = 2;

// jackpotCellChance (re-exported above) is SCALED BY THE SQUARE ROOT OF THE
// BET, and that is a correction rather than a flourish: a tier needs TWO
// diamonds out of fifteen cells, so its chance goes as roughly p squared, and
// scaling p linearly doubled the stake and QUADRUPLED the payout — jackpots
// were 1.2% of turnover at a 25-coin bet and 46% at 500, so max bet was not a
// preference, it was arbitrage. With p proportional to the root, the value per
// coin wagered is flat, which is what the design always said it was.

/**
 * THE REELS' DIAMOND ODDS ARE FLAT NOW - the same at a 1-coin bet as at 500.
 *
 * They were scaled by the root of the bet because the tier PRIZES were flat
 * coin amounts, and a flat prize at flat odds is farmable at one coin a spin.
 * The prizes are multiples of the bet now (JACKPOT_TIER_MULT), so the value
 * per coin wagered is flat by construction and the odds no longer have to
 * carry that job. The GRAND is the exception and keeps jackpotCellChance's
 * scaling: it is a flat pot, drawn by the server per paid spin, and its odds
 * must still follow the stake for the same old reason.
 */
export function reelDiamondChance(oddsMult = 1) {
  return Math.min(1, JACKPOT_CELL_CHANCE * Math.max(0, oddsMult));
}

function overlayJackpotSymbols(grid, bet, oddsMult = 1) {
  void bet;   // kept in the signature; the reels no longer read it - see above
  const p = reelDiamondChance(oddsMult);
  return grid.map(reel => reel.map(sym => (Math.random() < p ? 'jackpot' : sym)));
}

/** Random stop per reel → the visible 5×3 grid, with NO diamond overlay.
 *  Used by the guaranteed bonus purchases, which must deliver exactly the
 *  feature that was paid for (a stray jackpot tier would take priority in
 *  evaluateSpin and swallow the purchased bonus). */
function spinReelsNoJackpot() {
  const stops = REEL_STRIPS.map(strip => Math.floor(Math.random() * strip.length));
  return { stops, grid: gridForStops(stops) };
}

/** Random stop per reel → the visible 5×3 grid. grid[reel][row], row 0 = top.
 *  `bet` only affects the diamond overlay odds (see jackpotCellChance); the
 *  reel strips themselves are identical at every stake. Defaults to full
 *  jackpot odds so callers that don't care about jackpots (tests, the
 *  free-spin loop, which inherits the triggering bet) behave predictably. */
export function spinReels(bet = JACKPOT_FULL_ODDS_BET, oddsMult = 1) {
  const { stops, grid } = spinReelsNoJackpot();
  return { stops, grid: overlayJackpotSymbols(grid, bet, oddsMult) };
}

export function countDiamonds(grid) {
  let n = 0;
  for (const reel of grid) for (const sym of reel) if (sym === 'jackpot') n++;
  return n;
}

/**
 * The spin the LIVE machine makes: spinReels, minus the grand tier.
 *
 * spinReels above is the whole model of the machine and the tests measure it
 * as such — five diamonds included. But the phone is no longer allowed to
 * decide the pot: the rollSlotsJackpot Cloud Function draws that tier for
 * every paid spin (at grandJackpotChance, the exact binomial of five-or-more
 * from this overlay), pays it, and the phone paints the five diamonds
 * afterwards with withGrandDiamonds. A grid that ALSO rolled five locally
 * would show a pot win the server never paid, so the live spin re-rolls the
 * one-in-eleven-million screen away. Conditioned on "fewer than five", every
 * other outcome keeps exactly its distribution.
 */
export function spinReelsLive(bet = JACKPOT_FULL_ODDS_BET, oddsMult = 1) {
  for (;;) {
    const spun = spinReels(bet, oddsMult);
    if (countDiamonds(spun.grid) < GRAND_DIAMONDS) return spun;
  }
}

/** The server said the pot is won: put five diamonds on the reels — one per
 *  reel, so the screen reads the way a natural five-diamond spin would. */
export function withGrandDiamonds(grid) {
  return grid.map((reel) => {
    if (reel.includes('jackpot')) return reel;
    const next = [...reel];
    next[Math.floor(Math.random() * NUM_ROWS)] = 'jackpot';
    return next;
  });
}

export function gridForStops(stops) {
  return stops.map((stop, r) => {
    const strip = REEL_STRIPS[r];
    return [0, 1, 2].map(row => strip[(stop + row) % strip.length]);
  });
}

// ── PAYLINES ─────────────────────────────────────────────────────────────────

// Row index per reel (0 = top, 1 = middle, 2 = bottom) — the 9 classic lines.
export const PAYLINES = [
  [1, 1, 1, 1, 1], // middle
  [0, 0, 0, 0, 0], // top
  [2, 2, 2, 2, 2], // bottom
  [0, 1, 2, 1, 0], // V
  [2, 1, 0, 1, 2], // inverted V
  [0, 0, 1, 2, 2], // stairs down
  [2, 2, 1, 0, 0], // stairs up
  [1, 0, 1, 2, 1], // hump top
  [1, 2, 1, 0, 1], // hump bottom
];

// ── SPIN RESOLUTION ──────────────────────────────────────────────────────────

/** Coin payout for one winning line at the given total bet. */
export function linePayout(symbol, count, bet) {
  return Math.max(1, Math.round((PAYTABLE[symbol][count] * bet) / PAYLINES.length));
}

/**
 * Evaluates a spun grid against every payline at the given total bet.
 * Returns { lineWins, turtleCount, freeSpinsTriggered, coinCount,
 * pickEmTriggered, totalWin } — totalWin is line wins only (features
 * settle separately), capped at MAX_WIN_MULT × bet. If both features
 * land at once, free spins win and the coins are ignored.
 */
export function evaluateSpin(grid, bet) {
  const lineWins = [];
  let total = 0;

  PAYLINES.forEach((rows, lineIdx) => {
    const first = grid[0][rows[0]];
    if (!PAYTABLE[first]) return; // coin scatter — never a line pay
    let count = 1;
    while (count < NUM_REELS && grid[count][rows[count]] === first) count++;
    if (count >= 3) {
      const amount = linePayout(first, count, bet);
      lineWins.push({ line: lineIdx, symbol: first, count, amount });
      total += amount;
    }
  });

  let turtleCount = 0, coinCount = 0, jackpotCount = 0;
  for (const reel of grid) {
    for (const sym of reel) {
      if (sym === 'turtle') turtleCount++;
      else if (sym === 'coin') coinCount++;
      else if (sym === 'jackpot') jackpotCount++;
    }
  }

  // A jackpot-tier spin still takes priority over both features: it is its own
  // celebration and its own settlement path, and stacking a pot win with a
  // ten-spin bonus round is a mess to present.
  //
  // FREE SPINS AND THE COIN BONUS NO LONGER CANCEL EACH OTHER. They used to —
  // three turtles beat three coins and the coins were dropped — which meant the
  // best spin in the base game paid LESS than a worse one, silently. Landing
  // both is rare and the whole point of it being rare is that it should pay
  // twice. They are settled in sequence: the pick-em first, then the free
  // spins (see SlotsGame).
  const jackpotLevel = jackpotLevelForCount(jackpotCount);
  const freeSpinsTriggered = !jackpotLevel && turtleCount >= 3;
  return {
    lineWins,
    turtleCount,
    freeSpinsTriggered,
    coinCount,
    pickEmTriggered: !jackpotLevel && coinCount >= 3,
    jackpotCount,
    jackpotLevel,
    totalWin: Math.min(total, MAX_WIN_MULT * bet),
  };
}

// Deterministic count → level. 3 diamonds is just 'triple' here because
// which of Mini/Minor it becomes is decided randomly (resolveJackpotTier)
// — kept OUT of evaluateSpin so it stays pure/deterministic for tests, the
// same reason rollBonusPrizes' randomness lives outside evaluateSpin too.
function jackpotLevelForCount(count) {
  // ONE TIER PER DIAMOND COUNT, each about ten times the last.
  //
  // It was 2 -> Mini or Minor (a coin flip), 3 or 4 -> Major, 5 -> the pot,
  // with flat prizes of 1,500 / 3,800 / 14,000 beside a pot that runs to
  // 25,000,000 - "the values of the mini/minor/major jackpots need to be
  // relooked at, they seem way too low, like when comparing to the grand
  // jackpot". They were, and the ladder had no rungs: four diamonds paid the
  // same as three. Now 2 -> Mini, 3 -> Minor, 4 -> Major, 5 -> the pot, at
  // 1 in 165, 1 in 4,700, 1 in 195,000 and 1 in 11,000,000 spins (flat reel
  // odds; the grand's odds still scale with the bet), paying 4x, 40x, 600x
  // the bet, then the pot. The top tier deliberately stays at five.
  if (count >= 5) return 'jackpot';
  if (count === 4) return 'major';
  if (count === 3) return 'minor';
  if (count === 2) return 'mini';
  return null;
}

/**
 * The three fixed tiers, as MULTIPLES OF THE BET. The fourth, 'jackpot', pays
 * the live progressive pot instead (see resolveJackpotTier).
 *
 * WHY MULTIPLES, AND WHY THESE. Flat amounts made the tiers meaningless next
 * to the pot at any bet and forced the reel odds to scale with the stake so a
 * one-coin spin could not farm them. Multiples read the way a real cabinet's
 * ladder does - Mini, Minor, Major, Grand, each a step up - at every stake,
 * and let the reel odds be the same for everyone. At the top bet of 500 that
 * is 2,000 / 20,000 / 300,000 under a pot of 1,000,000 to 25,000,000.
 *
 * The numbers are set by the RTP case in gameLogic.test.js, not by taste: with
 * diamonds landing at twice the rate inside the free spins, every tier is
 * worth more there than in the base game, and these are the largest multiples
 * at which the machine still returns less than it takes at every stake.
 */
export const JACKPOT_TIER_MULT = { mini: 4, minor: 40, major: 600 };

/** How many diamonds each tier is, for the cards that celebrate one. */
export const JACKPOT_TIER_DIAMONDS = { mini: 2, minor: 3, major: 4, jackpot: 5 };

/** What a tier pays at a given bet. */
export function tierAmount(tier, bet) {
  return JACKPOT_TIER_MULT[tier] * Math.max(0, Math.round(bet || 0));
}

/** Resolves an evaluateSpin() jackpotLevel into the actual tier + coin
 *  amount won - call once at spin-resolution time (not inside evaluateSpin,
 *  see above). `currentJackpotAmount` is the live shared pot, only read for
 *  the 'jackpot' level; `bet` is the spin's bet (the TRIGGERING bet inside
 *  the free spins, which is also what the rules read as slotsLastBet).
 *  Returns { tier, amount } or null if no jackpot level was reached. */
export function resolveJackpotTier(level, currentJackpotAmount, bet) {
  if (!level) return null;
  if (level === 'jackpot') return { tier: 'jackpot', amount: currentJackpotAmount };
  return { tier: level, amount: tierAmount(level, bet) };
}

// ── FREE SPINS (the turtle bonus) ────────────────────────────────────────────

export const FREE_SPINS_COUNT = 10;
export const FREE_SPIN_WIN_MULT = 2;   // every free-spin win is DOUBLED

/** The word the screen uses for FREE_SPIN_WIN_MULT.
 *
 *  Exported rather than typed into the page because it has already drifted
 *  once: the multiplier came down from 3 to 2 and both the sign over the reels
 *  and the rules card went on promising TRIPLED wins. A game that advertises
 *  three times and pays two is lying to the player, however small the number. */
export const FREE_SPIN_WIN_WORD =
  { 2: 'DOUBLED', 3: 'TRIPLED', 4: 'QUADRUPLED' }[FREE_SPIN_WIN_MULT]
  || `${FREE_SPIN_WIN_MULT}×`;
export const RETRIGGER_TURTLES = 2;    // 2+ turtles during a free spin retriggers

/**
 * Extra free spins by turtle count on a free spin. This used to be a flat
 * +2 for ANY count of 2 or more, which made landing 3, 4 or 5 turtles feel
 * identical to the bare minimum — the exact opposite of how the base game
 * treats 3 turtles (its headline trigger). The ladder now escalates hard,
 * so a big turtle screen during the bonus is a real event.
 */
export const RETRIGGER_TABLE = { 2: 2, 3: 5, 4: 8, 5: 12 };

/** Extra spins awarded for `turtleCount` turtles on a free spin (0 if none). */
export function retriggerSpins(turtleCount) {
  if (turtleCount < RETRIGGER_TURTLES) return 0;
  return RETRIGGER_TABLE[Math.min(turtleCount, 5)] ?? RETRIGGER_TABLE[5];
}

/** One free spin at the triggering bet: line wins doubled, plus any
 *  retrigger, plus - since 2.110 - the COIN BONUS.
 *
 *  Coins used to do nothing here, and it was documented as such. "If someone
 *  gets the 3 coins during the free spins they don't get the coin bonus... I
 *  feel like they should." They should: three coins is the game's other
 *  headline trigger, and a screen that pays it everywhere except inside the
 *  bonus round teaches players that the bonus is where good spins go to be
 *  ignored. The pick-em opens mid-round, its coins join the round's total
 *  (undoubled - the doubling is for line wins), and the round carries on.
 *  Like the retrigger, a diamond tier does not cancel it: the round is
 *  already paid for. */
export function evaluateFreeSpin(grid, bet) {
  const base = evaluateSpin(grid, bet);
  return {
    coinCount: base.coinCount,
    pickEmTriggered: base.coinCount >= 3,
    lineWins: base.lineWins.map(w => ({ ...w, amount: w.amount * FREE_SPIN_WIN_MULT })),
    totalWin: Math.min(base.totalWin * FREE_SPIN_WIN_MULT, MAX_WIN_MULT * bet),
    // The paytable figure BEFORE the multiplier, so the screen can show the
    // doubling as a sum ("60 x 2") instead of asserting it in a caption.
    baseWin: base.totalWin,
    turtleCount: base.turtleCount,
    extraSpins: retriggerSpins(base.turtleCount),
    // DIAMONDS PAY IN HERE TOO. They landed on these grids before and were
    // simply never read, so the feature existed on screen and nowhere else.
    //
    // A tier does NOT cancel the retrigger, which is the opposite of the base
    // game's rule. There a jackpot spin swallows the free-spins trigger because
    // a pot win and a ten-spin round are two celebrations fighting for one
    // screen; here the round is already running and already paid for, so the
    // diamonds are simply an extra payout on top of a spin that also happens to
    // extend it. Taking the retrigger away would make the best possible screen
    // in the game pay less than a worse one — the exact bug that stopped free
    // spins and the coin bonus cancelling each other.
    jackpotCount: base.jackpotCount,
    jackpotLevel: base.jackpotLevel,
  };
}

// ── COIN BONUS (the pick-em, triggered by 3+ coin scatters) ──────────────────

// Coin-prize multipliers (of the total bet) hidden behind the coins. One
// of the 9 slots is always the 🔄 AGAIN prize instead — reveal it among
// your 3 picks (a 1-in-3 chance) and a whole fresh round starts for free.
// With that retrigger chain (expected ~1.5 rounds) plus the rare 50× coin
// below, an average bonus pays roughly 21× the bet.
export const BONUS_MULTS = [1, 1, 2, 2, 2, 3, 3, 4, 5, 6, 8];

// The 50× coin — the big one hiding in the pick-em. Any given coin slot has
// BONUS_JACKPOT_CHANCE of being it instead of a normal BONUS_MULTS draw, so
// it shows up in a minority of bonus rounds and is a genuine find rather
// than an expected part of the payout.
export const BONUS_JACKPOT_MULT = 50;
export const BONUS_JACKPOT_CHANCE = 0.02;

/**
 * Pre-rolls one round's 9 prizes at trigger time (the pick-em reveal is
 * theater — same fairness stance as the dice/wheel): 8 coin prizes plus
 * exactly one AGAIN prize at a random position.
 * Prize shape: { kind: 'coins', amount } | { kind: 'again' }.
 */
export function rollBonusPrizes(bet) {
  const prizes = Array.from({ length: 9 }, () => {
    const mult = Math.random() < BONUS_JACKPOT_CHANCE
      ? BONUS_JACKPOT_MULT
      : BONUS_MULTS[Math.floor(Math.random() * BONUS_MULTS.length)];
    return { kind: 'coins', amount: mult * bet, mult };
  });
  prizes[Math.floor(Math.random() * 9)] = { kind: 'again' };
  return prizes;
}

/** Coin total of the picked prizes (the AGAIN prize itself pays nothing —
 *  it pays in the extra round it grants). */
export function pickSum(prizes, pickedIndexes) {
  return pickedIndexes.reduce((sum, i) =>
    sum + (prizes[i]?.kind === 'coins' ? prizes[i].amount : 0), 0);
}

/** True if the picks uncovered the AGAIN prize — a free extra round. */
export function pickedAgain(prizes, pickedIndexes) {
  return pickedIndexes.some(i => prizes[i]?.kind === 'again');
}

/** Clamps the accumulated bonus winnings to the spin-wide payout ceiling:
 *  line wins already paid toward the cap, the bonus fills the remainder. */
export function clampBonusWin(raw, bet, lineWin) {
  return Math.max(0, Math.min(raw, MAX_WIN_MULT * bet - lineWin));
}

// ── BONUS PURCHASES ──────────────────────────────────────────────────────────
// Both prices scale with the bet denomination and sit a little above their
// feature's measured expected value — about 15x the bet for free spins and 17x
// for the pick-em — so buying is a convenience, not a money printer, and the
// house keeps its edge on the transaction. Same idea as real slots' "bonus buy"
// and "ante bet" options. Re-measure these whenever either feature is re-tuned:
// a price left behind after a payout cut turns a convenience into a penalty.

/** Buy Bonus: pay 18× the bet for a spin guaranteed to trigger FREE SPINS.
 *
 *  REPRICED WHEN THE FEATURE'S VALUE CAME DOWN. Free spins pay tripled wins no
 *  longer — they pay double — so a session is worth about 15x the bet where it
 *  used to be 20. Left at 24 the buy was a 63% markup, which is not a
 *  convenience, it is a penalty for using a button the game offers. */
export const BONUS_BUY_MULT = 18;

/** Turtle Boost: pay 6× the bet per spin for a big turtle-odds boost —
 *  roughly a 1-in-4 chance of free spins instead of ~1-in-38. */
export const BOOST_COST_MULT = 6;
export const BOOST_TURTLE_CHANCE = 0.35;

/** A Turtle Boost spin: each reel independently swaps one visible cell to
 *  a turtle with BOOST_TURTLE_CHANCE — "highly likely", not guaranteed. */
export function spinReelsBoosted(bet) {
  const { stops, grid } = spinReelsLive(bet);
  const boosted = grid.map(reel => {
    if (Math.random() >= BOOST_TURTLE_CHANCE) return reel;
    const next = [...reel];
    next[Math.floor(Math.random() * NUM_ROWS)] = 'turtle';
    return next;
  });
  return { stops, grid: boosted };
}

/** A Buy Bonus spin: 3 random distinct reels each get a turtle placed on a
 *  random row, guaranteeing the 3-turtle trigger (more can land naturally). */
export function spinReelsForcedBonus() {
  const { stops, grid } = spinReelsNoJackpot();
  const reels = [0, 1, 2, 3, 4];
  for (let i = 0; i < 3; i++) {
    const pick = Math.floor(Math.random() * reels.length);
    const r = reels.splice(pick, 1)[0];
    const next = [...grid[r]];
    next[Math.floor(Math.random() * NUM_ROWS)] = 'turtle';
    grid[r] = next;
  }
  return { stops, grid };
}

/** Admin test tool: forces exactly `count` diamonds onto distinct reels so
 *  a specific jackpot tier can be triggered on demand (3 = Mini/Minor pool,
 *  4 = Major, 5 = the progressive Jackpot). Not reachable in normal play —
 *  only wired to the admin-only buttons on the Slots screen. */
export function spinReelsForcedJackpot(count) {
  // No-overlay base so `count` is exact rather than a floor.
  const { stops, grid } = spinReelsNoJackpot();
  const reels = [0, 1, 2, 3, 4];
  for (let i = 0; i < Math.min(count, NUM_REELS); i++) {
    const pick = Math.floor(Math.random() * reels.length);
    const r = reels.splice(pick, 1)[0];
    grid[r][Math.floor(Math.random() * NUM_ROWS)] = 'jackpot';
  }
  return { stops, grid };
}

/**
 * Buy Coin Bonus: pay 21× the bet for a spin guaranteed to show 3+ coins.
 *
 * THE PRICE MUST SIT ABOVE WHAT THE FEATURE PAYS, or buying it on repeat is
 * strictly +EV and the button is a coin printer. What it pays is
 * PICK_EM_EXPECTED_MULT below — 17.19× — so 21 is a 22% margin, in line with
 * BONUS_BUY_MULT's.
 *
 * THIS COMMENT USED TO SAY 26×, on a constant that is 21, and claimed the
 * feature averaged ≈21× bet against a measured 17.19×. Both numbers were
 * wrong in the same direction, which is the dangerous one: read at face value
 * they say the price is barely above the payout when it is comfortably above,
 * and the obvious "fix" would have been to put the price up on a feature that
 * is priced correctly. That is why the figure is now derived from the game's
 * own constants and pinned by a test instead of written down by hand.
 */
export const COIN_BUY_MULT = 21;

/**
 * What one Coin Bonus is worth, in bets — closed form, from the constants
 * above, so it cannot drift away from the feature it describes.
 *
 *   1.5      rounds, because exactly one of the 9 prizes is AGAIN and 3 are
 *            picked, so a round retriggers 1 time in 3: 1/(1 - 1/3)
 *   × 8/3    coin prizes picked per round: 3 picks × 8 of 9 slots paying
 *   × E[m]   what a coin is worth: the 2% chance of the 50× one, and the
 *            BONUS_MULTS table the other 98% of the time
 */
export const PICK_EM_EXPECTED_MULT =
  1.5 * (8 / 3) * ((1 - BONUS_JACKPOT_CHANCE)
    * (BONUS_MULTS.reduce((a, b) => a + b, 0) / BONUS_MULTS.length)
    + BONUS_JACKPOT_CHANCE * BONUS_JACKPOT_MULT);

/** A Buy Coin Bonus spin — same forcing trick with coins. In the rare case
 *  the natural grid also has 3+ turtles, free spins take priority and the
 *  buyer gets those instead (comparable value, happy accident). */
export function spinReelsForcedCoins() {
  const { stops, grid } = spinReelsNoJackpot();
  const reels = [0, 1, 2, 3, 4];
  for (let i = 0; i < 3; i++) {
    const pick = Math.floor(Math.random() * reels.length);
    const r = reels.splice(pick, 1)[0];
    const next = [...grid[r]];
    next[Math.floor(Math.random() * NUM_ROWS)] = 'coin';
    grid[r] = next;
  }
  return { stops, grid };
}
