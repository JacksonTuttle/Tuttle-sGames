/**
 * placementRecap.test.js - the order and the settlers live in two files now.
 *
 * placementRecap.js holds the keys and labels; placementSettlers.js attaches a
 * settle function to each. They were ONE table until the settlers were pulled
 * out, and the reason they were pulled out is that GamesPage imports the labels
 * - so the home screen statically dragged golfTournamentStore, golfTournament,
 * dailyGolf, dailyRacer and dailyWordHunt into the entry chunk, 7.2kB gzipped,
 * to draw a menu.
 *
 * The failure that split creates is a game listed with no settler: its prizes
 * would silently stop being paid and nothing on screen would say so. The
 * settlers table is built FROM the key list to make that hard, and these check
 * the join actually produced what it should.
 *
 * The behaviour of the recap itself - what gets announced, what gets swallowed,
 * what survives a settler throwing - is covered against a real render in
 * components/placementRecap.test.jsx.
 */
import { describe, it, expect } from 'vitest';
import { PLACEMENT_GAME_KEYS, PLACEMENT_LABELS } from '../../utils/placementRecap';
import { PLACEMENT_GAMES } from '../../utils/placementSettlers';

describe('the settlers line up with the games', () => {
  it('GIVES EVERY LISTED GAME A SETTLER', () => {
    expect(PLACEMENT_GAMES).toHaveLength(PLACEMENT_GAME_KEYS.length);
    for (const g of PLACEMENT_GAMES) {
      expect(typeof g.settle,
        `${g.key} is listed but has no settler - its prizes would stop being `
        + 'paid with nothing on screen to say so')
        .toBe('function');
    }
  });

  it('keeps ONE ordering, not two that have to be kept in step', () => {
    // The order is the order the claim popups appear in. Two hand-maintained
    // lists would drift, and this is the cheapest possible way to say they
    // must not.
    expect(PLACEMENT_GAMES.map(g => g.key)).toEqual(PLACEMENT_GAME_KEYS.map(g => g.key));
  });

  it('names every game the recap can label', () => {
    // The other direction: a settled key with no label renders as a raw id in
    // the popup - "dailyWordHunt" instead of "Word Hunt".
    for (const g of PLACEMENT_GAME_KEYS) {
      expect(PLACEMENT_LABELS[g.key], `${g.key} has no label`).toBeTruthy();
    }
  });

  it('carries no settler for a game nobody lists', () => {
    // A settler with no entry in the key list is dead code that reads like a
    // paid game - the reverse of the drift above, and just as quiet.
    const keys = new Set(PLACEMENT_GAME_KEYS.map(g => g.key));
    for (const g of PLACEMENT_GAMES) {
      expect(keys.has(g.key), `${g.key} has a settler but is not listed`).toBe(true);
    }
  });
});
