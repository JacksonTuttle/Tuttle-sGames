/**
 * blackjackLimits.test.js - the table limit, and the ceiling derived from it.
 *
 * "Blackjack max should be 25k a hand."
 *
 * The limit is not only a comfort feature. Until it existed there was no figure
 * a legitimate round could not exceed, so the security rule for a settlement had
 * to bound a payout against the player's own BALANCE (`base * 120 + 5000`) - a
 * bound that gets looser the richer the account is. MAX_BET makes an absolute
 * ceiling derivable, and firestore.rules now carries it as `dCoins <= 500000`.
 *
 * ── WHY THIS FILE RECOMPUTES THE CEILING INSTEAD OF ASSERTING 450,000 ────────
 *
 * Two numbers in two languages, one of which is only ever executed by Google's
 * servers. A hard-coded 450,000 here would keep agreeing with a hard-coded
 * 500,000 there long after somebody raised a side-bet paytable, and the way that
 * drift shows up in production is the WORST way round: a player has their best
 * round of the year, the settlement is refused, and the table wedges in 'payout'
 * retrying a write the rules will never accept.
 *
 * So the worst legitimate round is derived by asking the paytable itself - every
 * two-card and three-card combination is evaluated to find the real top
 * multiplier - and the split cap is measured by trying to split twice rather
 * than trusting the comment that says you cannot.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  MAX_BET, MAX_SIDE_BET, MAX_ROUND_WIN, clampBet,
  evaluatePerfectPairs, evaluate21Plus3, insuranceStake,
  createInitialTable, sitDown, placeBet, applyPlayerAction,
  BJ_SUITS, BJ_VALUES,
} from '../../../pages/games/blackjack/utils/gameLogic';

const card = (value, suit = '♠', faceUp = true) => ({ value, suit, faceUp });

/**
 * The BODY of isValidBlackjackSettlement, with its comments stripped out.
 *
 * ── WHY THE COMMENTS HAVE TO GO ─────────────────────────────────────────────
 *
 * The first version of this searched the whole function text, and deleting the
 * `dCoins <= base * 120 + 5000` clause outright did not fail it: the paragraph
 * explaining that clause quotes it verbatim a few lines further down. The test
 * was reading the rule's own prose back to itself. Comments here are long by
 * house style, so this is not a one-off - anything asserting a rule exists has
 * to look at the code.
 */
function settlementRuleCode() {
  const rules = readFileSync('firestore.rules', 'utf8');
  const from = rules.slice(rules.indexOf('function isValidBlackjackSettlement'));
  const body = from.slice(0, from.indexOf('\n    }'));
  return body.split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
}

/** The best multiplier Perfect Pairs will ever return, found by trying them all. */
function topPerfectPairsPayout() {
  let top = 0;
  for (const v1 of BJ_VALUES) {
    for (const s1 of BJ_SUITS) {
      for (const v2 of BJ_VALUES) {
        for (const s2 of BJ_SUITS) {
          const r = evaluatePerfectPairs([card(v1, s1), card(v2, s2)]);
          if (r && r.payout > top) top = r.payout;
        }
      }
    }
  }
  return top;
}

/**
 * The best multiplier 21+3 will ever return.
 *
 * 52^3 is 140k evaluations, which runs in well under a second - cheaper than
 * hand-picking the hands that are supposed to be the best ones, and it cannot
 * miss a new top entry the way a hand-picked list would.
 */
function top21Plus3Payout() {
  const deck = [];
  for (const v of BJ_VALUES) for (const s of BJ_SUITS) deck.push(card(v, s));
  let top = 0;
  for (const a of deck) {
    for (const b of deck) {
      for (const c of deck) {
        const r = evaluate21Plus3([a, b], c);
        if (r && r.payout > top) top = r.payout;
      }
    }
  }
  return top;
}

/** How many hands one seat can end a round with, measured by playing it out. */
function maxHandsPerSeat() {
  let table = createInitialTable();
  table = sitDown(table, 0, 'uid1', 'Alice');
  table = placeBet(table, 0, 100);
  // Hand-built rather than dealt: dealRound takes whatever the shoe gives, and
  // a test that needs a specific pair would otherwise have to stack the shoe
  // twice over. The only thing under test here is the split cap.
  table = {
    ...table,
    phase: 'playerTurns',
    activeSeat: 0,
    activeHand: 0,
    seats: table.seats.map((s, i) => (i === 0
      ? {
        ...s,
        hands: [{
          cards: [card('8', '♠'), card('8', '♥')],
          bet: 100, doubled: false, fromSplit: false,
          status: 'playing', result: null, payout: 0,
        }],
      }
      : s)),
  };

  // Split, then try to split each resulting hand again. A seat that could split
  // twice would double the main-bet term in the ceiling below.
  table = applyPlayerAction(table, 0, 'split', 'uid1');
  for (let handIndex = 0; handIndex < 4; handIndex++) {
    const before = table.seats[0].hands.length;
    // Aim the turn at the hand being tested, and give it a splittable pair -
    // otherwise the refusal proves nothing beyond "these two cards differ".
    table = {
      ...table,
      activeHand: handIndex,
      seats: table.seats.map((s, i) => (i === 0
        ? {
          ...s,
          hands: s.hands.map((h, hi) => (hi === handIndex
            ? { ...h, cards: [card('8', '♠'), card('8', '♥')], status: 'playing' }
            : h)),
        }
        : s)),
    };
    if (!table.seats[0].hands[handIndex]) break;
    table = applyPlayerAction(table, 0, 'split', 'uid1');
    if (table.seats[0].hands.length === before) break;
  }
  return table.seats[0].hands.length;
}

describe('the table limit', () => {
  it('is 25,000 a hand, with side bets a tenth of that', () => {
    // Spelled out once, because the number is the request itself: "Blackjack
    // max should be 25k a hand."
    expect(MAX_BET).toBe(25000);
    expect(MAX_SIDE_BET).toBe(2500);
  });

  it('clamps a stake above the limit rather than refusing the bet', () => {
    // Refusing would leave a seat that tapped too many chips with no bet at all
    // and no explanation. Clamping puts the maximum on the table.
    expect(clampBet(999999)).toBe(MAX_BET);
    expect(clampBet(999999, MAX_SIDE_BET)).toBe(MAX_SIDE_BET);
    expect(clampBet(10)).toBe(10);
  });

  it('rejects junk down to zero instead of writing NaN onto the table', () => {
    // `bet` is arithmetic in every payout path; one NaN there poisons the whole
    // round's net and the settlement rule sees a comparison that is neither
    // true nor false.
    expect(clampBet(undefined)).toBe(0);
    expect(clampBet(null)).toBe(0);
    expect(clampBet('abc')).toBe(0);
    expect(clampBet(-500)).toBe(0);
    expect(clampBet(12.9)).toBe(12);
  });

  it('applies at placeBet and not only in the UI', () => {
    // The table document is written by clients. A stake above the limit is
    // exactly what a hand-rolled write puts on it, and every payout is measured
    // against what the table says - so the clamp has to be here, where the
    // value is produced, and not only where chips are tapped.
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = placeBet(table, 0, 5000000, {
      perfectPairs: 5000000,
      twentyOnePlusThree: 5000000,
    });
    expect(table.seats[0].bet).toBe(MAX_BET);
    expect(table.seats[0].sideBets.perfectPairs).toBe(MAX_SIDE_BET);
    expect(table.seats[0].sideBets.twentyOnePlusThree).toBe(MAX_SIDE_BET);
  });

  it('remembers the stake it TOOK, not the one it was asked for', () => {
    // `lastBet` is what the Rebet button offers next round. Recording the raw
    // request put a number the table never accepted on the button - "Rebet
    // 90,000" - and then charged 25,000, which reads as the table pocketing the
    // difference. The seat's own `bet` was right the whole time, so nothing
    // else in the round would have said a word about it.
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = placeBet(table, 0, 90000, { perfectPairs: 90000, twentyOnePlusThree: 90000 });
    expect(table.seats[0].lastBet).toEqual({
      main: MAX_BET, pp: MAX_SIDE_BET, tp: MAX_SIDE_BET,
    });
  });
});

describe('the ceiling the rules enforce', () => {
  it('allows the worst round the paytable can actually produce', () => {
    const pp = topPerfectPairsPayout();
    const tp = top21Plus3Payout();
    const hands = maxHandsPerSeat();

    // Sanity on the derivation itself - if the search silently found nothing,
    // the sum below would be small and would "pass" for the wrong reason.
    expect(pp).toBeGreaterThan(0);
    expect(tp).toBeGreaterThan(0);
    expect(hands).toBeGreaterThan(0);

    // A winning hand pays its own bet, and a double has already doubled that
    // bet by the time it settles - so each hand is worth 2x the table limit.
    const main = hands * MAX_BET * 2;
    // Insurance pays 2:1 on half the main bet. It can never coincide with the
    // main win above (it only pays when the dealer HAS blackjack, which beats
    // every hand that is not itself one), so counting both over-states the
    // worst round. That is the safe direction for a ceiling.
    const insurance = insuranceStake(MAX_BET) * 2;
    const sides = MAX_SIDE_BET * pp + MAX_SIDE_BET * tp;
    const worst = main + insurance + sides;

    expect(worst).toBe(450000);
    expect(MAX_ROUND_WIN).toBeGreaterThanOrEqual(worst);
  });

  it('is the number firestore.rules actually carries', () => {
    // The point of the whole file. gameLogic.js can be as right as it likes;
    // the clause that refuses a forged payout is written in another language,
    // on another machine, and nothing else in this repo compares the two.
    const body = settlementRuleCode();
    // A REGEX WITH A WORD BOUNDARY, not toContain. `dCoins <= 500000` is a
    // substring of `dCoins <= 5000000`, so the obvious version of this test
    // passed with the ceiling loosened by a factor of ten - which is the exact
    // drift it exists to catch, and the sabotage run found it.
    expect(body,
      `isValidBlackjackSettlement must cap one settlement at MAX_ROUND_WIN `
      + `(${MAX_ROUND_WIN}); a mismatch either lets a forged payout through or `
      + `wedges the table refusing a real one`)
      .toMatch(new RegExp(`dCoins <= ${MAX_ROUND_WIN}\\b`));
  });

  it('leaves the balance-scaled bound in place underneath it', () => {
    // The absolute ceiling is not a replacement for `base * 120 + 5000`: that
    // one is what stops a SMALL account being paid a large-but-under-500k
    // number it could never have staked.
    expect(settlementRuleCode(),
      'the balance-scaled bound is gone, so a 10-coin account can be paid '
      + '499,999 in one settlement and the absolute ceiling will not notice')
      .toContain('dCoins <= base * 120 + 5000');
  });
});
