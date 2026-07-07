import { describe, it, expect } from 'vitest';
import {
  handValue, isBlackjack, dealerShouldHit, computeBJAction, computeAIBet,
  evaluatePerfectPairs, evaluate21Plus3, createShoe, createInitialTable,
  dealRound, applyPlayerAction, advanceAfterAction, runDealerTurn, settleRound,
  startBettingPhase, sitDown, standUp, placeBet, playAITurn,
  placeInsurance, resolveInsurancePhase,
  NUM_SEATS, BET_DENOMINATIONS,
} from '../../../pages/games/blackjack/utils/gameLogic';

const card = (value, suit = '♠', faceUp = true) => ({ value, suit, faceUp });

describe('handValue', () => {
  it('sums simple hands', () => {
    expect(handValue([card('5'), card('7')])).toEqual({ value: 12, soft: false });
  });

  it('counts an ace as 11 when it fits (soft hand)', () => {
    expect(handValue([card('A'), card('6')])).toEqual({ value: 17, soft: true });
  });

  it('drops an ace to 1 to avoid busting', () => {
    expect(handValue([card('A'), card('9'), card('5')])).toEqual({ value: 15, soft: false });
  });

  it('handles two aces (soft 12)', () => {
    expect(handValue([card('A'), card('A')])).toEqual({ value: 12, soft: true });
  });

  it('treats face cards as 10', () => {
    expect(handValue([card('K'), card('Q')])).toEqual({ value: 20, soft: false });
  });
});

describe('isBlackjack / dealerShouldHit', () => {
  it('detects a natural blackjack', () => {
    expect(isBlackjack([card('A'), card('K')])).toBe(true);
    expect(isBlackjack([card('7'), card('7'), card('7')])).toBe(false);
    expect(isBlackjack([card('10'), card('9')])).toBe(false);
  });

  it('dealer hits below 17, stands on 17+ including soft 17', () => {
    expect(dealerShouldHit([card('10'), card('6')])).toBe(true);
    expect(dealerShouldHit([card('A'), card('6')])).toBe(false); // soft 17
    expect(dealerShouldHit([card('10'), card('7')])).toBe(false);
  });
});

describe('side bets', () => {
  it('Perfect Pairs: same suit pays 30:1', () => {
    expect(evaluatePerfectPairs([card('8', '♠'), card('8', '♠')])).toEqual({ result: 'Perfect Pair', payout: 30 });
  });

  it('Perfect Pairs: same color pays 10:1', () => {
    expect(evaluatePerfectPairs([card('8', '♠'), card('8', '♣')])).toEqual({ result: 'Colored Pair', payout: 10 });
  });

  it('Perfect Pairs: mixed color pays 5:1', () => {
    expect(evaluatePerfectPairs([card('8', '♠'), card('8', '♥')])).toEqual({ result: 'Mixed Pair', payout: 5 });
  });

  it('Perfect Pairs: no pair returns null', () => {
    expect(evaluatePerfectPairs([card('8', '♠'), card('9', '♥')])).toBeNull();
  });

  it('21+3: flush', () => {
    const result = evaluate21Plus3([card('2', '♠'), card('9', '♠')], card('K', '♠'));
    expect(result).toEqual({ result: 'Flush', payout: 5 });
  });

  it('21+3: straight', () => {
    const result = evaluate21Plus3([card('5', '♠'), card('6', '♥')], card('7', '♦'));
    expect(result).toEqual({ result: 'Straight', payout: 10 });
  });

  it('21+3: ace-low straight', () => {
    const result = evaluate21Plus3([card('A', '♠'), card('2', '♥')], card('3', '♦'));
    expect(result).toEqual({ result: 'Straight', payout: 10 });
  });

  it('21+3: three of a kind', () => {
    const result = evaluate21Plus3([card('9', '♠'), card('9', '♥')], card('9', '♦'));
    expect(result).toEqual({ result: 'Three of a Kind', payout: 30 });
  });

  it('21+3: straight flush', () => {
    const result = evaluate21Plus3([card('5', '♠'), card('6', '♠')], card('7', '♠'));
    expect(result).toEqual({ result: 'Straight Flush', payout: 40 });
  });

  it('21+3: suited trips', () => {
    const result = evaluate21Plus3([card('9', '♠'), card('9', '♠')], card('9', '♠'));
    expect(result).toEqual({ result: 'Suited Trips', payout: 100 });
  });

  it('21+3: nothing returns null', () => {
    const result = evaluate21Plus3([card('2', '♠'), card('9', '♥')], card('K', '♦'));
    expect(result).toBeNull();
  });
});

describe('computeBJAction (basic strategy)', () => {
  it('always splits aces', () => {
    expect(computeBJAction([card('A'), card('A')], card('6'), true, true)).toBe('split');
  });

  it('always splits 8s', () => {
    expect(computeBJAction([card('8'), card('8')], card('10'), true, true)).toBe('split');
  });

  it('doubles hard 11 against a low dealer card', () => {
    expect(computeBJAction([card('6'), card('5')], card('6'), true, false)).toBe('double');
  });

  it('hits hard 11 when doubling is unavailable', () => {
    expect(computeBJAction([card('6'), card('5')], card('6'), false, false)).toBe('hit');
  });

  it('stands on hard 17+', () => {
    expect(computeBJAction([card('10'), card('7')], card('6'), false, false)).toBe('stand');
  });

  it('stands on hard 12-16 vs dealer 2-6', () => {
    expect(computeBJAction([card('10'), card('4')], card('5'), false, false)).toBe('stand');
  });

  it('hits hard 12-16 vs dealer 7+', () => {
    expect(computeBJAction([card('10'), card('4')], card('9'), false, false)).toBe('hit');
  });

  it('hits low hard totals', () => {
    expect(computeBJAction([card('2'), card('3')], card('9'), false, false)).toBe('hit');
  });

  it('stands on soft 19+', () => {
    expect(computeBJAction([card('A'), card('8')], card('6'), false, false)).toBe('stand');
  });
});

describe('computeAIBet', () => {
  it('returns 0 for an empty bankroll', () => {
    expect(computeAIBet(0)).toBe(0);
  });

  it('returns a valid chip denomination capped by bankroll', () => {
    const bet = computeAIBet(100);
    expect(BET_DENOMINATIONS).toContain(bet);
    expect(bet).toBeLessThanOrEqual(100);
    expect(bet).toBeGreaterThan(0);
  });

  it('never bets more than the bankroll for small bankrolls', () => {
    expect(computeAIBet(3)).toBeLessThanOrEqual(3);
  });
});

describe('createShoe', () => {
  it('builds a shoe with the right number of cards', () => {
    const shoe = createShoe(6);
    expect(shoe.length).toBe(6 * 52);
  });
});

describe('createInitialTable', () => {
  it('creates 6 AI seats in the betting phase', () => {
    const table = createInitialTable();
    expect(table.phase).toBe('betting');
    expect(table.seats).toHaveLength(NUM_SEATS);
    expect(table.seats.every(s => s.isAI && s.occupied)).toBe(true);
  });
});

describe('full round transition', () => {
  it('plays a full round: deal -> player turns -> dealer -> settle -> next betting phase', () => {
    let table = createInitialTable();
    table = { ...table, bettingEndsAt: 0 };

    // Deal — AI seats place bets automatically.
    table = dealRound(table);
    expect(table.seats.every(s => s.bet > 0)).toBe(true);
    expect(table.seats.every(s => s.hands.length >= 1)).toBe(true);
    // Phase is 'playerTurns' unless the dealer shows an Ace (insurance offered
    // first) or was dealt a natural blackjack (skips straight to 'dealerTurn').
    expect(['playerTurns', 'insurance', 'dealerTurn']).toContain(table.phase);

    // Resolve the insurance window, if offered.
    if (table.phase === 'insurance') {
      table = resolveInsurancePhase(table);
    }
    expect(['playerTurns', 'dealerTurn']).toContain(table.phase);

    // Drive AI turns to completion.
    let guard = 0;
    while (table.phase === 'playerTurns' && guard < 200) {
      table = playAITurn(table);
      table = advanceAfterAction(table);
      guard++;
    }
    expect(guard).toBeLessThan(200);
    expect(table.phase === 'dealerTurn' || table.phase === 'payout').toBe(true);

    // Drive the dealer to completion.
    guard = 0;
    while (table.phase === 'dealerTurn' && guard < 50) {
      table = runDealerTurn(table);
      guard++;
    }
    expect(table.phase).toBe('payout');

    // Every seat should have a settled result for each hand.
    for (const seat of table.seats) {
      for (const hand of seat.hands) {
        expect(['win', 'lose', 'push', 'blackjack']).toContain(hand.result);
        expect(typeof hand.payout).toBe('number');
      }
      expect(typeof seat.lastNetChange).toBe('number');
    }

    // Move to the next betting round.
    table = startBettingPhase(table);
    expect(table.phase).toBe('betting');
    expect(table.roundNumber).toBe(2);
    expect(table.seats.every(s => s.hands.length === 0)).toBe(true);
  });

  it('handles a dealer blackjack by skipping straight to settlement', () => {
    let table = createInitialTable();
    // Force a small shoe where the dealer's first two cards make a blackjack.
    table.shoe = [
      ...createShoe(6),
    ];
    // Put a dealer-blackjack-producing pair at the top of the shoe (drawn last-first).
    // Shoe is drawn via pop(), so push the dealer's hole card, then up card, etc.
    // We just deal normally and assert structure either way (statistically rare,
    // so instead directly test settleRound's blackjack-vs-blackjack push path).
    const t = {
      ...table,
      phase: 'dealerTurn',
      dealer: { cards: [card('A'), card('K')] },
      seats: table.seats.map((s, i) => i === 0
        ? { ...s, bet: 10, sideBets: { perfectPairs: 0, twentyOnePlusThree: 0, insurance: 0, insuranceOptIn: false }, hands: [{ cards: [card('A'), card('Q')], bet: 10, doubled: false, fromSplit: false, status: 'blackjack', result: null, payout: 0 }], sideBetResults: {} }
        : { ...s, bet: 0, hands: [], sideBetResults: {} }),
    };
    const settled = runDealerTurn(t);
    expect(settled.phase).toBe('payout');
    expect(settled.seats[0].hands[0].result).toBe('push');
    expect(settled.seats[0].hands[0].payout).toBe(0);
  });
});

describe('insurance', () => {
  function tableShowingAce() {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = placeBet(table, 0, 10, {});
    table = { ...table, bettingEndsAt: 0 };
    table = dealRound(table);
    // Force the dealer's up-card to an Ace so the insurance window opens,
    // regardless of what was actually dealt.
    table.dealer.cards[0] = card('A');
    table.dealer.cards[1] = { ...card('9'), faceUp: false };
    table.phase = 'insurance';
    table.insuranceEndsAt = Date.now() + 8000;
    return table;
  }

  it('records a side bet of half the main bet when insurance is taken', () => {
    let table = tableShowingAce();
    table = placeInsurance(table, 0, true);
    expect(table.seats[0].sideBets.insurance).toBe(5);
    expect(table.seats[0].sideBets.insuranceOptIn).toBe(true);
    expect(table.seats[0].sideBets.insuranceDecided).toBe(true);
  });

  it('records a decision of zero when insurance is declined', () => {
    let table = tableShowingAce();
    table = placeInsurance(table, 0, false);
    expect(table.seats[0].sideBets.insurance).toBe(0);
    expect(table.seats[0].sideBets.insuranceOptIn).toBe(false);
    expect(table.seats[0].sideBets.insuranceDecided).toBe(true);
  });

  it('moves to playerTurns once the insurance window resolves (no dealer blackjack)', () => {
    let table = tableShowingAce();
    table.dealer.cards[1] = { ...card('9'), faceUp: false };
    table = resolveInsurancePhase(table);
    expect(table.phase).toBe('playerTurns');
    expect(table.insuranceEndsAt).toBeNull();
  });

  it('reveals and settles immediately on a dealer blackjack', () => {
    let table = tableShowingAce();
    table.dealer.cards[1] = { ...card('K'), faceUp: false };
    table = resolveInsurancePhase(table);
    expect(table.phase).toBe('dealerTurn');
    expect(table.dealer.cards.every(c => c.faceUp)).toBe(true);
  });
});

describe('sit / stand', () => {
  it('lets a human take over an AI seat during betting', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    expect(table.seats[0].isAI).toBe(false);
    expect(table.seats[0].uid).toBe('uid1');
  });

  it('reverts to AI immediately when standing during betting with no bet placed', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = standUp(table, 0);
    expect(table.seats[0].isAI).toBe(true);
    expect(table.seats[0].uid).toBeNull();
  });
});

describe('placeBet', () => {
  it('sets the seat bet and side bets during betting', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = placeBet(table, 0, 25, { perfectPairs: 5, twentyOnePlusThree: 0, insuranceOptIn: true });
    expect(table.seats[0].bet).toBe(25);
    expect(table.seats[0].sideBets.perfectPairs).toBe(5);
    expect(table.seats[0].sideBets.insuranceOptIn).toBe(true);
  });

  it('is a no-op outside the betting phase', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = { ...table, phase: 'playerTurns' };
    const before = table.seats[0].bet;
    table = placeBet(table, 0, 25, {});
    expect(table.seats[0].bet).toBe(before);
  });
});

describe('applyPlayerAction', () => {
  function dealtTable() {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = placeBet(table, 0, 10, {});
    table = { ...table, bettingEndsAt: 0 };
    return dealRound(table);
  }

  it('busts on hit when value exceeds 21', () => {
    let table = dealtTable();
    // Force a hand that will bust on the next card (overriding any natural
    // dealer blackjack that would have skipped straight to dealerTurn).
    table.phase = 'playerTurns';
    table.seats[0].hands[0].cards = [card('K'), card('9')];
    table.seats[0].hands[0].status = 'playing';
    table.activeSeat = 0;
    table.activeHand = 0;
    table.shoe.push(card('5')); // drawn via pop()
    const result = applyPlayerAction(table, 0, 'hit');
    expect(result.seats[0].hands[0].status).toBe('bust');
  });

  it('rejects actions when it is not that seat\'s turn', () => {
    let table = dealtTable();
    table.activeSeat = 1;
    const before = JSON.stringify(table.seats[0]);
    const result = applyPlayerAction(table, 0, 'hit');
    expect(JSON.stringify(result.seats[0])).toBe(before);
  });
});


describe('idle seats', () => {
  it('hands a no-bet human seat back to a bot after 3 idle rounds', () => {
    let t = createInitialTable();
    t = sitDown(t, 0, 'u1', 'Idle Human');
    for (let i = 0; i < 3; i++) {
      t = dealRound(t);          // human never bets
      t = startBettingPhase(t);  // next round begins
    }
    expect(t.seats[0].isAI).toBe(true);
    expect(t.seats[0].uid).toBeFalsy();
  });

  it('keeps a betting human seated indefinitely', () => {
    let t = createInitialTable();
    t = sitDown(t, 0, 'u1', 'Regular');
    for (let i = 0; i < 5; i++) {
      t = placeBet(t, 0, 10);
      t = dealRound(t);
      t = startBettingPhase(t);
    }
    expect(t.seats[0].uid).toBe('u1');
    expect(t.seats[0].isAI).toBe(false);
  });
});
