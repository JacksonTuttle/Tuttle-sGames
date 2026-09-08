/**
 * blackjackDebt.test.js — you cannot stake more than you have.
 *
 * ── THE BUG ─────────────────────────────────────────────────────────────────
 *
 * "People are able to double down and go into debt on blackjack."
 *
 * Blackjack settles ONCE, at the end of the round. Placing a bet writes no
 * coins — nothing leaves the balance until settleRoundPayouts runs — so while
 * the stake is on the felt, `coins` still reads as the player's whole balance.
 *
 * Every affordability check in the table compared against that number and
 * ignored what was already committed:
 *
 *   Double     `coins < hand.bet`               25,000 coins, 25,000 bet,
 *                                               doubles to 50,000, settles for
 *                                               more than they own.
 *   Split      the same check, same hole — a second hand of the same size.
 *   Insurance  `coins < cost`, a THIRD stake on a round whose first two are
 *              still unsettled.
 *
 * Each one is individually affordable and collectively is not, which is why it
 * needed somebody to actually do it before anybody noticed.
 *
 * ── WHY THE TEST IS ABOUT EXPOSURE AND NOT ABOUT DOUBLE ─────────────────────
 *
 * Fixing Double alone leaves Split and Insurance, and a test aimed at the
 * doubling arithmetic would have passed on a build with both still broken. The
 * property is "the seat's total exposure never exceeds the balance", and
 * outstandingStake is the one function that answers it — so that is what is
 * pinned, plus the wiring that makes all three call sites ask it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  outstandingStake, canAfford, stakeForSeat, bustLossForSeat, insuranceStake,
} from '../../../pages/games/blackjack/utils/gameLogic';

const card = (value, suit = '♠') => ({ value, suit, faceUp: true });
const hand = (bet, status = 'playing') => ({
  cards: [card('8'), card('9')], bet, doubled: false, fromSplit: false,
  status, result: null, payout: 0,
});
const seat = (over = {}) => ({
  occupied: true, uid: 'me', bet: 0, hands: [],
  sideBets: { perfectPairs: 0, twentyOnePlusThree: 0, insurance: 0 },
  ...over,
});

describe('what a seat still stands to lose', () => {
  it('is the whole stake, not the hand being acted on', () => {
    const s = seat({
      hands: [hand(25000)],
      sideBets: { perfectPairs: 2500, twentyOnePlusThree: 2500, insurance: 0 },
    });
    expect(outstandingStake(s)).toBe(30000);
  });

  it('counts BOTH halves of a split', () => {
    expect(outstandingStake(seat({ hands: [hand(25000), hand(25000)] }))).toBe(50000);
  });

  it('TAKES A BUSTED HAND BACK OUT, because that stake already left the balance', () => {
    // A bust settles the instant it happens — see bustLossForSeat and
    // isValidBustSettlement. Counting it here would charge the player twice and
    // refuse a double they can comfortably afford, which is the same bug
    // pointing the other way and just as annoying.
    const s = seat({ hands: [hand(25000, 'bust'), hand(25000)] });
    expect(stakeForSeat(s)).toBe(50000);
    expect(bustLossForSeat(s)).toBe(25000);
    expect(outstandingStake(s)).toBe(25000);
  });

  it('never goes negative, whatever the board says', () => {
    // Defensive: a seat whose recorded bust exceeds its stake is nonsense, but
    // a negative exposure would make canAfford permissive rather than strict.
    const s = seat({ hands: [hand(0, 'bust')], sideBets: {} });
    expect(outstandingStake(s)).toBeGreaterThanOrEqual(0);
  });
});

describe('the exact hand that went into debt', () => {
  // 25,000 coins, the whole lot on one hand at the table maximum.
  const s = seat({ hands: [hand(25000)] });

  it('REFUSES THE DOUBLE that would stake 50,000 against 25,000', () => {
    expect(canAfford(s, 25000, 25000),
      'doubling a 25,000 bet on a 25,000 balance was allowed — losing it '
      + 'settles for 50,000 and the player ends up owing coins')
      .toBe(false);
  });

  it('allows it for somebody who can actually cover both halves', () => {
    // The other side of the boundary. A rule that refused every double would
    // "fix" this and quietly remove the move from the game.
    expect(canAfford(s, 50000, 25000)).toBe(true);
    // And exactly on the line is affordable — 50,000 covers 50,000.
    expect(canAfford(s, 49999, 25000)).toBe(false);
  });

  it('refuses a SPLIT on the same balance, which is the same commitment', () => {
    expect(canAfford(s, 25000, 25000)).toBe(false);
  });

  it('refuses INSURANCE once the round is already fully staked', () => {
    // Insurance is half the main bet, and it is a third stake on a round whose
    // first two have not settled.
    const cost = insuranceStake(25000);
    expect(cost).toBe(12500);
    expect(canAfford(s, 25000, cost)).toBe(false);
    expect(canAfford(s, 40000, cost)).toBe(true);
  });

  it('still lets a side-bet-heavy seat act within its means', () => {
    const heavy = seat({
      hands: [hand(1000)],
      sideBets: { perfectPairs: 2500, twentyOnePlusThree: 2500, insurance: 0 },
    });
    expect(outstandingStake(heavy)).toBe(6000);
    expect(canAfford(heavy, 7000, 1000)).toBe(true);
    expect(canAfford(heavy, 6500, 1000)).toBe(false);
  });

  it('treats junk as unaffordable rather than as free', () => {
    expect(canAfford(s, undefined, 1)).toBe(false);
    expect(canAfford(s, NaN, 1)).toBe(false);
  });
});

describe('every place that can add a stake asks the same function', () => {
  const src = readFileSync('src/pages/games/blackjack/BlackjackTable.jsx', 'utf8');

  it('DOUBLE AND SPLIT CHECK EXPOSURE, not the bet in front of them', () => {
    // The transaction is the control — the button is advice, and a client that
    // never renders one can still send the write.
    expect(src, 'the double/split transaction is back to comparing coins '
      + 'against a single hand’s bet')
      .toContain('canAfford(t.seats[seatIndex], coins, hand.bet)');
    expect(src).not.toMatch(/if\s*\(coins\s*<\s*hand\.bet\)/);
  });

  it('insurance checks it too', () => {
    expect(src).toContain('canAfford(t.seats[seatIndex], coins, cost)');
    expect(src).not.toMatch(/if\s*\(coins\s*<\s*cost\)/);
  });

  it('AND THE BUTTONS AGREE WITH THE TRANSACTION', () => {
    // A live button whose write is refused does nothing and says nothing. The
    // two used to ask different questions, which is how the double button
    // stayed lit for a bet the table would not accept.
    expect(src).toContain('canAfford(mySeat, coinsData.coins, myHand.bet)');
    expect(src).toContain('canAfford(mySeat, coinsData.coins, insuranceCost)');
    expect(src, 'the insurance button is back to a bare balance comparison')
      .not.toMatch(/disabled=\{coinsData\.coins\s*<\s*insuranceCost\}/);
  });
});
