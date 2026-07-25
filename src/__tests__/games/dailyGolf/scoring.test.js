import { describe, it, expect } from 'vitest';
import {
  chipClass, scoreLabel, holeYards, shiftDate, roundWord, windArrow, coinsForDiff,
} from '../../../pages/games/dailyGolf/utils/scoring';

describe('chipClass', () => {
  it('names every score from condor to double bogey', () => {
    expect(chipClass(1, 5)).toBe('condor');     // -4
    expect(chipClass(2, 5)).toBe('albatross');  // -3
    expect(chipClass(3, 5)).toBe('eagle');      // -2
    expect(chipClass(4, 5)).toBe('birdie');     // -1
    expect(chipClass(5, 5)).toBe('par');
    expect(chipClass(6, 5)).toBe('bogey');
    expect(chipClass(8, 5)).toBe('double');
  });
  it('treats better than -4 as condor too', () => {
    expect(chipClass(1, 12)).toBe('condor');
  });
});

describe('scoreLabel', () => {
  it('matches the tour vocabulary', () => {
    expect(scoreLabel(-4)).toBe('Condor');
    expect(scoreLabel(-3)).toBe('Albatross');
    expect(scoreLabel(-2)).toBe('Eagle');
    expect(scoreLabel(-1)).toBe('Birdie');
    expect(scoreLabel(0)).toBe('Par');
    expect(scoreLabel(1)).toBe('Bogey');
    expect(scoreLabel(2)).toBe('Double Bogey');
    expect(scoreLabel(5)).toBe('+5');
  });
});

describe('coinsForDiff', () => {
  it('pays Par, Birdie, Eagle, and Albatross-or-better', () => {
    expect(coinsForDiff(0)).toBe(2);   // Par
    expect(coinsForDiff(-1)).toBe(4);  // Birdie
    expect(coinsForDiff(-2)).toBe(8);  // Eagle
    expect(coinsForDiff(-3)).toBe(10); // Albatross
    expect(coinsForDiff(-4)).toBe(10); // Condor — same top rate as Albatross
    expect(coinsForDiff(-9)).toBe(10);
  });

  it('pays nothing for Bogey or worse', () => {
    expect(coinsForDiff(1)).toBe(0);
    expect(coinsForDiff(2)).toBe(0);
    expect(coinsForDiff(6)).toBe(0);
  });
});

describe('holeYards', () => {
  it('is the straight-line tee→cup distance (1 unit = 1 yard)', () => {
    expect(holeYards({ tee: { x: 0, y: 0 }, cup: { x: 3, y: 4 } })).toBe(5);
    expect(holeYards({ tee: { x: 160, y: 520 }, cup: { x: 160, y: 120 } })).toBe(400);
  });
});

describe('shiftDate', () => {
  it('steps forward and back across month boundaries', () => {
    expect(shiftDate('2026-07-01', -1)).toBe('2026-06-30');
    expect(shiftDate('2026-06-30',  1)).toBe('2026-07-01');
    expect(shiftDate('2026-01-01', -1)).toBe('2025-12-31');
  });
  it('round-trips', () => {
    expect(shiftDate(shiftDate('2026-07-06', -7), 7)).toBe('2026-07-06');
  });
});

describe('roundWord', () => {
  it('celebrates under par and encourages over par', () => {
    expect(roundWord(-5)).toBe('Incredible!');
    expect(roundWord(0)).toBe('Even par!');
    expect(roundWord(9)).toBe('Keep at it!');
  });
});

describe('windArrow', () => {
  it('points along the wind vector', () => {
    expect(windArrow({ dx: 1, dy: 0 })).toBe('→');
    expect(windArrow({ dx: -1, dy: 0 })).toBe('←');
    expect(windArrow({ dx: 0, dy: 1 })).toBe('↓');
    expect(windArrow({ dx: 0, dy: -1 })).toBe('↑');
  });
});
