/**
 * crapsHouseEdge.test.js — the paytable is right, not merely self-consistent.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * Reported: "Re-look at the craps payouts. I believe it is wrong." It was.
 * PLACE_ODDS paid 11:5 on the 2 and the 12 — 2.2 against true odds of 6:1,
 * which is a 54.3% house edge on that one bet while every other number on the
 * layout sat between 1.52% and 7.14%. The correct crapless figure is 11:2.
 *
 * ── WHY THE EXISTING TEST COULD NOT SEE IT ──────────────────────────────────
 *
 * gameLogic.test.js checks that placing the 2 pays what PLACE_ODDS says:
 *
 *     const [num, den] = PLACE_ODDS[n];
 *     expect(...).toContainEqual({ ... amount: Math.floor((10 * num) / den) });
 *
 * It reads the answer out of the table it is checking. That is a real test of
 * the ENGINE — it would catch a payout that ignored the ratio, or one that
 * rounded the wrong way — and it is structurally incapable of noticing that the
 * ratio itself is wrong. It passed happily for as long as the bug existed and
 * would pass on any number somebody typed in.
 *
 * So this derives everything from the 36 ways two dice fall, and compares the
 * paytable against that. Nothing here reads a payout to decide what a payout
 * should be.
 */
import { describe, it, expect } from 'vitest';
import {
  POINT_ODDS, PLACE_ODDS, HARDWAY_ODDS, FIELD_PAYOUT, PLACE_NUMBERS,
} from '../../../pages/games/craps/utils/gameLogic';

/** How many of the 36 ordered dice results make each total. */
const WAYS = (() => {
  const w = {};
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) w[a + b] = (w[a + b] || 0) + 1;
  return w;
})();

const ratio = ([num, den]) => num / den;

/**
 * The house edge on a bet that resolves only when `n` or a 7 shows.
 *
 * Every Place bet is that shape: it stands until one of the two arrives, so the
 * other 36 - ways(n) - 6 outcomes are not a loss, they are nothing. Working the
 * edge per DECISION rather than per roll is what makes these comparable to the
 * figures a casino publishes.
 */
const placeEdge = (n, odds) => {
  const win = WAYS[n];
  const lose = WAYS[7];
  const p = win / (win + lose);
  return -(p * ratio(odds) - (1 - p));
};

describe('the dice themselves', () => {
  it('add up to 36, or every number below is wrong', () => {
    expect(Object.values(WAYS).reduce((a, b) => a + b, 0)).toBe(36);
    expect(WAYS[7]).toBe(6);
    expect(WAYS[2]).toBe(1);
    expect(WAYS[12]).toBe(1);
    expect(WAYS[6]).toBe(5);
  });
});

describe('odds behind the line are TRUE odds', () => {
  it('pays exactly the ratio of sevens to that number', () => {
    // Free odds are the one bet on a craps table with no house edge at all,
    // which is a fact about the dice and not a design choice — so it can be
    // asserted exactly rather than as a band.
    for (const [n, odds] of Object.entries(POINT_ODDS)) {
      expect(ratio(odds), `odds behind ${n} are not true odds`)
        .toBeCloseTo(WAYS[7] / WAYS[n], 10);
    }
  });
});

describe('place bets sit where a real table puts them', () => {
  // Published crapless place edges: 6/8 1.52%, 5/9 4%, 4/10 6.67%, 3/11 6.25%,
  // 2/12 7.14%. The band is drawn just outside that, so a mistyped ratio lands
  // outside it long before it becomes a plausible alternative paytable.
  const CEILING = 0.08;

  it.each(PLACE_NUMBERS)('number %i keeps the house edge under 8%%', (n) => {
    const edge = placeEdge(n, PLACE_ODDS[n]);
    expect(edge,
      `placing the ${n} pays ${PLACE_ODDS[n].join(':')}, a ${(edge * 100).toFixed(1)}% `
      + 'house edge — no number on a real crapless layout is worse than 7.14%')
      .toBeLessThan(CEILING);
  });

  it.each(PLACE_NUMBERS)('number %i is not accidentally in the PLAYER’S favour', (n) => {
    // The other end of the band. A generous typo is still a bug, and it is the
    // one nobody reports.
    expect(placeEdge(n, PLACE_ODDS[n])).toBeGreaterThan(0);
  });

  it('THE 2 AND THE 12 PAY 11:2 — the bug this file was written for', () => {
    // Stated exactly as well as by band, because this is the pair that was
    // wrong and the band alone would accept several other wrong answers.
    expect(PLACE_ODDS[2]).toEqual([11, 2]);
    expect(PLACE_ODDS[12]).toEqual([11, 2]);
    expect(placeEdge(2, PLACE_ODDS[2])).toBeCloseTo(0.0714, 3);
    // What it used to be, so the failure message names the size of the mistake.
    expect(placeEdge(2, [11, 5])).toBeCloseTo(0.5429, 3);
  });

  it('is dearest on the numbers that are hardest to roll', () => {
    // The shape of a real layout: the 6 and 8 are the best bet on the table and
    // the 2 and 12 the worst. A paytable that inverts that is wrong even if
    // every individual edge is inside the band.
    expect(placeEdge(6, PLACE_ODDS[6])).toBeLessThan(placeEdge(5, PLACE_ODDS[5]));
    expect(placeEdge(5, PLACE_ODDS[5])).toBeLessThan(placeEdge(4, PLACE_ODDS[4]));
    expect(placeEdge(4, PLACE_ODDS[4])).toBeLessThan(placeEdge(2, PLACE_ODDS[2]));
  });

  it('pays the same on mirrored numbers', () => {
    // 4 and 10 are the same bet, and so are 5/9, 6/8, 3/11, 2/12. Paying them
    // differently is the typo this catches without knowing any real odds.
    for (const [a, b] of [[2, 12], [3, 11], [4, 10], [5, 9], [6, 8]]) {
      expect(PLACE_ODDS[a], `the ${a} and the ${b} pay differently`)
        .toEqual(PLACE_ODDS[b]);
    }
  });
});

describe('the rest of the layout', () => {
  it('pays hardways at the casino rate', () => {
    // Hard 4/10 at 7:1 and hard 6/8 at 9:1 are the standard, and both are
    // straightforward to check: a hardway resolves on the hard number (1 way),
    // the easy ways of that number, or a 7.
    expect(HARDWAY_ODDS[4]).toEqual([7, 1]);
    expect(HARDWAY_ODDS[10]).toEqual([7, 1]);
    expect(HARDWAY_ODDS[6]).toEqual([9, 1]);
    expect(HARDWAY_ODDS[8]).toEqual([9, 1]);
    for (const n of [4, 6, 8, 10]) {
      const lose = (WAYS[n] - 1) + WAYS[7];
      const edge = -((1 / (1 + lose)) * ratio(HARDWAY_ODDS[n]) - (lose / (1 + lose)));
      expect(edge, `hard ${n} is outside the range a real table pays`)
        .toBeGreaterThan(0);
      expect(edge).toBeLessThan(0.12);
    }
  });

  it('keeps the field a one-roll bet with the 2 and 12 paying extra', () => {
    // 5/6/7/8 are absent, which IS the bet — they lose. A field that paid on a
    // 7 would be the most generous bet ever printed.
    for (const n of [5, 6, 7, 8]) expect(FIELD_PAYOUT[n]).toBeUndefined();
    expect(ratio(FIELD_PAYOUT[2])).toBeGreaterThan(1);
    expect(ratio(FIELD_PAYOUT[12])).toBeGreaterThan(1);
    // The whole-field edge, from the dice: 16 of 36 win, and two of those pay
    // more than even money.
    const ev = [2, 3, 4, 9, 10, 11, 12]
      .reduce((sum, n) => sum + WAYS[n] * ratio(FIELD_PAYOUT[n]), 0) / 36
      - [5, 6, 7, 8].reduce((sum, n) => sum + WAYS[n], 0) / 36;
    expect(-ev, 'the field is outside what a real table pays').toBeGreaterThan(0);
    expect(-ev).toBeLessThan(0.06);
  });
});
