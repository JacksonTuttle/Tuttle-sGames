/**
 * chipPiles.test.js — the bet display stays on the screen.
 *
 * The chip stack used to draw one chip per tap, so building 22,000 a thousand
 * at a time laid 22 chips in a row that ran off both edges of the phone and
 * over the felt. Chips of a kind now collapse into one pile with a count, the
 * way they'd be stacked on a real table.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';

import { chipPiles, BET_DENOMINATIONS } from '../../../pages/games/blackjack/utils/gameLogic';

describe('chipPiles', () => {
  it('is empty for an empty stack', () => {
    expect(chipPiles([])).toEqual([]);
  });

  it('counts repeats of one denomination into a single pile', () => {
    expect(chipPiles([1000, 1000, 1000])).toEqual([{ denomination: 1000, count: 3 }]);
  });

  it('keeps piles in denomination order, not tap order', () => {
    expect(chipPiles([1000, 5, 100, 5])).toEqual([
      { denomination: 5, count: 2 },
      { denomination: 100, count: 1 },
      { denomination: 1000, count: 1 },
    ]);
  });

  it('never grows past the number of denominations, however many taps', () => {
    // This is the whole point: 200 taps used to mean 200 chips on screen.
    const stack = Array.from({ length: 200 }, (_, i) => BET_DENOMINATIONS[i % BET_DENOMINATIONS.length]);
    expect(chipPiles(stack)).toHaveLength(BET_DENOMINATIONS.length);
  });

  it('preserves the bet total exactly', () => {
    const stack = [1000, 1000, 25, 5, 5, 5, 500];
    const total = stack.reduce((s, d) => s + d, 0);
    expect(chipPiles(stack).reduce((s, p) => s + p.denomination * p.count, 0)).toBe(total);
  });
});

describe('the betting UI', () => {
  const src = fs.readFileSync('src/pages/games/blackjack/BlackjackTable.jsx', 'utf8');
  const css = fs.readFileSync('src/pages/games/blackjack/css/Blackjack.css', 'utf8');

  it('renders piles rather than one element per chip', () => {
    expect(src).toContain('chipPiles(STACKS[betTarget])');
    // A per-click list is exactly what overflowed — nothing may render one.
    expect(src).not.toMatch(/pendingChips\.map|pendingPP\.map|pendingTP\.map/);
  });

  it('removes a chip by denomination, since piles have no click index', () => {
    // Matched without the variable name: this asserted `s.lastIndexOf(d)` and
    // broke when the stacks were moved into one round-stamped object, which is
    // a rename and not a regression. What has to stay true is that removal
    // finds a chip of that DENOMINATION rather than indexing into a click list.
    expect(src).toMatch(/\.lastIndexOf\(d\)/);
  });

  it('lets the pile row wrap instead of running off the screen', () => {
    const row = css.match(/\.bj-chip-stack-row \{[^}]*\}/)[0];
    expect(row).toContain('flex-wrap: wrap');
  });

  it('styles the pile count and the not-yet-placed chip', () => {
    expect(css).toContain('.bj-stack-chip-count');
    expect(css).toContain('.bj-chip.pending');
  });
});
