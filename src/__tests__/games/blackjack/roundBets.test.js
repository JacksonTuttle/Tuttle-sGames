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
  FRESH_BETS, betsForRound, editBets, stackTotal, stakeLimitFor, chipFits,
} from '../../../pages/games/blackjack/utils/roundBets';
import { MAX_BET, MAX_SIDE_BET } from '../../../pages/games/blackjack/utils/gameLogic';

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

describe('the house limit on a stack', () => {
  const src = fs.readFileSync('src/pages/games/blackjack/BlackjackTable.jsx', 'utf8');
  // The clamp inside placeBet is the control and is covered by
  // blackjackLimits.test.js. These are about the PANEL: the number the player
  // is watching add up has to be a number the table will actually accept, or
  // the seat comes back holding less than the button promised.
  it('lets a chip on while the stack is under the limit', () => {
    expect(chipFits({ main: [1000] }, 'main', 1000)).toBe(true);
    expect(chipFits({ pp: [1000] }, 'pp', 1000)).toBe(true);
  });

  it('refuses the chip that would carry the stack OVER, not the one that lands on it', () => {
    // Exactly on the limit is a legal bet. Off-by-one here costs the player the
    // top chip of the maximum hand.
    expect(chipFits({ main: [MAX_BET - 1000] }, 'main', 1000)).toBe(true);
    expect(chipFits({ main: [MAX_BET] }, 'main', 1)).toBe(false);
    expect(chipFits({ tp: [MAX_SIDE_BET] }, 'tp', 1)).toBe(false);
  });

  it('holds the side bets to their own, much lower limit', () => {
    // A side bet at the main limit would pay 2,500,000 on suited trips — more
    // than the whole daily gambling cap. The two limits are not the same number
    // and this is the cheapest possible statement of that.
    expect(stakeLimitFor('main')).toBe(MAX_BET);
    expect(stakeLimitFor('pp')).toBe(MAX_SIDE_BET);
    expect(stakeLimitFor('tp')).toBe(MAX_SIDE_BET);
    expect(chipFits({ pp: [MAX_SIDE_BET] }, 'pp', 1)).toBe(false);
    // ...and the same stack on the main target is nowhere near its limit.
    expect(chipFits({ main: [MAX_SIDE_BET] }, 'main', 1000)).toBe(true);
  });

  it('survives an absent stack', () => {
    // betsForRound hands back FRESH_BETS for a stale round, and a target that
    // has never been touched reads as undefined. Throwing here would take the
    // whole betting panel down between rounds.
    expect(chipFits({}, 'main', 100)).toBe(true);
    expect(chipFits(undefined, 'main', 100)).toBe(true);
  });

  it('is what the chip buttons are disabled by', () => {
    // Same wiring check as above: the helper being right is worth nothing if
    // the panel still only asks whether the player can afford the chip.
    expect(src, 'the denomination chips are not checking the table limit')
      .toContain('!chipFits(STACKS, betTarget, d)');
    expect(src, 'nothing on screen names the limit, so a greyed-out chip row '
      + 'looks like a bug')
      .toContain('Table limit:');
  });
});
