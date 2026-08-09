/**
 * standings.test.js — the placing line attached to a shared score.
 *
 * It has to agree with what the leaderboards themselves display, or a shared
 * score claims a position the board disagrees with. The tie convention is
 * the tour one both leaderboards use: equal scores share the better rank,
 * and the next player drops by however many are tied.
 */
import { describe, it, expect } from 'vitest';
import { ordinal, standingFor, standingLine } from '../../utils/standings';

const strokes = { valueOf: e => e.totalStrokes, better: 'low' };
const points = { valueOf: e => e.points, better: 'high' };

describe('ordinal', () => {
  it('handles the usual suffixes', () => {
    expect([1, 2, 3, 4, 21, 22, 23].map(ordinal))
      .toEqual(['1st', '2nd', '3rd', '4th', '21st', '22nd', '23rd']);
  });

  it('handles the teens, which break the pattern', () => {
    expect([11, 12, 13, 111, 112].map(ordinal))
      .toEqual(['11th', '12th', '13th', '111th', '112th']);
  });
});

describe('standingFor', () => {
  const board = [
    { uid: 'a', totalStrokes: 20 },
    { uid: 'b', totalStrokes: 24 },
    { uid: 'c', totalStrokes: 27 },
  ];

  it('places the best score first when lower wins', () => {
    expect(standingFor(board, 'a', strokes)).toEqual({ rank: 1, tied: false, total: 3 });
    expect(standingFor(board, 'c', strokes)).toEqual({ rank: 3, tied: false, total: 3 });
  });

  it('places the highest score first when higher wins', () => {
    const wh = [{ uid: 'a', points: 10 }, { uid: 'b', points: 90 }];
    expect(standingFor(wh, 'b', points)).toMatchObject({ rank: 1 });
    expect(standingFor(wh, 'a', points)).toMatchObject({ rank: 2 });
  });

  it('lets tied players share the better rank, as the leaderboards do', () => {
    const tied = [
      { uid: 'a', totalStrokes: 20 },
      { uid: 'b', totalStrokes: 20 },
      { uid: 'c', totalStrokes: 25 },
    ];
    expect(standingFor(tied, 'a', strokes)).toEqual({ rank: 1, tied: true, total: 3 });
    expect(standingFor(tied, 'b', strokes)).toEqual({ rank: 1, tied: true, total: 3 });
    // Two ahead of c, so third — not second.
    expect(standingFor(tied, 'c', strokes)).toEqual({ rank: 3, tied: false, total: 3 });
  });

  it('does not depend on the rows being sorted', () => {
    const shuffled = [board[2], board[0], board[1]];
    expect(standingFor(shuffled, 'a', strokes)).toMatchObject({ rank: 1 });
  });

  it('leaves unranked entries out of both the rank and the total', () => {
    const withDnf = [
      { uid: 'a', timeMs: 60000 },
      { uid: 'b', timeMs: 70000 },
      { uid: 'dnf', timeMs: 1800001, dnf: true },
    ];
    const opts = { valueOf: e => e.timeMs, better: 'low', eligible: e => !e.dnf };
    expect(standingFor(withDnf, 'b', opts)).toEqual({ rank: 2, tied: false, total: 2 });
    expect(standingFor(withDnf, 'dnf', opts)).toBeNull();
  });

  it('returns nothing for a player who is not on the board', () => {
    expect(standingFor(board, 'nobody', strokes)).toBeNull();
    expect(standingFor([], 'a', strokes)).toBeNull();
    expect(standingFor(null, 'a', strokes)).toBeNull();
    expect(standingFor(board, null, strokes)).toBeNull();
  });
});

describe('standingLine', () => {
  const board = [
    { uid: 'a', totalStrokes: 20 },
    { uid: 'b', totalStrokes: 24 },
    { uid: 'c', totalStrokes: 27 },
    { uid: 'd', totalStrokes: 31 },
  ];

  it('medals the top three and plain-numbers the rest', () => {
    expect(standingLine(board, 'a', strokes)).toBe('🥇 1st of 4');
    expect(standingLine(board, 'b', strokes)).toBe('🥈 2nd of 4');
    expect(standingLine(board, 'c', strokes)).toBe('🥉 3rd of 4');
    expect(standingLine(board, 'd', strokes)).toBe('4th of 4');
  });

  it('marks a tie with T and drops the medal', () => {
    // Claiming a solo 🥇 while sharing the top score would overstate it.
    const tied = [
      { uid: 'a', totalStrokes: 20 },
      { uid: 'b', totalStrokes: 20 },
      { uid: 'c', totalStrokes: 25 },
    ];
    expect(standingLine(tied, 'a', strokes)).toBe('T1st of 3');
  });

  it('says nothing when the player is alone on the board', () => {
    // "1st of 1" is a boast about beating nobody.
    expect(standingLine([{ uid: 'a', totalStrokes: 20 }], 'a', strokes)).toBeNull();
  });

  it('says nothing for a player with no ranked entry', () => {
    expect(standingLine(board, 'nobody', strokes)).toBeNull();
  });
});
