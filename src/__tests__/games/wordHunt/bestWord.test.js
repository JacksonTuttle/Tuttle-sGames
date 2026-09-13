/**
 * bestWord.test.js — the longest word on the board, found the way the game
 * defines a word: a trace, no tile twice, every step a neighbour.
 *
 * "Can we show the biggest possible word? Like it shows the board and the
 * line of the biggest possible word there is on that board."
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { longestWord, hasPrefix } from '../../../pages/games/wordHunt/utils/bestWord';
import { isValidPath, wordFromPath, getRandomBoard } from '../../../pages/games/wordHunt/utils/gameLogic';

// Row-major, index = row*4 + col:
//   T R A I
//   X X X L
//   X X S X
//   X X X X
// TRAILS runs 0→1→2→3→7→10, and every step is a neighbour.
const BOARD = ['T', 'R', 'A', 'I', 'X', 'X', 'X', 'L', 'X', 'X', 'S', 'X', 'X', 'X', 'X', 'X'];
const dict = (...w) => new Set(w);

describe('the longest word', () => {
  it('FINDS IT, WITH ITS PATH', () => {
    const best = longestWord(BOARD, dict('trails', 'trail', 'rail', 'ail', 'tar', 'art', 'rat'));
    expect(best.word).toBe('TRAILS');
    expect(best.path).toEqual([0, 1, 2, 3, 7, 10]);
    expect(best.points).toBeGreaterThan(0);
  });

  it('returns a path the game itself would accept, spelling the word', () => {
    const best = longestWord(BOARD, dict('trails', 'rail'));
    expect(isValidPath(best.path)).toBe(true);
    expect(wordFromPath(BOARD, best.path)).toBe(best.word);
  });

  it('NEVER USES A TILE TWICE — there is one T and one S', () => {
    // "tats" needs two Ts, "sass" two Ss; "trails" is the only real option.
    // Same for "star": S(10) T(0) are not neighbours, so it cannot be traced.
    expect(longestWord(BOARD, dict('tats', 'sass', 'star', 'art')).word).toBe('ART');
    // And the direct case: an A under the T, so T→A→T→A is a walk that only
    // works by stepping back onto the T. A walk that allowed it would report
    // a four-letter word on a board that holds one T.
    const backAndForth = [...BOARD]; backAndForth[4] = 'A';
    expect(longestWord(backAndForth, dict('tata', 'at'))).toBeNull();
  });

  it('only counts words the game would score — three letters or more', () => {
    expect(longestWord(BOARD, dict('at', 'ta', 'ai'))).toBeNull();
    expect(longestWord(BOARD, dict('at', 'art')).word).toBe('ART');
  });

  it('breaks a tie on length alphabetically, so two phones agree', () => {
    // RAIL and TRAI… no: both RAIL and TAIL? T(0)→A(2) are not neighbours.
    // AIL and ART are both three letters; AIL sorts first.
    expect(longestWord(BOARD, dict('art', 'ail', 'rat')).word).toBe('AIL');
  });

  it('answers null for no dictionary, an empty one, or a board that is not a board', () => {
    expect(longestWord(BOARD, null)).toBeNull();
    expect(longestWord(BOARD, new Set())).toBeNull();
    expect(longestWord(['A', 'B'], dict('ab'))).toBeNull();
    expect(longestWord(null, dict('ab'))).toBeNull();
  });

  it('reads the tiles case-insensitively against a lowercase dictionary', () => {
    expect(longestWord(BOARD.map(t => t.toLowerCase()), dict('trails')).word).toBe('TRAILS');
  });
});

describe('the prefix search', () => {
  const sorted = ['ail', 'art', 'rail', 'rat', 'trail', 'trails'];
  it('says yes to a prefix and to a whole word', () => {
    expect(hasPrefix(sorted, 'tr')).toBe(true);
    expect(hasPrefix(sorted, 'trails')).toBe(true);
    expect(hasPrefix(sorted, 'a')).toBe(true);
  });
  it('says no to a start that leads nowhere', () => {
    expect(hasPrefix(sorted, 'tx')).toBe(false);
    expect(hasPrefix(sorted, 'z')).toBe(false);
    expect(hasPrefix([], 'a')).toBe(false);
  });
});

describe('against the real dictionary', () => {
  // 152,000 words. This is the check that the walk is pruned rather than
  // brute force: unpruned it is twelve million paths, and a phone at the end
  // of a round would sit on a spinner. Node is faster than a phone, so the
  // bound is generous; the point is catching an exponential blow-up, not
  // shaving milliseconds.
  const real = new Set(fs.readFileSync('public/wordhunt-dict.txt', 'utf8').split('\n').map(w => w.trim()).filter(Boolean));

  it('FINDS A WORD ON A REAL BOARD, QUICKLY', () => {
    const board = getRandomBoard(() => 'best-word-test');
    const t0 = performance.now();
    const best = longestWord(board, real);
    const first = performance.now() - t0;
    expect(best).not.toBeNull();
    expect(best.word.length).toBeGreaterThanOrEqual(3);
    expect(real.has(best.word.toLowerCase())).toBe(true);
    expect(wordFromPath(board, best.path)).toBe(best.word);
    expect(first, `${first.toFixed(0)}ms for one board — the walk is not pruned`).toBeLessThan(1500);
    // The sorted copy is cached, so the second board is cheap.
    const t1 = performance.now();
    longestWord(getRandomBoard(() => 'best-word-test-2'), real);
    expect(performance.now() - t1).toBeLessThan(400);
  });

  it('never does better than the longest word actually on the board', () => {
    // Every word the walk reports must be reachable; the walk cannot invent a
    // letter. Checked across a handful of boards rather than one.
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const board = getRandomBoard(() => seed);
      const best = longestWord(board, real);
      if (!best) continue;
      expect(isValidPath(best.path)).toBe(true);
      expect(wordFromPath(board, best.path)).toBe(best.word);
    }
  });
});
