import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import {
  BOGGLE_DICE, GRID, WORD_HUNT_SECONDS, MIN_WORD_LEN,
  getDailyBoard, isAdjacent, isValidPath, wordFromPath, scoreForWord,
} from '../../../pages/games/wordHunt/utils/gameLogic';

describe('scoreForWord', () => {
  it('doubles per letter from 100 at 3 letters, uncapped', () => {
    expect(scoreForWord('cat')).toBe(100);
    expect(scoreForWord('cats')).toBe(200);
    expect(scoreForWord('caste')).toBe(400);
    expect(scoreForWord('caster')).toBe(800);
    expect(scoreForWord('casters')).toBe(1600);
    expect(scoreForWord('recasting')).toBe(6400); // 9 letters
  });

  it('pays nothing under 3 letters', () => {
    expect(scoreForWord('')).toBe(0);
    expect(scoreForWord('at')).toBe(0);
  });
});

describe('getDailyBoard', () => {
  it('is deterministic for a date and 16 tiles long', () => {
    const a = getDailyBoard('2026-07-25');
    const b = getDailyBoard('2026-07-25');
    expect(a).toEqual(b);
    expect(a).toHaveLength(GRID * GRID);
  });

  it('differs between dates', () => {
    expect(getDailyBoard('2026-07-25')).not.toEqual(getDailyBoard('2026-07-26'));
  });

  it('an admin board-reset nonce yields a different (still deterministic) board; empty nonce is the default', () => {
    expect(getDailyBoard('2026-07-25', '')).toEqual(getDailyBoard('2026-07-25'));
    expect(getDailyBoard('2026-07-25', 'abc123')).not.toEqual(getDailyBoard('2026-07-25'));
    expect(getDailyBoard('2026-07-25', 'abc123')).toEqual(getDailyBoard('2026-07-25', 'abc123'));
  });

  it('every tile is a real Boggle die face', () => {
    const allFaces = new Set(BOGGLE_DICE.flat());
    for (const tile of getDailyBoard('2026-07-25')) {
      expect(allFaces.has(tile)).toBe(true);
    }
  });

  it('always has at least 4 vowels, across many dates', () => {
    const vowels = new Set(['A', 'E', 'I', 'O', 'U']);
    for (let d = 1; d <= 200; d++) {
      const date = `2026-${String(1 + (d % 12)).padStart(2, '0')}-${String(1 + (d % 28)).padStart(2, '0')}_${d}`;
      const board = getDailyBoard(date);
      expect(board.filter(t => vowels.has(t)).length).toBeGreaterThanOrEqual(4);
    }
  });
});

describe('isAdjacent', () => {
  it('accepts all 8 neighbors of an interior cell (index 5 = row 1, col 1)', () => {
    for (const n of [0, 1, 2, 4, 6, 8, 9, 10]) expect(isAdjacent(5, n)).toBe(true);
  });

  it('rejects self, gaps, and row wrap-around', () => {
    expect(isAdjacent(5, 5)).toBe(false);
    expect(isAdjacent(0, 2)).toBe(false);   // two cells apart
    expect(isAdjacent(3, 4)).toBe(false);   // end of row 0 → start of row 1
    expect(isAdjacent(0, 15)).toBe(false);
  });

  it('corners have exactly 3 neighbors', () => {
    const neighbors = [];
    for (let i = 0; i < 16; i++) if (isAdjacent(0, i)) neighbors.push(i);
    expect(neighbors).toEqual([1, 4, 5]);
  });
});

describe('isValidPath', () => {
  it('accepts a legal snake through the grid', () => {
    expect(isValidPath([0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12])).toBe(true);
    expect(isValidPath([0, 5, 10, 15])).toBe(true); // diagonal
  });

  it('rejects reuse, non-adjacent steps, out-of-range, and empty', () => {
    expect(isValidPath([0, 1, 0])).toBe(false);
    expect(isValidPath([0, 2])).toBe(false);
    expect(isValidPath([0, 16])).toBe(false);
    expect(isValidPath([-1])).toBe(false);
    expect(isValidPath([])).toBe(false);
  });

  /**
   * ── AND THE GAME ACTUALLY ASKS IT ─────────────────────────────────────────
   *
   * Everything above was true, green, and decided nothing. isValidPath had no
   * callers at all: the game builds the trace one tile at a time in its drag
   * handler, checking `isAdjacent` and `!p.includes(idx)` inline, and scored
   * whatever came out without ever asking whether the finished path was legal.
   * Breaking either copy of the rule would have failed nothing here.
   *
   * This is a WIRING check, not a behavioural one, and the difference is worth
   * being straight about: a path built through the UI is legal by construction
   * today, so no reachable input makes the new guard fire. What it defends
   * against is the invariant being spread across three handlers while the round
   * pays coins — and what this test defends against is the guard being dropped
   * and these assertions going back to proving nothing.
   *
   * Read from source in the same way playForFun.test.js already reads this
   * component, because the alternative is driving pointer events across a
   * sixteen-tile grid in jsdom to observe a branch that cannot be reached.
   */
  it('IS WHAT THE GAME CHECKS BEFORE SCORING A WORD', () => {
    const src = fs.readFileSync('src/pages/games/wordHunt/WordHuntGame.jsx', 'utf8');
    const up = src.slice(src.indexOf('const handlePointerUp'));
    const body = up.slice(0, up.indexOf('\n  };'));
    expect(body, 'handlePointerUp no longer reads like the submit path — this '
      + 'test is not looking at what it thinks it is').toContain('wordFromPath');
    expect(body, 'the finished trace is scored without ever being validated as '
      + 'a whole — isValidPath is back to being tested and uncalled')
      .toMatch(/isValidPath\(/);
    expect(body.indexOf('isValidPath('), 'the path is validated only AFTER the '
      + 'word has been scored, which is not a guard')
      .toBeLessThan(body.indexOf('scoreForWord('));
  });
});

describe('wordFromPath', () => {
  it('joins tiles one letter each — Q needs its own U tile', () => {
    const board = Array(16).fill('X');
    board[0] = 'Q'; board[1] = 'U'; board[2] = 'I'; board[3] = 'T';
    expect(wordFromPath(board, [0, 1, 2, 3])).toBe('QUIT');
    expect(scoreForWord(wordFromPath(board, [0, 1, 2, 3]))).toBe(200); // 4 letters, 4 tiles
  });

  it('has no multi-letter tile faces left anywhere in the dice set', () => {
    for (const die of BOGGLE_DICE) {
      for (const face of die) expect(face).toHaveLength(1);
    }
  });
});

describe('constants', () => {
  it('locks the round length and minimum word length', () => {
    expect(WORD_HUNT_SECONDS).toBe(90);
    expect(MIN_WORD_LEN).toBe(3);
    expect(BOGGLE_DICE).toHaveLength(16);
    for (const die of BOGGLE_DICE) expect(die).toHaveLength(6);
  });
});
