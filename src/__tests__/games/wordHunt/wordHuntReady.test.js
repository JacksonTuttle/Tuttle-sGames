/**
 * wordHuntReady.test.js — the ready gate, and seeing your own round.
 *
 * Both come from the same report. "Only the host got to see all of the words
 * that they got" had two causes at once:
 *
 *   1. The host alone decided when the next round began, and starting one wipes
 *      the entries — so the host, who had watched the reveal before deciding to
 *      tap, ended it for everybody else mid-sentence.
 *   2. Nothing ever listed a player's WHOLE round. The reveal shows shared words
 *      attributed to the group and then each player's unique ones, so a word two
 *      people found is listed under neither, and the final table had a score.
 */
import { describe, it, expect } from 'vitest';
import { allReady, standings } from
  '../../../pages/games/wordHunt/utils/wordHuntRoom';

const PLAYERS = [{ uid: 'ann' }, { uid: 'bo' }, { uid: 'cy' }];

describe('the ready gate', () => {
  it('is not satisfied until everybody has pressed it', () => {
    expect(allReady(PLAYERS, { ann: true, bo: true })).toBe(false);
  });

  it('is satisfied when they all have', () => {
    expect(allReady(PLAYERS, { ann: true, bo: true, cy: true })).toBe(true);
  });

  it('treats a missing map as nobody ready, not everybody', () => {
    /**
     * A room opened before this feature existed has no `ready` key at all, and
     * the dangerous reading is the optimistic one: it would start a round under
     * five people who never pressed anything, which is the exact bug the gate
     * is here to prevent.
     */
    expect(allReady(PLAYERS, undefined)).toBe(false);
    expect(allReady(PLAYERS, {})).toBe(false);
  });

  it('is not satisfied by an empty room', () => {
    // Otherwise `every` on an empty list is vacuously true and a room with
    // nobody in it reads as ready to start.
    expect(allReady([], { ann: true })).toBe(false);
  });

  it('ignores a departed player who is still in the ready map', () => {
    // leaveRoom deletes their key, but a snapshot can arrive with the player
    // already gone from `players` and the key not yet removed.
    expect(allReady([{ uid: 'ann' }], { ann: true, gone: false })).toBe(true);
  });

  it('counts only a literal true, not anything truthy', () => {
    // The field is written by setReady as a boolean. A string or a timestamp
    // arriving here means something else wrote it, and guessing is worse than
    // waiting.
    expect(allReady([{ uid: 'ann' }], { ann: 'yes' })).toBe(false);
    expect(allReady([{ uid: 'ann' }], { ann: 1 })).toBe(false);
  });
});

describe('the final table', () => {
  const ENTRIES = [
    { uid: 'ann', name: 'Ann', words: ['RATES', 'SLATE', 'ATE'] },
    { uid: 'bo', name: 'Bo', words: ['ate', 'RATES'] },
    { uid: 'cy', name: 'Cy', words: [] },
  ];

  it('carries every word a player found, not only their unique ones', () => {
    /**
     * The point of the whole change. RATES and ATE were found by more than one
     * player, so they appear in the reveal's SHARED phase and never under any
     * individual — before this, Bo could finish a round having seen no list of
     * what Bo found.
     */
    const bo = standings(ENTRIES).find(r => r.uid === 'bo');
    expect(bo.list.map(w => w.word).sort()).toEqual(['ATE', 'RATES']);
  });

  it('lists the longest words first, the way daily Word Hunt does', () => {
    const ann = standings(ENTRIES).find(r => r.uid === 'ann');
    expect(ann.list.map(w => w.word)).toEqual(['RATES', 'SLATE', 'ATE']);
  });

  it('scores each word in the list, so the row adds up to the total', () => {
    const ann = standings(ENTRIES).find(r => r.uid === 'ann');
    const summed = ann.list.reduce((s, w) => s + w.points, 0);
    expect(summed, 'the expandable list disagrees with the score beside it')
      .toBe(ann.score);
  });

  it('normalises case, so one player\'s lowercase is the same word', () => {
    const bo = standings(ENTRIES).find(r => r.uid === 'bo');
    expect(bo.list.map(w => w.word)).toContain('ATE');
  });

  it('gives a player who found nothing an empty list rather than no list', () => {
    // The row still opens; it says so. `undefined` here would throw on .length
    // in the row that renders it.
    const cy = standings(ENTRIES).find(r => r.uid === 'cy');
    expect(cy.list).toEqual([]);
  });

  it('still reports the count separately, which the row prints', () => {
    const ann = standings(ENTRIES).find(r => r.uid === 'ann');
    expect(ann.words).toBe(3);
    expect(ann.list).toHaveLength(3);
  });
});
