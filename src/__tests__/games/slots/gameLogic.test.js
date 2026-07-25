import { describe, it, expect } from 'vitest';
import {
  SYMBOLS, PAYTABLE, PAYLINES, REEL_STRIPS, BET_OPTIONS, BONUS_MULTS,
  NUM_REELS, NUM_ROWS, MAX_WIN_MULT,
  spinReels, gridForStops, evaluateSpin, linePayout, rollBonusPrizes, bonusTotal,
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

  it('every paytable symbol exists in SYMBOLS and every strip symbol pays', () => {
    for (const sym of Object.keys(PAYTABLE)) expect(SYMBOLS[sym]).toBeDefined();
    for (const strip of REEL_STRIPS) {
      for (const sym of strip) expect(PAYTABLE[sym]).toBeDefined();
    }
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
    expect(r.bonusTriggered).toBe(false);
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

  it('3+ turtles anywhere trigger the bonus, 2 do not', () => {
    const two = gridOf(
      ['turtle', 'A', 'K', 'Q', 'J'],
      ['10', 'Q', 'A', 'K', 'turtle'],
      ['K', 'J', '10', 'A', 'Q'],
    );
    expect(evaluateSpin(two, 9).bonusTriggered).toBe(false);
    expect(evaluateSpin(two, 9).bonusCount).toBe(2);

    const three = gridOf(
      ['turtle', 'A', 'K', 'Q', 'J'],
      ['10', 'turtle', 'A', 'K', 'Q'],
      ['K', 'J', '10', 'turtle', 'A'],
    );
    expect(evaluateSpin(three, 9).bonusTriggered).toBe(true);
    expect(evaluateSpin(three, 9).bonusCount).toBe(3);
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

describe('bonus game', () => {
  it('rolls 9 prizes, each a valid multiplier of the bet', () => {
    const prizes = rollBonusPrizes(10);
    expect(prizes).toHaveLength(9);
    for (const p of prizes) {
      expect(BONUS_MULTS).toContain(p / 10);
    }
  });

  it('bonusTotal sums exactly the picked shells', () => {
    const prizes = [20, 30, 50, 20, 40, 80, 100, 20, 30];
    expect(bonusTotal(prizes, [0, 2, 6], 10, 0)).toBe(20 + 50 + 100);
  });

  it('bonusTotal respects the spin-wide 500× cap after line wins', () => {
    const prizes = Array(9).fill(250 * 10); // absurd fixture, not reachable in play
    expect(bonusTotal(prizes, [0, 1, 2], 10, 4000)).toBe(MAX_WIN_MULT * 10 - 4000);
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
    const bet = 9;
    const n = 60000;
    let wagered = 0, returned = 0, triggers = 0;
    for (let i = 0; i < n; i++) {
      const { grid } = spinReels();
      const r = evaluateSpin(grid, bet);
      wagered += bet;
      returned += r.totalWin;
      if (r.bonusTriggered) triggers++;
    }
    // Bonus contributes its expectation analytically: 3 picks × mean mult.
    const meanMult = BONUS_MULTS.reduce((a, b) => a + b, 0) / BONUS_MULTS.length;
    returned += triggers * 3 * meanMult * bet;

    const rtp = returned / wagered;
    expect(rtp).toBeGreaterThan(0.35);
    expect(rtp).toBeLessThan(1.05);

    // Bonus shouldn't be an every-few-spins event, nor unreachably rare.
    const triggerRate = triggers / n;
    expect(triggerRate).toBeGreaterThan(0.001);
    expect(triggerRate).toBeLessThan(0.08);
  });
});
