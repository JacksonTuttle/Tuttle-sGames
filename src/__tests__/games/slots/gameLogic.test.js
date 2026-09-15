import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { JACKPOT_BASE, JACKPOT_CAP, JACKPOT_GROWTH_PER_DAY }
  from '../../../utils/casino/slotsJackpot';
import {
  SYMBOLS, PAYTABLE, PAYLINES, REEL_STRIPS, BET_OPTIONS, BONUS_MULTS,
  NUM_REELS, NUM_ROWS, MAX_WIN_MULT, BONUS_BUY_MULT, BOOST_COST_MULT, COIN_BUY_MULT,
  BONUS_JACKPOT_MULT, BONUS_JACKPOT_CHANCE,
  FREE_SPINS_COUNT, FREE_SPIN_WIN_MULT, RETRIGGER_TURTLES, RETRIGGER_TABLE, retriggerSpins,
  JACKPOT_CELL_CHANCE, JACKPOT_TIER_MULT, tierAmount, reelDiamondChance, JACKPOT_MIN_ODDS_SHARE,
  JACKPOT_FULL_ODDS_BET, jackpotCellChance, FREE_SPIN_JACKPOT_MULT,
  spinReels, gridForStops, evaluateSpin, evaluateFreeSpin, linePayout,
  rollBonusPrizes, pickSum, pickedAgain, clampBonusWin, resolveJackpotTier,
  spinReelsBoosted, spinReelsForcedBonus, spinReelsForcedCoins, spinReelsForcedJackpot,
} from '../../../pages/games/slots/utils/gameLogic';

// Builds a 5×3 grid (grid[reel][row]) from three row-arrays written
// top/middle/bottom — reads like the machine face in the tests below.
const gridOf = (top, mid, bot) =>
  Array.from({ length: 5 }, (_, r) => [top[r], mid[r], bot[r]]);

const F = ['10', '10', '10', '10', '10']; // filler row (safe: 10 pays too, so
// tests that must NOT win use rows mixed enough that no line matches)

describe('paytable', () => {
  it('matches the cabinet art exactly', () => {
    // The low rows came down about a tenth when the machine turned out to be
    // paying more than it took at every stake — see the RTP case at the bottom
    // of this file, which is the one that decides whether these are right.
    expect(PAYTABLE.turtle).toEqual({ 3: 50, 4: 150, 5: 500 });
    expect(PAYTABLE.chest).toEqual({ 3: 28, 4: 90, 5: 225 });
    expect(PAYTABLE.anchor).toEqual({ 3: 22, 4: 72, 5: 180 });
    expect(PAYTABLE.ring).toEqual({ 3: 18, 4: 55, 5: 135 });
    expect(PAYTABLE.A).toEqual({ 3: 13, 4: 36, 5: 90 });
    expect(PAYTABLE.K).toEqual({ 3: 13, 4: 36, 5: 90 });
    expect(PAYTABLE.Q).toEqual({ 3: 9, 4: 27, 5: 68 });
    expect(PAYTABLE.J).toEqual({ 3: 9, 4: 27, 5: 68 });
    expect(PAYTABLE['10']).toEqual({ 3: 9, 4: 27, 5: 68 });
  });

  it('KEEPS A FULL SCREEN OF TURTLES WORTH EXACTLY THE ADVERTISED CEILING', () => {
    // MAX_WIN_MULT is documented as what a full screen of turtles pays, and the
    // security rule's bound is written against it. Trimming the turtle row for
    // the house edge would have made the advertised ceiling unreachable and
    // left the claim in the header quietly false.
    expect(PAYTABLE.turtle[5] * PAYLINES.length / PAYLINES.length).toBe(MAX_WIN_MULT);
  });

  it('every paytable symbol exists in SYMBOLS and every strip symbol is known', () => {
    for (const sym of Object.keys(PAYTABLE)) expect(SYMBOLS[sym]).toBeDefined();
    for (const strip of REEL_STRIPS) {
      for (const sym of strip) expect(SYMBOLS[sym]).toBeDefined();
    }
    // The coin is a pure scatter — it must never have a line pay.
    expect(PAYTABLE.coin).toBeUndefined();
  });
});

describe('reel strips', () => {
  it('has 5 strips of 40 with no vertical 3-in-a-row clumps', () => {
    expect(REEL_STRIPS).toHaveLength(NUM_REELS);
    for (const strip of REEL_STRIPS) {
      expect(strip).toHaveLength(40);
      for (let i = 0; i < strip.length; i++) {
        const a = strip[i], b = strip[(i + 1) % 40], c = strip[(i + 2) % 40];
        expect(a === b && b === c).toBe(false);
      }
    }
  });

  it('turtle is rare: at most 2 per strip', () => {
    for (const strip of REEL_STRIPS) {
      expect(strip.filter(s => s === 'turtle').length).toBeLessThanOrEqual(2);
    }
  });

  it('gridForStops wraps around the strip end', () => {
    const grid = gridForStops([39, 39, 39, 39, 39]);
    grid.forEach((reel, r) => {
      expect(reel).toEqual([REEL_STRIPS[r][39], REEL_STRIPS[r][0], REEL_STRIPS[r][1]]);
      expect(reel).toHaveLength(NUM_ROWS);
    });
  });
});

describe('paylines', () => {
  it('is the classic 9-line set, all valid row indexes', () => {
    expect(PAYLINES).toHaveLength(9);
    const seen = new Set();
    for (const line of PAYLINES) {
      expect(line).toHaveLength(NUM_REELS);
      for (const row of line) expect([0, 1, 2]).toContain(row);
      const key = line.join(',');
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });
});

/** What a run SHOULD pay, straight off the table: the paytable multiplier
 *  times the line bet, which is the total bet split across the nine lines.
 *  Derived rather than typed, because these cases are about the payline
 *  arithmetic — left-to-right, breaks, zigzags — and hardcoding the amounts
 *  made every one of them fail the moment the paytable was re-tuned for the
 *  house edge, for a reason that had nothing to do with what they check. */
const lineAmount = (sym, count, bet) => PAYTABLE[sym][count] * (bet / PAYLINES.length);

describe('evaluateSpin', () => {
  it('pays a middle-line 3-of-a-kind at table ÷ 9 of the bet', () => {
    const grid = gridOf(
      ['A', 'Q', 'K', 'J', '10'],
      ['anchor', 'anchor', 'anchor', 'Q', 'K'],
      ['J', '10', 'A', 'K', 'Q'],
    );
    const r = evaluateSpin(grid, 90);
    const due = lineAmount('anchor', 3, 90);
    expect(r.lineWins).toEqual([{ line: 0, symbol: 'anchor', count: 3, amount: due }]);
    expect(r.totalWin).toBe(due);
    expect(r.freeSpinsTriggered).toBe(false);
  });

  it('pays 4- and 5-of-a-kind at the higher tiers', () => {
    const four = gridOf(
      ['ring', 'ring', 'ring', 'ring', 'Q'],
      ['A', 'K', 'Q', 'J', '10'],
      ['K', 'A', 'J', '10', 'chest'],
    );
    expect(evaluateSpin(four, 9).lineWins).toEqual([
      { line: 1, symbol: 'ring', count: 4, amount: lineAmount('ring', 4, 9) },
    ]);

    const five = gridOf(
      ['A', 'K', 'Q', 'J', '10'],
      ['chest', 'chest', 'chest', 'chest', 'chest'],
      ['K', 'A', 'J', '10', 'ring'],
    );
    expect(evaluateSpin(five, 9).lineWins).toEqual([
      { line: 0, symbol: 'chest', count: 5, amount: lineAmount('chest', 5, 9) },
    ]);
  });

  it('only pays left-to-right from reel 1 — a run not starting at reel 1 pays nothing', () => {
    const grid = gridOf(
      ['A', 'K', 'Q', 'J', '10'],
      ['Q', 'anchor', 'anchor', 'anchor', 'anchor'], // 4 anchors but not from reel 1
      ['K', 'A', 'J', '10', 'chest'],
    );
    expect(evaluateSpin(grid, 9).lineWins).toHaveLength(0);
  });

  it('a broken run pays only up to the break', () => {
    const grid = gridOf(
      ['A', 'J', 'Q', 'A', '10'],
      ['K', 'K', 'K', 'Q', 'K'], // K K K, broken, K again
      ['Q', 'A', 'J', '10', 'chest'],
    );
    const r = evaluateSpin(grid, 9);
    // Three, not five — the break is the whole point of the case.
    expect(r.lineWins).toEqual([
      { line: 0, symbol: 'K', count: 3, amount: lineAmount('K', 3, 9) },
    ]);
  });

  it('pays multiple lines at once and follows zigzag shapes', () => {
    // Middle row KKKKK + V-line (0,1,2,1,0) all queens.
    const grid = gridOf(
      ['Q', 'A', 'J', '10', 'Q'],
      ['K', 'Q', 'A', 'Q', 'K'],
      ['A', 'J', 'Q', 'J', '10'],
    );
    // V line: reel0 top=Q, reel1 mid=Q, reel2 bottom=Q, reel3 mid=Q, reel4 top=Q → 5 queens
    const r = evaluateSpin(grid, 9);
    expect(r.lineWins).toContainEqual({
      line: 3, symbol: 'Q', count: 5, amount: lineAmount('Q', 5, 9),
    });
  });

  it('3+ turtles anywhere trigger free spins, 2 do not', () => {
    const two = gridOf(
      ['turtle', 'A', 'K', 'Q', 'J'],
      ['10', 'Q', 'A', 'K', 'turtle'],
      ['K', 'J', '10', 'A', 'Q'],
    );
    expect(evaluateSpin(two, 9).freeSpinsTriggered).toBe(false);
    expect(evaluateSpin(two, 9).turtleCount).toBe(2);

    const three = gridOf(
      ['turtle', 'A', 'K', 'Q', 'J'],
      ['10', 'turtle', 'A', 'K', 'Q'],
      ['K', 'J', '10', 'turtle', 'A'],
    );
    expect(evaluateSpin(three, 9).freeSpinsTriggered).toBe(true);
    expect(evaluateSpin(three, 9).turtleCount).toBe(3);
  });

  it('3+ coins anywhere trigger the pick-em, and coins never pay a line', () => {
    const grid = gridOf(
      ['A', 'K', 'Q', 'J', '10'],
      ['coin', 'coin', 'coin', 'K', 'Q'], // 3 coins from reel 1 — still no line pay
      ['K', 'J', '10', 'A', 'Q'],
    );
    const r = evaluateSpin(grid, 9);
    expect(r.lineWins).toHaveLength(0);
    expect(r.coinCount).toBe(3);
    expect(r.pickEmTriggered).toBe(true);
  });

  it('WHEN TURTLES AND COINS LAND TOGETHER, BOTH FEATURES PAY', () => {
    // Reported from a real spin: three turtles and three coins, and only the
    // free spins were awarded. They used to cancel — free spins won and the
    // coins were dropped — which meant the best spin in the base game paid
    // LESS than a worse one, with nothing on screen to say so.
    const grid = gridOf(
      ['turtle', 'coin', 'K', 'Q', 'J'],
      ['coin', 'turtle', 'A', 'K', 'Q'],
      ['K', 'coin', '10', 'turtle', 'A'],
    );
    const r = evaluateSpin(grid, 9);
    expect(r.freeSpinsTriggered).toBe(true);
    expect(r.pickEmTriggered).toBe(true);
  });

  it('still lets a jackpot spin take priority over both', () => {
    // The pot has its own celebration and its own settlement path; stacking it
    // with a ten-spin bonus round is a mess to present, and it is rare enough
    // that nobody is being quietly shortchanged.
    const grid = gridOf(
      ['turtle', 'coin', 'jackpot', 'Q', 'J'],
      ['coin', 'turtle', 'jackpot', 'K', 'Q'],
      ['K', 'coin', '10', 'turtle', 'A'],
    );
    const r = evaluateSpin(grid, 9);
    expect(r.jackpotLevel).not.toBe(null);
    expect(r.freeSpinsTriggered).toBe(false);
    expect(r.pickEmTriggered).toBe(false);
  });

  it('caps the total win at 500× the bet (a full turtle screen hits it exactly)', () => {
    const allTurtles = gridOf(
      ['turtle', 'turtle', 'turtle', 'turtle', 'turtle'],
      ['turtle', 'turtle', 'turtle', 'turtle', 'turtle'],
      ['turtle', 'turtle', 'turtle', 'turtle', 'turtle'],
    );
    const r = evaluateSpin(allTurtles, 9);
    // 9 lines × (500 × 9 ÷ 9) = 4500 = 500 × bet — exactly at the cap.
    expect(r.totalWin).toBe(MAX_WIN_MULT * 9);
    expect(r.lineWins).toHaveLength(9);
  });

  it('never rounds a legitimate line win below 1 coin', () => {
    expect(linePayout('10', 3, 1)).toBeGreaterThanOrEqual(1); // 10 × 1 ÷ 9 → ≥1
  });
});

describe('jackpot', () => {
  it('one diamond is no jackpot level', () => {
    const one = gridOf(
      ['jackpot', 'A', 'K', 'Q', 'J'],
      ['10', 'Q', 'A', 'K', '9'],
      ['K', 'J', '10', 'A', 'Q'],
    );
    const r = evaluateSpin(one, 9);
    expect(r.jackpotCount).toBe(1);
    expect(r.jackpotLevel).toBe(null);
  });

  it('TWO DIAMONDS IS THE Mini/Minor LEVEL', () => {
    // Moved down from three. At three it was 1 in 780 spins at max bet and 1
    // in 390,000 at a one-coin bet, so nobody had ever hit one; at two it is
    // 1 in 52 at max bet — a tier that actually happens to people.
    const two = gridOf(
      ['jackpot', 'A', 'K', 'Q', 'J'],
      ['10', 'Q', 'A', 'K', 'jackpot'],
      ['K', 'J', '10', 'A', 'Q'],
    );
    const r = evaluateSpin(two, 9);
    expect(r.jackpotCount).toBe(2);
    expect(r.jackpotLevel).toBe('mini');
  });

  it('THREE DIAMONDS IS MINOR AND FOUR IS MAJOR - one rung per diamond', () => {
    // Three and four used to pay the same Major, so the ladder had no rung
    // between a 1-in-4,700 screen and a 1-in-195,000 one.
    const three = gridOf(
      ['jackpot', 'A', 'K', 'Q', 'J'],
      ['10', 'jackpot', 'A', 'K', 'jackpot'],
      ['K', 'J', '10', 'A', 'Q'],
    );
    const four = gridOf(
      ['jackpot', 'A', 'jackpot', 'Q', 'J'],
      ['10', 'jackpot', 'A', 'K', 'jackpot'],
      ['K', 'J', '10', 'A', 'Q'],
    );
    expect(evaluateSpin(three, 9).jackpotLevel).toBe('minor');
    expect(evaluateSpin(four, 9).jackpotLevel).toBe('major');
  });
  it('5 diamonds is the top Jackpot level', () => {
    const grid = gridOf(
      ['jackpot', 'jackpot', 'jackpot', 'jackpot', 'jackpot'],
      ['A', 'K', 'Q', 'J', '10'],
      ['K', 'J', '10', 'A', 'Q'],
    );
    const r = evaluateSpin(grid, 9);
    expect(r.jackpotCount).toBe(5);
    expect(r.jackpotLevel).toBe('jackpot');
  });

  it('diamonds never pay a line, even 5 in a row', () => {
    const grid = gridOf(
      ['jackpot', 'jackpot', 'jackpot', 'jackpot', 'jackpot'],
      ['A', 'K', 'Q', 'J', '10'],
      ['K', 'J', '10', 'A', 'Q'],
    );
    expect(evaluateSpin(grid, 9).lineWins).toHaveLength(0);
  });

  it('a jackpot level takes priority over free spins and the coin bonus on the same spin', () => {
    const grid = gridOf(
      ['jackpot', 'turtle', 'coin', 'turtle', 'jackpot'],
      ['turtle', 'jackpot', 'coin', 'K', 'Q'],
      ['coin', 'J', '10', 'turtle', 'A'],
    );
    const r = evaluateSpin(grid, 9);
    expect(r.jackpotLevel).not.toBe(null);
    expect(r.freeSpinsTriggered).toBe(false);
    expect(r.pickEmTriggered).toBe(false);
  });

  it('resolveJackpotTier: null level resolves to null', () => {
    expect(resolveJackpotTier(null, 500000, 100)).toBe(null);
  });

  it('resolveJackpotTier: EVERY FIXED TIER IS A MULTIPLE OF THE BET', () => {
    // "The values of the mini/minor/major jackpots seem way too low, like when
    // comparing to the grand jackpot." Flat amounts read as small next to a
    // pot at every stake and forced the odds to scale instead; multiples read
    // as a ladder at every stake, and the rules read the same multiples off
    // slotsLastBet.
    for (const bet of [1, 25, 100, 500]) {
      expect(resolveJackpotTier('mini', 0, bet)).toEqual({ tier: 'mini', amount: JACKPOT_TIER_MULT.mini * bet });
      expect(resolveJackpotTier('minor', 0, bet)).toEqual({ tier: 'minor', amount: JACKPOT_TIER_MULT.minor * bet });
      expect(resolveJackpotTier('major', 0, bet)).toEqual({ tier: 'major', amount: JACKPOT_TIER_MULT.major * bet });
    }
    expect(tierAmount('major', 500)).toBe(300000);
  });

  it('resolveJackpotTier: jackpot always pays the live pot amount passed in', () => {
    expect(resolveJackpotTier('jackpot', 725000, 500)).toEqual({ tier: 'jackpot', amount: 725000 });
  });

  it('never hijacks a PURCHASED bonus — forced buys carry no diamonds', () => {
    // A jackpot tier outranks free spins/pick-em in evaluateSpin, so a
    // stray diamond on a bought spin would swallow the feature the player
    // actually paid for. Forced buys must therefore never overlay one.
    for (let i = 0; i < 3000; i++) {
      for (const { grid } of [spinReelsForcedBonus(), spinReelsForcedCoins()]) {
        for (const reel of grid) expect(reel).not.toContain('jackpot');
      }
    }
  });

  it('forced-jackpot admin spins produce exactly the requested diamond count', () => {
    for (const count of [3, 4, 5]) {
      for (let i = 0; i < 200; i++) {
        const { grid } = spinReelsForcedJackpot(count);
        let jc = 0;
        for (const reel of grid) for (const sym of reel) if (sym === 'jackpot') jc++;
        expect(jc).toBe(count);
      }
    }
  });

  it('still scales diamond odds with the bet — bigger stake, better chance', () => {
    // Required for balance, not just flavour: the tiers pay FLAT coin amounts,
    // so a bet-independent chance would make expected jackpot value the same on
    // a 1-coin spin as on a 500-coin spin — i.e. a huge return for spamming
    // minimum bets. The stepper has to keep meaning something.
    expect(jackpotCellChance(JACKPOT_FULL_ODDS_BET)).toBe(JACKPOT_CELL_CHANCE);
    // Rising, and strictly so once past the floor.
    for (let i = 1; i < BET_OPTIONS.length; i++) {
      expect(jackpotCellChance(BET_OPTIONS[i]))
        .toBeGreaterThanOrEqual(jackpotCellChance(BET_OPTIONS[i - 1]));
    }
    expect(jackpotCellChance(JACKPOT_FULL_ODDS_BET))
      .toBeGreaterThan(jackpotCellChance(BET_OPTIONS[0]) * 2);
    // Never exceeds full odds, even above the top bet.
    expect(jackpotCellChance(JACKPOT_FULL_ODDS_BET * 10)).toBe(JACKPOT_CELL_CHANCE);
  });

  it('HAS A FLOOR, so a small-stakes player can still see the feature', () => {
    // Strict proportionality gave a one-coin spin 1/500th of the odds — two
    // diamonds about once every 26,000 spins. That is not a rare jackpot, it is
    // a jackpot that does not exist for most of the people playing.
    expect(jackpotCellChance(1)).toBe(JACKPOT_CELL_CHANCE * JACKPOT_MIN_ODDS_SHARE);
    expect(jackpotCellChance(BET_OPTIONS[0]))
      .toBeGreaterThanOrEqual(JACKPOT_CELL_CHANCE * JACKPOT_MIN_ODDS_SHARE);
  });

  it('KEEPS THE FLOOR WELL SHORT OF FULL ODDS, or min-bet spam mints coins', () => {
    // The floor is a compromise, not a removal. If it crept up towards 1 the
    // flat prizes would make a one-coin spin hugely profitable.
    expect(JACKPOT_MIN_ODDS_SHARE).toBeGreaterThan(0);
    expect(JACKPOT_MIN_ODDS_SHARE).toBeLessThanOrEqual(0.25);
  });

  it('a minimum-bet spin lands diamonds AS OFTEN as a maximum-bet spin', () => {
    // The reels' diamond odds are flat now (reelDiamondChance): the prizes
    // scale with the bet instead, so a 1-coin player sees a Mini as often as
    // a 500-coin player and wins a 1-coin player's Mini. This used to assert
    // the opposite - a twentieth of the odds at the floor - when the prizes
    // were flat amounts and the odds were what kept them from being farmed.
    const count = (bet) => {
      let diamonds = 0;
      const spins = 20000;
      for (let i = 0; i < spins; i++) {
        const { grid } = spinReels(bet);
        for (const reel of grid) for (const s of reel) if (s === 'jackpot') diamonds++;
      }
      return diamonds;
    };
    const expected = 15 * 20000 * JACKPOT_CELL_CHANCE;   // 2,400
    const low = count(BET_OPTIONS[0]);
    const high = count(BET_OPTIONS[BET_OPTIONS.length - 1]);
    expect(low).toBeGreaterThan(expected * 0.75);
    expect(low).toBeLessThan(expected * 1.25);
    expect(high).toBeGreaterThan(expected * 0.75);
    expect(high).toBeLessThan(expected * 1.25);
  });

  it('JACKPOT_TIER_MULT is the documented ladder', () => {
    // Multiples of the bet, each rung about ten times the last. The RTP case at
    // the bottom of this file is what decides these, not taste: with diamonds
    // at twice the rate inside the free spins, every tier is worth more there.
    expect(JACKPOT_TIER_MULT).toEqual({ mini: 4, minor: 40, major: 600 });
  });

  it('trigger rates land in the right rough ballpark and get rarer per tier (Monte Carlo, generous bounds)', () => {
    expect(JACKPOT_CELL_CHANCE).toBe(0.008);
    const N = 400000;
    let triple = 0, major = 0;
    for (let i = 0; i < N; i++) {
      const { grid } = spinReels();
      let jc = 0;
      for (const reel of grid) for (const sym of reel) if (sym === 'jackpot') jc++;
      if (jc === 3) triple++;
      else if (jc === 4) major++;
    }
    // Each tier must be strictly rarer than the one before it — asserted from
    // the binomial rather than the sample. At the tuned cell chance a 400,000
    // spin run expects about two 4-diamond screens and a fraction of a
    // 5-diamond one, so comparing raw counts was a coin toss that failed on
    // luck rather than on anything being wrong.
    const nCr = (n, k) => { let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; };
    const exactly = (k) => nCr(15, k) * JACKPOT_CELL_CHANCE ** k
      * (1 - JACKPOT_CELL_CHANCE) ** (15 - k);
    expect(exactly(3)).toBeGreaterThan(exactly(4));
    expect(exactly(4)).toBeGreaterThan(exactly(5));
    // And the sample agrees on the one tier it sees often enough to count.
    expect(triple).toBeGreaterThan(major);
    // Sanity range around the tuned JACKPOT_CELL_CHANCE (not pinned exactly
    // — just guards against someone accidentally changing it by orders of
    // magnitude). At the documented 0.008, three diamonds land around
    // 1-in-5,000 at full odds.
    const tripleRate = triple / N;
    expect(tripleRate).toBeGreaterThan(0.00005);
    expect(tripleRate).toBeLessThan(0.01);
  });
});

describe('bonus game', () => {
  it('rolls 9 prizes: exactly one AGAIN, the rest valid coin multiples of the bet', () => {
    for (let i = 0; i < 200; i++) {
      const prizes = rollBonusPrizes(10);
      expect(prizes).toHaveLength(9);
      const agains = prizes.filter(p => p.kind === 'again');
      expect(agains).toHaveLength(1);
      for (const p of prizes) {
        if (p.kind === 'coins') {
          expect([...BONUS_MULTS, BONUS_JACKPOT_MULT]).toContain(p.amount / 10);
        }
      }
    }
  });

  it('hides a rare 50× coin — present sometimes, never common', () => {
    let rounds = 0;
    const N = 4000;
    for (let i = 0; i < N; i++) {
      const prizes = rollBonusPrizes(10);
      if (prizes.some(p => p.kind === 'coins' && p.amount === BONUS_JACKPOT_MULT * 10)) rounds++;
    }
    const pct = rounds / N;
    // ~8 coin slots at BONUS_JACKPOT_CHANCE each ≈ 15% of rounds show one.
    expect(pct).toBeGreaterThan(0.05);
    expect(pct).toBeLessThan(0.40);
  });

  it('pickSum counts coins only — the AGAIN prize itself pays nothing', () => {
    const prizes = [
      { kind: 'coins', amount: 20 }, { kind: 'again' }, { kind: 'coins', amount: 50 },
      { kind: 'coins', amount: 20 }, { kind: 'coins', amount: 40 }, { kind: 'coins', amount: 80 },
      { kind: 'coins', amount: 100 }, { kind: 'coins', amount: 20 }, { kind: 'coins', amount: 30 },
    ];
    expect(pickSum(prizes, [0, 2, 6])).toBe(20 + 50 + 100);
    expect(pickSum(prizes, [0, 1, 2])).toBe(20 + 0 + 50);
    expect(pickedAgain(prizes, [0, 1, 2])).toBe(true);
    expect(pickedAgain(prizes, [0, 2, 6])).toBe(false);
  });

  it('clampBonusWin respects the spin-wide 500× cap after line wins', () => {
    expect(clampBonusWin(999999, 10, 4000)).toBe(MAX_WIN_MULT * 10 - 4000);
    expect(clampBonusWin(300, 10, 0)).toBe(300);
    expect(clampBonusWin(300, 10, MAX_WIN_MULT * 10)).toBe(0);
  });
});

/**
 * DIAMONDS DURING THE BONUS.
 *
 * They already landed on free-spin grids — the runner has always used the
 * ordinary spin, not the no-jackpot one — but evaluateFreeSpin never read them,
 * so a screen full of diamonds during the bonus paid nothing at all. The
 * feature existed on screen and nowhere else.
 *
 * Doubling the RATE without also scoring them would have doubled a decoration,
 * so both halves are checked: they land twice as often, and they pay.
 */
describe('the free-spin diamond boost', () => {
  it('DOUBLES THE PER-CELL CHANCE, exactly', () => {
    expect(FREE_SPIN_JACKPOT_MULT).toBe(2);
    for (const bet of BET_OPTIONS) {
      expect(jackpotCellChance(bet, FREE_SPIN_JACKPOT_MULT))
        .toBeCloseTo(jackpotCellChance(bet) * 2, 10);
    }
  });

  it('leaves the ordinary spin exactly where it was', () => {
    // The base game must not have moved. A default that quietly boosted every
    // spin would double the whole machine's jackpot rate, not the bonus's.
    for (const bet of BET_OPTIONS) {
      expect(jackpotCellChance(bet, 1)).toBe(jackpotCellChance(bet));
    }
  });

  it('IS STILL A PROBABILITY — never above 1, however it is multiplied', () => {
    expect(jackpotCellChance(JACKPOT_FULL_ODDS_BET, 1000)).toBeLessThanOrEqual(1);
    expect(jackpotCellChance(JACKPOT_FULL_ODDS_BET, -5)).toBe(0);
  });

  it('KEEPS THE BET SCALING, so the boost is not a way round it', () => {
    // The scaling exists because the tiers pay flat coins: without it a
    // one-coin spin returns many times its stake. A boost that ignored the bet
    // would reopen exactly that hole inside the bonus.
    const low = jackpotCellChance(BET_OPTIONS[0], FREE_SPIN_JACKPOT_MULT);
    const high = jackpotCellChance(JACKPOT_FULL_ODDS_BET, FREE_SPIN_JACKPOT_MULT);
    expect(high).toBeGreaterThan(low);
    expect(high / low).toBeCloseTo(1 / JACKPOT_MIN_ODDS_SHARE, 6);
  });

  it('ACTUALLY PUTS MORE DIAMONDS ON THE GRID', () => {
    // The constant being doubled is worth nothing if spinReels ignores it.
    const count = (mult) => {
      let n = 0;
      for (let i = 0; i < 4000; i++) {
        const { grid } = spinReels(JACKPOT_FULL_ODDS_BET, mult);
        for (const reel of grid) for (const sym of reel) if (sym === 'jackpot') n++;
      }
      return n;
    };
    const plain = count(1);
    const boosted = count(FREE_SPIN_JACKPOT_MULT);
    expect(plain).toBeGreaterThan(0);
    // 4,000 spins x 15 cells at 1.5% is ~900 diamonds, so the two are far
    // enough apart for a loose band to still be a real assertion.
    expect(boosted).toBeGreaterThan(plain * 1.5);
    expect(boosted).toBeLessThan(plain * 2.6);
  });

  it('REPORTS THE TIER, so the bonus can pay it', () => {
    const twoDiamonds = gridOf(
      ['jackpot', 'A', 'K', 'Q', 'J'],
      ['10', 'Q', 'A', 'K', 'jackpot'],
      ['K', 'J', '10', 'A', 'Q'],
    );
    const fr = evaluateFreeSpin(twoDiamonds, 90);
    expect(fr.jackpotCount).toBe(2);
    expect(fr.jackpotLevel).toBe('mini');
    expect(resolveJackpotTier(fr.jackpotLevel, null, 90).amount).toBe(JACKPOT_TIER_MULT.mini * 90);
  });

  it('reports the top tier at five, same as the base game', () => {
    const five = gridOf(
      ['jackpot', 'jackpot', 'jackpot', 'jackpot', 'jackpot'],
      ['10', 'Q', 'A', 'K', 'J'],
      ['K', 'J', '10', 'A', 'Q'],
    );
    expect(evaluateFreeSpin(five, 90).jackpotLevel).toBe('jackpot');
  });

  it('says nothing when there are no diamonds', () => {
    const none = gridOf(
      ['A', 'Q', 'K', 'J', '10'],
      ['anchor', 'anchor', 'anchor', 'Q', 'K'],
      ['J', '10', 'A', 'K', 'Q'],
    );
    expect(evaluateFreeSpin(none, 90).jackpotLevel).toBeNull();
    expect(evaluateFreeSpin(none, 90).jackpotCount).toBe(0);
  });

  it('DOES NOT LET A TIER CANCEL THE RETRIGGER — the opposite of the base game', () => {
    // In the base game a jackpot spin swallows the free-spins trigger, because
    // a pot win and a ten-spin round are two celebrations fighting for one
    // screen. In here the round is already running and already paid for, so
    // taking the retrigger away would make the best possible screen in the game
    // pay less than a worse one — the exact bug that stopped free spins and the
    // coin bonus cancelling each other.
    const both = gridOf(
      ['jackpot', 'turtle', 'K', 'Q', 'J'],
      ['jackpot', 'Q', 'A', 'turtle', 'J'],
      ['K', 'J', '10', 'A', 'Q'],
    );
    const fr = evaluateFreeSpin(both, 90);
    expect(fr.jackpotLevel).toBe('mini');
    expect(fr.turtleCount).toBe(2);
    expect(fr.extraSpins, 'the diamonds ate the retrigger').toBe(RETRIGGER_TABLE[2]);
  });

  it('still triples the line wins on a spin that also pays a tier', () => {
    const both = gridOf(
      ['anchor', 'anchor', 'anchor', 'Q', 'K'],
      ['jackpot', 'Q', 'A', 'K', 'jackpot'],
      ['J', '10', 'A', 'K', 'Q'],
    );
    const base = evaluateSpin(both, 90);
    const fr = evaluateFreeSpin(both, 90);
    expect(base.totalWin).toBeGreaterThan(0);
    expect(fr.totalWin).toBe(base.totalWin * FREE_SPIN_WIN_MULT);
    expect(fr.jackpotLevel).toBe('mini');
  });
});

describe('free spins', () => {
  const threeAnchors = gridOf(
    ['A', 'Q', 'K', 'J', '10'],
    ['anchor', 'anchor', 'anchor', 'Q', 'K'],
    ['J', '10', 'A', 'K', 'Q'],
  );

  it('doubles every line win', () => {
    const base = evaluateSpin(threeAnchors, 90);
    const free = evaluateFreeSpin(threeAnchors, 90);
    expect(free.totalWin).toBe(base.totalWin * FREE_SPIN_WIN_MULT);
    expect(free.lineWins[0].amount).toBe(base.lineWins[0].amount * FREE_SPIN_WIN_MULT);
  });

  it('2+ turtles during a free spin add extra spins, 1 does not', () => {
    const oneTurtle = gridOf(
      ['turtle', 'A', 'K', 'Q', 'J'],
      ['10', 'Q', 'A', 'K', 'J'],
      ['K', 'J', '10', 'A', 'Q'],
    );
    expect(evaluateFreeSpin(oneTurtle, 9).extraSpins).toBe(0);

    const twoTurtles = gridOf(
      ['turtle', 'A', 'K', 'Q', 'J'],
      ['10', 'Q', 'A', 'K', 'turtle'],
      ['K', 'J', '10', 'A', 'Q'],
    );
    expect(RETRIGGER_TURTLES).toBe(2);
    expect(evaluateFreeSpin(twoTurtles, 9).extraSpins).toBe(RETRIGGER_TABLE[2]);
  });

  it('scales the retrigger with the turtle count — more turtles, more spins', () => {
    // The old behaviour was a flat +2 for ANY count >= 2, which made 3, 4
    // and 5 turtles feel identical to the bare minimum.
    expect(retriggerSpins(0)).toBe(0);
    expect(retriggerSpins(1)).toBe(0);
    for (let n = 3; n <= 5; n++) {
      expect(retriggerSpins(n)).toBeGreaterThan(retriggerSpins(n - 1));
    }
    expect(retriggerSpins(2)).toBe(RETRIGGER_TABLE[2]);
    expect(retriggerSpins(5)).toBe(RETRIGGER_TABLE[5]);
    // A full turtle screen is 15 cells; anything past 5 still pays the top tier.
    expect(retriggerSpins(9)).toBe(RETRIGGER_TABLE[5]);
  });

  it('awards the scaled retrigger through evaluateFreeSpin', () => {
    const threeTurtles = gridOf(
      ['turtle', 'A', 'K', 'Q', 'J'],
      ['10', 'turtle', 'A', 'K', 'Q'],
      ['K', 'J', '10', 'turtle', 'A'],
    );
    const r = evaluateFreeSpin(threeTurtles, 9);
    expect(r.turtleCount).toBe(3);
    expect(r.extraSpins).toBe(RETRIGGER_TABLE[3]);
    expect(r.extraSpins).toBeGreaterThan(RETRIGGER_TABLE[2]);
  });

  it('grants 10 spins on trigger', () => {
    expect(FREE_SPINS_COUNT).toBe(10);
  });
});

describe('bonus purchases', () => {
  it('KEEPS EACH PRICE ABOVE WHAT ITS FEATURE IS ACTUALLY WORTH', () => {
    // This used to pin the two prices as literals with their feature's value
    // written in a COMMENT beside them — so when free spins went from tripling
    // wins to doubling them, the feature dropped to about 15x the bet and the
    // 24x price became a 63% markup. Nothing failed. A buy button the game
    // offers had quietly become a penalty for using it.
    //
    // Measured now, so the price and the thing it prices cannot drift apart.
    const bet = 90;
    const RUNS = 4000;

    let fsTotal = 0;
    for (let i = 0; i < RUNS; i++) {
      let left = FREE_SPINS_COUNT, acc = 0, guard = 0;
      while (left > 0 && guard++ < 300) {
        const { grid } = spinReels(bet, FREE_SPIN_JACKPOT_MULT);
        const fr = evaluateFreeSpin(grid, bet);
        acc += fr.totalWin;
        // The diamonds count. A bought bonus rolls them at the boosted rate
        // like any other, and they are paid — leaving them out of the valuation
        // prices the feature as something cheaper than what is handed over.
        if (fr.jackpotLevel && fr.jackpotLevel !== 'jackpot') {
          fsTotal += resolveJackpotTier(fr.jackpotLevel, 0, bet).amount;
        }
        left += fr.extraSpins - 1;
      }
      fsTotal += Math.min(acc, MAX_WIN_MULT * bet);
    }
    const fsValue = fsTotal / RUNS / bet;

    let peTotal = 0;
    for (let i = 0; i < RUNS; i++) {
      let round = 0, rounds = 0, prizes = rollBonusPrizes(bet);
      while (rounds++ < 30) {
        const idx = [...prizes.keys()];
        for (let a = idx.length - 1; a > 0; a--) {
          const b = Math.floor(Math.random() * (a + 1));
          [idx[a], idx[b]] = [idx[b], idx[a]];
        }
        let again = false;
        for (const pz of idx.slice(0, 3).map(k => prizes[k])) {
          if (pz.kind === 'again') again = true; else round += pz.amount;
        }
        if (!again) break;
        prizes = rollBonusPrizes(bet);
      }
      peTotal += round;
    }
    const peValue = peTotal / RUNS / bet;

    // Above its value, so the house keeps an edge on the transaction...
    expect(BONUS_BUY_MULT, `free spins are worth ${fsValue.toFixed(1)}x`)
      .toBeGreaterThan(fsValue);
    expect(COIN_BUY_MULT, `the pick-em is worth ${peValue.toFixed(1)}x`)
      .toBeGreaterThan(peValue);
    // ...but not so far above it that buying is a punishment. A third over is
    // already a steep convenience fee.
    expect(BONUS_BUY_MULT).toBeLessThan(fsValue * 1.35);
    expect(COIN_BUY_MULT).toBeLessThan(peValue * 1.35);
    expect(BOOST_COST_MULT).toBe(6);
  }, 120000);

  it('a forced-coins spin always opens a bonus (the pick-em, or free spins if turtles also land)', () => {
    for (let i = 0; i < 300; i++) {
      const { grid } = spinReelsForcedCoins();
      const r = evaluateSpin(grid, 10);
      expect(r.coinCount).toBeGreaterThanOrEqual(3);
      expect(r.pickEmTriggered || r.freeSpinsTriggered).toBe(true);
    }
  });

  it('a forced-bonus spin always triggers free spins with a valid grid', () => {
    for (let i = 0; i < 300; i++) {
      const { grid } = spinReelsForcedBonus();
      const r = evaluateSpin(grid, 10);
      expect(r.freeSpinsTriggered).toBe(true);
      grid.forEach(reel => {
        expect(reel).toHaveLength(NUM_ROWS);
        reel.forEach(sym => expect(SYMBOLS[sym]).toBeDefined());
      });
    }
  });

  it('a boosted spin triggers free spins far more often than a normal one, but not always', () => {
    const n = 3000;
    let boosted = 0, missed = 0;
    for (let i = 0; i < n; i++) {
      const { grid } = spinReelsBoosted();
      if (evaluateSpin(grid, 10).freeSpinsTriggered) boosted++;
      else missed++;
    }
    expect(boosted / n).toBeGreaterThan(0.1);  // ~24% expected, base is ~2.6%
    expect(missed).toBeGreaterThan(0);         // "highly likely", not guaranteed
  });
});

describe('spin fuzz + return-rate sanity', () => {
  it('every spin yields a valid grid and a win within the cap', () => {
    for (let i = 0; i < 500; i++) {
      const { stops, grid } = spinReels();
      expect(stops).toHaveLength(NUM_REELS);
      grid.forEach(reel => {
        expect(reel).toHaveLength(NUM_ROWS);
        reel.forEach(sym => expect(SYMBOLS[sym]).toBeDefined());
      });
      const r = evaluateSpin(grid, 25);
      expect(Number.isFinite(r.totalWin)).toBe(true);
      expect(r.totalWin).toBeGreaterThanOrEqual(0);
      expect(r.totalWin).toBeLessThanOrEqual(MAX_WIN_MULT * 25);
    }
  });

  /**
   * THE HOUSE EDGE. The most important number in this file, and the one that
   * was not being checked.
   *
   * A test with this name already existed. Its ceiling was 1.15 and it counted
   * no jackpots at all, so the machine drifted to a measured 150% return at max
   * bet — paying out half again what it took — and this passed the whole way.
   * A bound loose enough to admit a coin faucet is not a bound.
   *
   * EVERY STAKE, because the edge was not uniform and that was the real defect:
   * the tiers need TWO diamonds, so a chance scaled in direct proportion to the
   * bet doubled the stake and quadrupled the payout. Jackpots were worth 1.2% of
   * turnover at 25 coins and 46% at 500, which made max bet arbitrage rather
   * than a preference. The odds scale by the square root now, and the flatness
   * check below is what holds that.
   *
   * THE PROGRESSIVE POT IS COUNTED SEPARATELY, on purpose. It is worth millions
   * and lands perhaps twice in a run of this size, so folding it into the
   * sampled figure would swing the result by tens of percent between runs and
   * make this flaky — which is how a test like this ends up skipped. Its hits
   * are counted and priced against the CAP, the worst case for the house.
   */
  it('KEEPS THE HOUSE AHEAD AT EVERY STAKE', () => {
    const N = 120000;
    const rtps = [];

    // ── A FIXED SAMPLE, and why ───────────────────────────────────────────
    //
    // This ran on Math.random and failed about one run in six. Not because the
    // machine is anywhere near paying out what it takes — the measured return
    // sits between 0.91 and 0.96 across every stake — but because of the
    // FLATNESS check at the bottom. One stake sampling hot and another cold on
    // the same run is enough to push their ratio past the bound, on a
    // difference that is noise rather than an edge.
    //
    // A guard that reddens one deploy in six is a guard people learn to
    // re-run, and this project has already been bitten by exactly that.
    //
    // So the dice are pinned. A million spins across eight stakes is a real
    // measurement whether or not it is a fresh one — the strength here is the
    // sample size, not re-rolling it every run. The seed is arbitrary and
    // fixed; if a re-tune ever pushes the return up, this fails as loudly as
    // it did before, and it fails the same way every time.
    const realRandom = Math.random;
    let seed = 0x5eed1234;
    Math.random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    try {
      runTheHouse();
    } finally {
      Math.random = realRandom;
    }

    function runTheHouse() {

    // Fifteen cells, each independently a diamond. The top tier needs five of
    // them, which is far too rare to SAMPLE — one hit priced at a 25,000,000
    // pot is 40% of the turnover of a run this size, so counting hits made this
    // swing by tens of percent and fail on luck. Its expectation is exact
    // arithmetic, so it is computed rather than observed.
    const nCr = (n, k) => { let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; };
    const pAtLeast5 = (p) => {
      let below = 0;
      for (let k = 0; k <= 4; k++) below += nCr(15, k) * p ** k * (1 - p) ** (15 - k);
      return Math.max(0, 1 - below);
    };

    for (const bet of BET_OPTIONS) {
      let staked = 0, won = 0, freeSpinsPlayed = 0;
      for (let i = 0; i < N; i++) {
        staked += bet;
        const { grid } = spinReels(bet);
        const r = evaluateSpin(grid, bet);
        won += r.totalWin;
        if (r.jackpotLevel) {
          // The pot pays 0 in the sample; its expectation is added below.
          if (r.jackpotLevel !== 'jackpot') won += resolveJackpotTier(r.jackpotLevel, 0, bet).amount;
          continue;
        }
        if (r.pickEmTriggered) {
          // The pick-em's expectation rather than a played round: three picks
          // of nine, and the AGAIN slot chains rounds at about 1.5x.
          const plain = BONUS_MULTS.reduce((a, b) => a + b, 0) / BONUS_MULTS.length;
          const mean = BONUS_JACKPOT_CHANCE * BONUS_JACKPOT_MULT
            + (1 - BONUS_JACKPOT_CHANCE) * plain;
          won += clampBonusWin((8 / 3) * mean * 1.5 * bet, bet, r.totalWin);
        }
        if (r.freeSpinsTriggered) {
          let left = FREE_SPINS_COUNT, acc = 0, guard = 0;
          while (left > 0 && guard++ < 300) {
            const fg = spinReels(bet, FREE_SPIN_JACKPOT_MULT);
            const fr = evaluateFreeSpin(fg.grid, bet);
            acc += fr.totalWin;
            freeSpinsPlayed += 1;
            if (fr.jackpotLevel && fr.jackpotLevel !== 'jackpot') {
              acc += resolveJackpotTier(fr.jackpotLevel, 0, bet).amount;
            }
            left += fr.extraSpins - 1;
          }
          won += Math.min(acc, MAX_WIN_MULT * bet);
        }
      }
      // Priced at the CEILING, which is the worst the house can ever face,
      // on PAID spins only: the grand is the server's draw (rollSlotsJackpot),
      // made once per stake, and a free spin has no stake and no draw -
      // spinReelsLive never shows five diamonds. Pricing the pot on free
      // spins too, as this used to, charged the machine four points at max
      // bet for a win that cannot happen there.
      void freeSpinsPlayed;
      const potPerSpin = pAtLeast5(jackpotCellChance(bet));
      const rtp = won / staked + (potPerSpin * JACKPOT_CAP) / bet;
      rtps.push({ bet, rtp });
      expect(rtp, `bet ${bet} returns more than it takes`).toBeLessThan(1);
      expect(rtp, `bet ${bet} is punishingly stingy`).toBeGreaterThan(0.8);
    }

    // NO STAKE IS ARBITRAGE. The edge has to be roughly the same wherever you
    // play; a machine that pays 46% more at the top bet is not a slot with a
    // house edge, it is a lever with a right answer.
    const lo = Math.min(...rtps.map(r => r.rtp));
    const hi = Math.max(...rtps.map(r => r.rtp));
    expect(hi / lo, `edge varies too much across stakes: ${JSON.stringify(rtps)}`)
      .toBeLessThan(1.2);
    }
  }, 240000);

  it('KEEPS JACKPOT VALUE PER COIN FLAT: the PRIZES scale with the bet and the reel odds do not', () => {
    // The structural half, stated directly rather than inferred from the RTP
    // run. The odds used to scale with the root of the bet to keep flat prizes
    // from being farmed at one coin a spin; with prizes as multiples of the
    // bet, the same reels at every stake give the same value per coin, and a
    // 1-coin player sees a Mini as often as a 500-coin player does.
    const odds = BET_OPTIONS.map(() => reelDiamondChance());
    expect(new Set(odds).size).toBe(1);
    expect(reelDiamondChance()).toBe(JACKPOT_CELL_CHANCE);
    const perCoin = BET_OPTIONS.map(bet => tierAmount('minor', bet) / bet);
    expect(new Set(perCoin).size).toBe(1);
    // The grand keeps its stake-scaled odds: a flat pot needs them.
    expect(jackpotCellChance(1)).toBeLessThan(jackpotCellChance(500));
  });

  // The feature triggers, kept from the case this replaced: neither should be
  // an every-few-spins event, nor unreachably rare.
  it('keeps both features at a sane frequency', () => {
    const n = 60000;
    let fs2 = 0, coins = 0;
    for (let i = 0; i < n; i++) {
      const { grid } = spinReels(9);
      const r = evaluateSpin(grid, 9);
      if (r.freeSpinsTriggered) fs2++;
      if (r.pickEmTriggered) coins++;
    }
    expect(fs2 / n).toBeGreaterThan(0.005);
    expect(fs2 / n).toBeLessThan(0.08);
    expect(coins / n).toBeGreaterThan(0.002);
    expect(coins / n).toBeLessThan(0.05);
  }, 60000);
});

/**
 * THE RULES MIRROR EVERY ONE OF THESE NUMBERS, and cannot import them.
 *
 * A tier amount, the pot's base and the pot's ceiling are each written twice:
 * once here in JavaScript, once as a literal in firestore.rules. When they
 * disagree the game does not error — the client shows a jackpot celebration,
 * credits the coins locally, and the server silently refuses the write. The
 * player sees a Major win and no money.
 *
 * That is the same class of gap that let the blackjack table wedge and let a
 * shop item be unbuyable, so it is checked rather than trusted.
 */
describe('the security rules agree on every jackpot number', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');

  it('parsed the jackpot clauses at all', () => {
    // Guards the checks below from passing vacuously against a renamed rule.
    // The grand tier is the Cloud Function's now, so isValidJackpotGrandWin is
    // gone from the rules on purpose — assert its ABSENCE, so a re-introduced
    // client grand-win clause fails this rather than sliding back in.
    expect(rules).toContain('isValidJackpotFixedTierWin');
    // The grand tier is the Cloud Function's now — the client clause is gone.
    // Its name survives in comments (they explain the hole it was), so assert
    // the DEFINITION and any CALL are absent, not the string.
    expect(rules, 'the client grand-win validator came back').not.toContain('function isValidJackpotGrandWin');
    expect(rules, 'a grand-win clause is being called again').not.toContain('isValidJackpotGrandWin(');
    expect(rules).toContain('slotsJackpot/state');
  });

  it('AGREES ON MINI, MINOR AND MAJOR', () => {
    // Multiples of the staked bet, read off slotsLastBet - the rule cannot
    // know the bet any other way, and the stake writes it before every spin.
    expect(rules, 'mini').toContain(`dCoins == ${JACKPOT_TIER_MULT.mini} * before.get('slotsLastBet', 0) && dMini == 1`);
    expect(rules, 'minor').toContain(`dCoins == ${JACKPOT_TIER_MULT.minor} * before.get('slotsLastBet', 0) && dMinor == 1`);
    expect(rules, 'major').toContain(`dCoins == ${JACKPOT_TIER_MULT.major} * before.get('slotsLastBet', 0) && dMajor == 1`);
  });

  it('AGREES ON THE POT’S BASE — the seed and the reset', () => {
    // The create clause seeds it and the update clause allows the below-base
    // lift back to it. Both have to be the same base this file exports.
    expect(rules, 'seed').toContain(`request.resource.data.get('amount', 0) == ${JACKPOT_BASE}`);
    expect(rules, 'reset').toContain(`request.resource.data.get('amount', 0) == ${JACKPOT_BASE}`);
  });

  it('AGREES ON THE CEILING', () => {
    expect(rules).toContain(`grown <= ${JACKPOT_CAP}`);
    expect(rules).toContain(`request.resource.data.get('amount', 0) == ${JACKPOT_CAP}`);
  });

  it('AGREES ON THE GROWTH STEP EXACTLY', () => {
    // The rule demands the new amount be exactly the old one plus this figure.
    // A drift is not a slower pot — it is every growth write refused for ever,
    // silently, inside the catch in growSlotsJackpotIfNeeded.
    const step = /let grown = now \+ (\d+);/.exec(rules);
    expect(step, 'could not find the growth-step rule').toBeTruthy();
    expect(Number(step[1])).toBe(JACKPOT_GROWTH_PER_DAY);
  });

  it('PINS THE POT’S DATE TO THE SERVER’S CLOCK, NOT THE WRITER’S', () => {
    // THE HOLE THIS IS HERE FOR. Growth used to need only a bigger amount, a
    // step that was a multiple of 25,000, and a `lastGrowthDate` lexically
    // greater than the stored one — all three supplied by the writer. So one
    // write took the pot from 1,000,000 to its 25,000,000 ceiling, and the
    // grand-win clause then paid it out honestly, because the pot really was
    // that big. Rate-limited to one win a second.
    //
    // Asserted over the pot's own match block rather than the whole file, so
    // an isTodayish() somewhere else in the rules cannot satisfy it.
    const from = rules.indexOf('match /slotsJackpot/state');
    const block = rules.slice(from, rules.indexOf('\n    }', from));
    expect(from, 'the pot block is not in firestore.rules').toBeGreaterThan(-1);
    const pins = block.match(/isTodayish\(request\.resource\.data\.get\('lastGrowthDate', ''\)\)/g);
    // BOTH the create and the update clause. The reset branch inside update
    // never checked the date either, which let anyone stamp '9999-99-99' and
    // freeze the pot's growth permanently — no real date would ever beat it.
    expect(pins, 'the pot accepts a date its writer chose').toHaveLength(2);
  });

  it('can actually reach its ceiling in a sane amount of time', () => {
    // A cap of 25,000,000 climbed 25,000 a day is a number nobody would ever
    // see. If the growth rate and the ceiling drift apart again, this notices.
    const days = (JACKPOT_CAP - JACKPOT_BASE) / JACKPOT_GROWTH_PER_DAY;
    expect(days).toBeGreaterThan(30);
    expect(days).toBeLessThan(400);
  });
});

/**
 * THE WIRING, checked over the screen's source.
 *
 * Everything above is the model, and the model being right proves nothing about
 * whether the bonus round uses it. Two ways this ships broken and looks fine:
 * the runner keeps calling spinReels without the multiplier (diamonds land at
 * the ordinary rate and nobody notices), or it uses the multiplier and never
 * reads jackpotLevel (twice as many diamonds, still paying nothing — which is
 * exactly the state this change was fixing).
 *
 * Read as text rather than mounted because the free-spin runner lives inside a
 * chain of timers and reel animations; the thing worth pinning is that the two
 * calls are there at all.
 */
describe('the free-spin runner is actually wired to it', () => {
  const src = fs.readFileSync('src/pages/games/slots/SlotsGame.jsx', 'utf8');
  // The runner is runFreeSession since the round became resumable (2.115);
  // startFreeSpins only builds the session it hands over.
  const runner = src.slice(src.indexOf('const runFreeSession'), src.indexOf('const runSpin'));

  it('SPINS THE BONUS AT THE BOOSTED RATE', () => {
    // spinReelsLive, not spinReels: the free spins never show five diamonds,
    // because the grand tier is a PAID draw the server makes and a free spin
    // has no stake. The FREE_SPIN_JACKPOT_MULT boosts the fixed tiers only.
    expect(runner).toMatch(/spinReelsLive\(session\.bet,\s*FREE_SPIN_JACKPOT_MULT\)/);
  });

  it('READS THE TIER AND PAYS IT — otherwise the diamonds are decoration', () => {
    expect(runner).toMatch(/fr\.jackpotLevel/);
    expect(runner).toContain('settleSlotsJackpotWin');
  });

  it('DOES NOT FOLD THE POT INTO THE SESSION TOTAL', () => {
    // The session is clamped at MAX_WIN_MULT x bet and settled through the spin
    // ledger. A pot dropped into it would be truncated to a fraction of itself
    // and would make every winner look like a ledger discrepancy.
    expect(runner).not.toMatch(/session\.accrued\s*\+=\s*.*jackpot/i);
    expect(runner).not.toMatch(/session\.accrued\s*\+=\s*resolved/);
  });

  it('KEEPS THE ROUND RUNNING after a tier lands', () => {
    // The spins were paid for and are owed. An early return here would cost the
    // player the rest of them at the exact moment they just won something.
    const award = runner.slice(runner.indexOf('if (fr.jackpotLevel)'));
    expect(award.slice(0, 120)).not.toMatch(/\breturn\b/);
    expect(runner).toMatch(/session\.played < session\.total \? runOne : finish/);
  });

  it('still leaves the BASE game on the ordinary rate', () => {
    const base = src.slice(src.indexOf('const runSpin'));
    expect(base).toMatch(/spinReelsLive\(bet\)/);
    expect(base).not.toMatch(/spinReelsLive\(bet,\s*FREE_SPIN_JACKPOT_MULT\)/);
  });

  it('DRAWS THE GRAND TIER FROM THE SERVER, NOT THE REELS', () => {
    // The whole point of the change: an ordinary paid spin asks the Cloud
    // Function to roll, and the function is what pays the pot. If this call
    // vanished, five diamonds would never pay anyone anything.
    const base = src.slice(src.indexOf('const runSpin'));
    expect(base).toContain('placeSlotsBet');
    expect(base).toContain('rollSlotsJackpot');
  });
});

describe('the coin bonus inside the free spins', () => {
  // "If someone gets the 3 coins during the free spins they don't get the
  // coin bonus... I feel like they should." Coins did nothing in the round,
  // and were documented as such. Three coins on a free spin now flags the
  // pick-em the way three coins on a paid spin does.
  const gridWithCoins = (n) => {
    // Five reels of three: low ranks everywhere, then `n` coins in the top row.
    const g = Array.from({ length: 5 }, () => ['10', 'J', 'Q']);
    for (let i = 0; i < n; i++) g[i][0] = 'coin';
    return g;
  };
  it('FLAGS THE PICK-EM ON THREE COINS, and not on two', () => {
    expect(evaluateFreeSpin(gridWithCoins(3), 10).pickEmTriggered).toBe(true);
    expect(evaluateFreeSpin(gridWithCoins(3), 10).coinCount).toBe(3);
    expect(evaluateFreeSpin(gridWithCoins(2), 10).pickEmTriggered).toBe(false);
  });
});
