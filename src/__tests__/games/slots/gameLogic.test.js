import { describe, it, expect } from 'vitest';
import {
  SYMBOLS, PAYTABLE, PAYLINES, REEL_STRIPS, BET_OPTIONS, BONUS_MULTS,
  NUM_REELS, NUM_ROWS, MAX_WIN_MULT, BONUS_BUY_MULT, BOOST_COST_MULT, COIN_BUY_MULT,
  BONUS_JACKPOT_MULT, BONUS_JACKPOT_CHANCE,
  FREE_SPINS_COUNT, FREE_SPIN_WIN_MULT, RETRIGGER_TURTLES, RETRIGGER_TABLE, retriggerSpins,
  JACKPOT_CELL_CHANCE, JACKPOT_TIER_AMOUNTS, MINOR_SHARE_OF_TRIPLE,
  JACKPOT_FULL_ODDS_BET, jackpotCellChance,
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
    expect(PAYTABLE.turtle).toEqual({ 3: 50, 4: 150, 5: 500 });
    expect(PAYTABLE.chest).toEqual({ 3: 30, 4: 100, 5: 250 });
    expect(PAYTABLE.anchor).toEqual({ 3: 25, 4: 80, 5: 200 });
    expect(PAYTABLE.ring).toEqual({ 3: 20, 4: 60, 5: 150 });
    expect(PAYTABLE.A).toEqual({ 3: 15, 4: 40, 5: 100 });
    expect(PAYTABLE.K).toEqual({ 3: 15, 4: 40, 5: 100 });
    expect(PAYTABLE.Q).toEqual({ 3: 10, 4: 30, 5: 75 });
    expect(PAYTABLE.J).toEqual({ 3: 10, 4: 30, 5: 75 });
    expect(PAYTABLE['10']).toEqual({ 3: 10, 4: 30, 5: 75 });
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

describe('evaluateSpin', () => {
  it('pays a middle-line 3-of-a-kind at table ÷ 9 of the bet', () => {
    const grid = gridOf(
      ['A', 'Q', 'K', 'J', '10'],
      ['anchor', 'anchor', 'anchor', 'Q', 'K'],
      ['J', '10', 'A', 'K', 'Q'],
    );
    const r = evaluateSpin(grid, 90);
    expect(r.lineWins).toEqual([{ line: 0, symbol: 'anchor', count: 3, amount: 250 }]); // 25 × 90 ÷ 9
    expect(r.totalWin).toBe(250);
    expect(r.freeSpinsTriggered).toBe(false);
  });

  it('pays 4- and 5-of-a-kind at the higher tiers', () => {
    const four = gridOf(
      ['ring', 'ring', 'ring', 'ring', 'Q'],
      ['A', 'K', 'Q', 'J', '10'],
      ['K', 'A', 'J', '10', 'chest'],
    );
    expect(evaluateSpin(four, 9).lineWins).toEqual([
      { line: 1, symbol: 'ring', count: 4, amount: 60 }, // 60 × 9 ÷ 9
    ]);

    const five = gridOf(
      ['A', 'K', 'Q', 'J', '10'],
      ['chest', 'chest', 'chest', 'chest', 'chest'],
      ['K', 'A', 'J', '10', 'ring'],
    );
    expect(evaluateSpin(five, 9).lineWins).toEqual([
      { line: 0, symbol: 'chest', count: 5, amount: 250 }, // 250 × 9 ÷ 9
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
    expect(r.lineWins).toEqual([{ line: 0, symbol: 'K', count: 3, amount: 15 }]);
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
    expect(r.lineWins).toContainEqual({ line: 3, symbol: 'Q', count: 5, amount: 75 });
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

  it('when turtles and coins land together, free spins win and the pick-em is skipped', () => {
    const grid = gridOf(
      ['turtle', 'coin', 'K', 'Q', 'J'],
      ['coin', 'turtle', 'A', 'K', 'Q'],
      ['K', 'coin', '10', 'turtle', 'A'],
    );
    const r = evaluateSpin(grid, 9);
    expect(r.freeSpinsTriggered).toBe(true);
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
  it('fewer than 3 diamonds is no jackpot level', () => {
    const two = gridOf(
      ['jackpot', 'A', 'K', 'Q', 'J'],
      ['10', 'Q', 'A', 'K', 'jackpot'],
      ['K', 'J', '10', 'A', 'Q'],
    );
    const r = evaluateSpin(two, 9);
    expect(r.jackpotCount).toBe(2);
    expect(r.jackpotLevel).toBe(null);
  });

  it('exactly 3 diamonds anywhere is the "triple" level (Mini/Minor pool)', () => {
    const grid = gridOf(
      ['jackpot', 'A', 'K', 'Q', 'J'],
      ['10', 'jackpot', 'A', 'K', 'Q'],
      ['K', 'J', '10', 'jackpot', 'A'],
    );
    const r = evaluateSpin(grid, 9);
    expect(r.jackpotCount).toBe(3);
    expect(r.jackpotLevel).toBe('triple');
  });

  it('exactly 4 diamonds is Major', () => {
    const grid = gridOf(
      ['jackpot', 'A', 'K', 'Q', 'jackpot'],
      ['10', 'jackpot', 'A', 'K', 'Q'],
      ['K', 'J', '10', 'jackpot', 'A'],
    );
    const r = evaluateSpin(grid, 9);
    expect(r.jackpotCount).toBe(4);
    expect(r.jackpotLevel).toBe('major');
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
    expect(resolveJackpotTier(null, 500000)).toBe(null);
  });

  it('resolveJackpotTier: major always pays the flat Major amount', () => {
    for (let i = 0; i < 20; i++) {
      expect(resolveJackpotTier('major', 999999)).toEqual({ tier: 'major', amount: JACKPOT_TIER_AMOUNTS.major });
    }
  });

  it('resolveJackpotTier: jackpot always pays the live pot amount passed in', () => {
    expect(resolveJackpotTier('jackpot', 725000)).toEqual({ tier: 'jackpot', amount: 725000 });
  });

  it('resolveJackpotTier: triple resolves to Mini or Minor at the flat amounts, Minor the rarer of the two', () => {
    let minis = 0, minors = 0;
    for (let i = 0; i < 5000; i++) {
      const res = resolveJackpotTier('triple', 500000);
      expect(['mini', 'minor']).toContain(res.tier);
      expect(res.amount).toBe(JACKPOT_TIER_AMOUNTS[res.tier]);
      if (res.tier === 'mini') minis++; else minors++;
    }
    expect(minors).toBeGreaterThan(0);
    expect(minis).toBeGreaterThan(minors); // Minor is the rarer outcome
    // Loose bound around MINOR_SHARE_OF_TRIPLE — statistical, not exact.
    expect(minors / 5000).toBeGreaterThan(MINOR_SHARE_OF_TRIPLE * 0.5);
    expect(minors / 5000).toBeLessThan(MINOR_SHARE_OF_TRIPLE * 1.5);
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

  it('scales diamond odds with the bet — bigger stake, better jackpot chance', () => {
    // Required for balance, not just flavour: the tiers pay FLAT coin
    // amounts, so a bet-independent chance would make expected jackpot
    // value the same ~26 coins on a 1-coin spin as on a 500-coin spin —
    // i.e. ~26x return for spamming minimum bets.
    expect(jackpotCellChance(0)).toBe(0);
    expect(jackpotCellChance(JACKPOT_FULL_ODDS_BET)).toBe(JACKPOT_CELL_CHANCE);
    // Monotonically increasing across the real bet ladder.
    for (let i = 1; i < BET_OPTIONS.length; i++) {
      expect(jackpotCellChance(BET_OPTIONS[i]))
        .toBeGreaterThan(jackpotCellChance(BET_OPTIONS[i - 1]));
    }
    // Directly proportional, so jackpot value per coin wagered is constant.
    expect(jackpotCellChance(JACKPOT_FULL_ODDS_BET / 2))
      .toBeCloseTo(JACKPOT_CELL_CHANCE / 2, 10);
    // Never exceeds full odds, even above the top bet.
    expect(jackpotCellChance(JACKPOT_FULL_ODDS_BET * 10)).toBe(JACKPOT_CELL_CHANCE);
  });

  it('a minimum-bet spin almost never overlays a diamond', () => {
    let diamonds = 0;
    for (let i = 0; i < 20000; i++) {
      const { grid } = spinReels(BET_OPTIONS[0]);
      for (const reel of grid) for (const s of reel) if (s === 'jackpot') diamonds++;
    }
    // 15 cells x 20000 spins x (0.015/500) ≈ 9 expected.
    expect(diamonds).toBeLessThan(60);
  });

  it('JACKPOT_TIER_AMOUNTS matches the documented flat prizes', () => {
    expect(JACKPOT_TIER_AMOUNTS).toEqual({ mini: 15000, minor: 30000, major: 50000 });
  });

  it('trigger rates land in the right rough ballpark and get rarer per tier (Monte Carlo, generous bounds)', () => {
    expect(JACKPOT_CELL_CHANCE).toBe(0.015);
    const N = 400000;
    let triple = 0, major = 0, jackpot = 0;
    for (let i = 0; i < N; i++) {
      const { grid } = spinReels();
      let jc = 0;
      for (const reel of grid) for (const sym of reel) if (sym === 'jackpot') jc++;
      if (jc === 3) triple++;
      else if (jc === 4) major++;
      else if (jc >= 5) jackpot++;
    }
    // Each tier must be strictly rarer than the one before it.
    expect(triple).toBeGreaterThan(major);
    expect(major).toBeGreaterThan(jackpot);
    // Sanity range around the tuned JACKPOT_CELL_CHANCE (not pinned exactly
    // — just guards against someone accidentally changing it by orders of
    // magnitude). At the documented 0.015, triple lands roughly 1-in-800.
    const tripleRate = triple / N;
    expect(tripleRate).toBeGreaterThan(0.0003);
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
  it('pins the purchase prices — each must stay above its feature\'s average value', () => {
    expect(BONUS_BUY_MULT).toBe(24); // avg free-spins session ≈ 20× bet
    expect(COIN_BUY_MULT).toBe(26);  // avg pick-em incl. AGAIN chain + 50× coin ≈ 21× bet
    expect(BOOST_COST_MULT).toBe(6);
  });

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

  it('long-run return sits in a sane house-edge band', () => {
    // 60k spins ≈ tight enough for these very generous bounds to be
    // stable across runs while still catching a busted payout model
    // (e.g. per-total-bet line pays would blow way past the ceiling).
    // Free-spin sessions are simulated in full (retriggers included);
    // the pick-em contributes its expectation analytically.
    const bet = 9;
    const n = 60000;
    let wagered = 0, returned = 0, fsTriggers = 0, coinTriggers = 0;
    const playFreeSpins = () => {
      let remaining = FREE_SPINS_COUNT, won = 0, guard = 0;
      while (remaining > 0 && guard++ < 200) {
        const { grid } = spinReels();
        const fr = evaluateFreeSpin(grid, bet);
        won += fr.totalWin;
        remaining += fr.extraSpins - 1;
      }
      return Math.min(won, MAX_WIN_MULT * bet);
    };
    const plainMean = BONUS_MULTS.reduce((a, b) => a + b, 0) / BONUS_MULTS.length;
    // Each coin slot is the 50× with BONUS_JACKPOT_CHANCE, else a plain draw.
    const meanMult = BONUS_JACKPOT_CHANCE * BONUS_JACKPOT_MULT + (1 - BONUS_JACKPOT_CHANCE) * plainMean;
    for (let i = 0; i < n; i++) {
      const { grid } = spinReels();
      const r = evaluateSpin(grid, bet);
      wagered += bet;
      returned += r.totalWin;
      if (r.freeSpinsTriggered) { fsTriggers++; returned += playFreeSpins(); }
      // Pick-em expectation: 3 picks of 9 slots (8 coins + 1 AGAIN) is
      // 8/3 expected coin picks per round; the 1-in-3 AGAIN chance chains
      // rounds at an expected 1.5× multiplier.
      else if (r.pickEmTriggered) { coinTriggers++; returned += (8 / 3) * meanMult * 1.5 * bet; }
    }

    const rtp = returned / wagered;
    expect(rtp).toBeGreaterThan(0.55);
    expect(rtp).toBeLessThan(1.15);

    // Neither feature should be an every-few-spins event, nor unreachably rare.
    expect(fsTriggers / n).toBeGreaterThan(0.005);
    expect(fsTriggers / n).toBeLessThan(0.08);
    expect(coinTriggers / n).toBeGreaterThan(0.002);
    expect(coinTriggers / n).toBeLessThan(0.05);
  });
});
