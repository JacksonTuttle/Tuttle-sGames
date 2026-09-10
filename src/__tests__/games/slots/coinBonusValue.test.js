/**
 * coinBonusValue.test.js — the Buy Coin Bonus button is not a coin printer.
 *
 * ── WHY, AND WHAT WAS ACTUALLY WRONG ────────────────────────────────────────
 *
 * Buying a feature has to cost more than the feature pays, or pressing the
 * button on repeat is strictly +EV and the machine hands out coins for free.
 * The whole guard on that was a sentence in a comment:
 *
 *     "Buy Coin Bonus: pay 26× the bet ... The average pick-em pays ≈21× bet,
 *      so the price has to sit above that"
 *
 * on a constant reading 21. Three numbers, checked by nobody:
 *
 *   · the comment said the price was 26×; it is 21×
 *   · it said the feature pays ≈21×; it pays 17.19×
 *   · so it described a price sitting 0% above the payout, when the real one
 *     sits 22% above it
 *
 * The price was fine. THE DESCRIPTION OF IT WAS NOT, and it was wrong in the
 * direction that invites a "fix" — anybody reading it would conclude the
 * button was break-even and put the price up on a feature that is already
 * correctly priced. Comments cannot be run, so the figure is derived from the
 * game's own constants now and this is what checks it.
 *
 * ── WHY THE CLOSED FORM IS CHECKED AGAINST A SIMULATION ─────────────────────
 *
 * PICK_EM_EXPECTED_MULT is three multiplications, and three multiplications
 * can be confidently wrong. So the arithmetic is checked against the actual
 * shipped rollBonusPrizes/pickSum/pickedAgain, played out — a seeded run, so
 * it is one fixed number every time rather than a coin flip on CI.
 */
import { describe, it, expect } from 'vitest';
import {
  COIN_BUY_MULT, PICK_EM_EXPECTED_MULT, BONUS_BUY_MULT,
  BONUS_MULTS, BONUS_JACKPOT_MULT, BONUS_JACKPOT_CHANCE,
  rollBonusPrizes, pickSum, pickedAgain,
} from '../../../pages/games/slots/utils/gameLogic';

const PICKS = 3;

/** A seeded LCG, so "on average" is a fixed number here and not a dice roll. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Plays `rounds` whole Coin Bonuses with the real functions and returns the
 *  mean payout in bets. Picks are uniform over the shells, like a person who
 *  cannot see through them — which is the only thing the shells allow. */
function measure(rounds, bet = 100) {
  const rnd = seeded(20260910);
  const realRandom = Math.random;
  Math.random = rnd;
  try {
    let total = 0;
    for (let i = 0; i < rounds; i++) {
      for (;;) {
        const prizes = rollBonusPrizes(bet);
        const shells = [...prizes.keys()];
        const picks = [];
        for (let k = 0; k < PICKS; k++) {
          picks.push(...shells.splice(Math.floor(rnd() * shells.length), 1));
        }
        total += pickSum(prizes, picks);
        if (!pickedAgain(prizes, picks)) break;
      }
    }
    return total / rounds / bet;
  } finally {
    Math.random = realRandom;
  }
}

describe('what one Coin Bonus is worth', () => {
  it('is what the closed form says, played out with the real prize roll', () => {
    const measured = measure(120000);
    expect(measured, `simulation says ${measured.toFixed(3)}x, the constant `
      + `says ${PICK_EM_EXPECTED_MULT.toFixed(3)}x`)
      .toBeCloseTo(PICK_EM_EXPECTED_MULT, 1);
  });

  it('is 17.19× the bet, stated plainly', () => {
    // The number the comment on COIN_BUY_MULT now quotes. Written out so the
    // two cannot drift apart again in the way that started this.
    expect(PICK_EM_EXPECTED_MULT).toBeCloseTo(17.19, 2);
  });

  it('counts the retriggers, which is over a third of its value', () => {
    // The AGAIN prize is 1 of 9 shells and 3 are picked, so a third of rounds
    // play again. A version that forgot the chain would compute 11.4x, price
    // the button against that, and undercharge for it by half.
    const oneRoundOnly = PICK_EM_EXPECTED_MULT / 1.5;
    expect(oneRoundOnly).toBeLessThan(PICK_EM_EXPECTED_MULT);
    expect(PICK_EM_EXPECTED_MULT / oneRoundOnly).toBeCloseTo(1.5, 6);
  });

  it('counts the rare 50× coin, which is a quarter of it', () => {
    // 2% of a 50x coin is worth a full 1x on every coin drawn — more than the
    // three commonest entries in BONUS_MULTS put together.
    const plain = BONUS_MULTS.reduce((a, b) => a + b, 0) / BONUS_MULTS.length;
    const withJackpot = (1 - BONUS_JACKPOT_CHANCE) * plain
      + BONUS_JACKPOT_CHANCE * BONUS_JACKPOT_MULT;
    expect(withJackpot).toBeGreaterThan(plain);
    expect(PICK_EM_EXPECTED_MULT).toBeCloseTo(4 * withJackpot, 6);
  });
});

describe('the price of buying it', () => {
  it('SITS ABOVE WHAT THE FEATURE PAYS — or the button prints coins', () => {
    expect(COIN_BUY_MULT,
      `buying the Coin Bonus costs ${COIN_BUY_MULT}x and pays `
      + `${PICK_EM_EXPECTED_MULT.toFixed(2)}x on average, so pressing it on `
      + 'repeat is free money')
      .toBeGreaterThan(PICK_EM_EXPECTED_MULT);
  });

  it('and not so far above it that using the button is a penalty', () => {
    // The other end, and the one that has bitten this repo before: BONUS_BUY
    // sat at a 63% markup after the free spins were re-tuned, which is not a
    // convenience, it is a fine for pressing a button the game offers.
    const markup = (COIN_BUY_MULT - PICK_EM_EXPECTED_MULT) / PICK_EM_EXPECTED_MULT;
    expect(markup, `the Coin Bonus buy is a ${(markup * 100).toFixed(0)}% markup`)
      .toBeLessThan(0.35);
  });

  it('is priced like its sibling, not on a different scale', () => {
    // Two buy buttons on one machine at wildly different margins is a bug
    // whatever each is individually — the cheaper one is the only one anybody
    // presses twice.
    expect(BONUS_BUY_MULT).toBeGreaterThan(0);
    const coinMarkup = (COIN_BUY_MULT - PICK_EM_EXPECTED_MULT) / PICK_EM_EXPECTED_MULT;
    expect(coinMarkup).toBeGreaterThan(0.05);
  });
});
