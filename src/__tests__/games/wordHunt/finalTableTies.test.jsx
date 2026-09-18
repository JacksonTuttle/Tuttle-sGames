/**
 * finalTableTies.test.jsx - the room's final table ranks ties the way every
 * other board here does.
 *
 * "If there is a tie in play with friends I've noticed in the leaderboard it
 * doesn't do ties like T1/T2" - two players on 2000 read as 1 and 2. The
 * daily leaderboard has used tour-style ranks since the start; the final
 * table numbered rows by position. Same rule now: equal scores share the
 * better rank and show as T1; the next distinct score takes the position
 * after the tie, not the next number.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import FinalTable from '../../../pages/games/wordHunt/components/FinalTable';
import { tieRanks } from '../../../pages/games/wordHunt/utils/wordHuntRoom';

const row = (uid, score) => ({ uid, name: uid, score, words: 1, list: [] });

describe('tieRanks', () => {
  it('SHARES THE BETTER RANK, marked T, and skips the position after a tie', () => {
    expect(tieRanks([row('a', 2000), row('b', 2000), row('c', 900)])).toEqual(['T1', 'T1', '3']);
    expect(tieRanks([row('a', 500), row('b', 400), row('c', 400), row('d', 400), row('e', 1)]))
      .toEqual(['1', 'T2', 'T2', 'T2', '5']);
  });

  it('numbers a clear finish plainly', () => {
    expect(tieRanks([row('a', 3), row('b', 2), row('c', 1)])).toEqual(['1', '2', '3']);
    expect(tieRanks([])).toEqual([]);
  });
});

describe('the final table', () => {
  it('SHOWS T1 FOR BOTH HALVES OF A TIE', () => {
    const { container } = render(
      <FinalTable table={[row('lil', 2000), row('jax', 2000)]} ready={{}} openUid={null} setOpenUid={() => {}} nameOf={u => u} />,
    );
    expect([...container.querySelectorAll('.wh-friends-rank')].map(n => n.textContent)).toEqual(['T1', 'T1']);
  });
});
