/**
 * roundBets.test.js — you can only ever bet the chips you put down THIS round.
 *
 * The bug being locked out is in utils/roundBets.js at length. Short version:
 * the pending chip stacks were cleared by an effect keyed on the round number,
 * an effect runs a frame after the render that triggers it, and handlePlaceBet
 * reads the stack total — so for one frame the new round showed the previous
 * round's chips with "Place Bet" live and reading the previous round's amount.
 * A tap there spent coins the player never chose to spend.
 *
 * ── WHY THIS IS ARITHMETIC AND NOT A RENDER TEST ────────────────────────────
 *
 * The bug is a frame that should not exist, and Testing Library flushes effects
 * before an assertion can see one — so a test that mounted the table, advanced
 * the round and then checked the button would pass just as happily with the old
 * effect back in place. It would be measuring the state AFTER the bad frame.
 *
 * The fix was to make the bad frame unrepresentable rather than short-lived:
 * the chips carry the round they were placed in, so "which chips are in play"
 * is a question about the data and not about what has run yet. That is a pure
 * function, and a pure function can be asked directly.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import {
  FRESH_BETS, betsForRound, editBets, stackTotal,
} from '../../../pages/games/blackjack/utils/roundBets';

/** A player mid-way through betting round 7: 150 on the main, 25 on 21+3. */
const round7 = { round: 7, main: [100, 50], pp: [], tp: [25], target: 'tp' };

describe('the chips in play', () => {
  it('are the ones placed in this round', () => {
    expect(betsForRound(round7, 7)).toBe(round7);
  });

  it('ARE NOTHING AT ALL ONCE THE ROUND MOVES ON — the money bug', () => {
    // The whole point. Without this the next line reads 150, the Place Bet
    // button is live, and a thumb already on its way down spends it.
    const carried = betsForRound(round7, 8);
    expect(stackTotal(carried.main), 'last round\'s bet is still staked').toBe(0);
    expect(stackTotal(carried.tp), 'last round\'s side bet is still staked').toBe(0);
  });

  it('are nothing before any round has started', () => {
    expect(stackTotal(betsForRound(FRESH_BETS, null).main)).toBe(0);
    expect(stackTotal(betsForRound(round7, null).main)).toBe(0);
  });

  it('survive a missing table rather than throwing', () => {
    // roundNumber is `table?.roundNumber ?? null` and the table is null while
    // it loads, so this is the first thing that runs on every visit.
    expect(betsForRound(undefined, null)).toBe(FRESH_BETS);
    expect(betsForRound(null, 3)).toBe(FRESH_BETS);
  });

  it('KEEP A STABLE IDENTITY when empty, so nothing downstream churns', () => {
    // A fresh literal per call would give every render a new object and defeat
    // the memos that hang off it.
    expect(betsForRound(round7, 8)).toBe(betsForRound(round7, 9));
  });

  it('CANNOT BE MUTATED BY A CALLER — every empty round shares these arrays', () => {
    // This found a real hole when it was written. Object.freeze is SHALLOW, so
    // the first version froze the wrapper and left `.main` writable — and that
    // array is handed to every round that starts empty, for the life of the
    // tab. The push below succeeded, and the two tests after this one then
    // failed reading a 500 chip nobody had placed. That is precisely what it
    // would have done to a player.
    expect(() => { FRESH_BETS.main.push(500); }).toThrow();
    expect(() => { FRESH_BETS.pp.push(500); }).toThrow();
    expect(() => { FRESH_BETS.tp.push(500); }).toThrow();
    expect(stackTotal(FRESH_BETS.main)).toBe(0);
  });
});

describe('placing a chip', () => {
  it('adds to this round and stamps it', () => {
    const next = editBets(FRESH_BETS, 3, b => ({ main: [...b.main, 25] }));
    expect(next.round).toBe(3);
    expect(stackTotal(next.main)).toBe(25);
  });

  it('STARTS A FRESH STACK rather than topping up a dead one', () => {
    // The other half of the same bug: if an edit read the stale stack, the
    // first chip of the new round would land on top of last round's 150 and
    // the player would be betting 175 having tapped a 25.
    const next = editBets(round7, 8, b => ({ main: [...b.main, 25] }));
    expect(next.round).toBe(8);
    expect(stackTotal(next.main), 'topped up last round\'s bet').toBe(25);
    expect(next.tp, 'carried a side bet across the round boundary').toEqual([]);
  });

  it('leaves the round it came from untouched', () => {
    const before = JSON.stringify(round7);
    editBets(round7, 7, b => ({ main: [...b.main, 5] }));
    expect(JSON.stringify(round7)).toBe(before);
  });

  it('keeps the other stacks and the selected target', () => {
    const next = editBets(round7, 7, b => ({ main: [...b.main, 5] }));
    expect(next.tp).toEqual([25]);
    expect(next.target).toBe('tp');
  });
});

describe('stackTotal', () => {
  it('adds a stack up', () => {
    expect(stackTotal([100, 50, 25, 25])).toBe(200);
  });

  it('treats nothing as nothing', () => {
    expect(stackTotal([])).toBe(0);
    expect(stackTotal(undefined)).toBe(0);
  });
});

describe('the table actually uses it', () => {
  // The helper being right is worth nothing if BlackjackTable still keeps four
  // loose states and an effect. This is the wiring, checked the way
  // commitTurn.test.js checks its two call sites.
  const src = fs.readFileSync('src/pages/games/blackjack/BlackjackTable.jsx', 'utf8');

  it('reads the chips through betsForRound', () => {
    expect(src).toContain('betsForRound(bets, roundNumber)');
  });

  it('HAS NO EFFECT LEFT THAT CLEARS THE CHIPS', () => {
    // The exact shape that caused it. If this comes back, so does the bug.
    expect(src, 'the chip stacks are being cleared by an effect again')
      .not.toMatch(/useEffect\([^)]*\{\s*setChipStack\(\[\]\)/);
    expect(src, 'there is a raw chip-stack setter again').not.toContain('setChipStack');
  });

  it('sums the bet through stackTotal rather than re-deriving it', () => {
    expect(src).toContain('const betAmount = stackTotal(chipStack)');
  });
});
