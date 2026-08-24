import { describe, it, expect } from 'vitest';
import {
  handValue, isBlackjack, dealerShouldHit,
  evaluatePerfectPairs, evaluate21Plus3, createShoe, createInitialTable,
  dealRound, applyPlayerAction, advanceAfterAction, runDealerTurn,
  startBettingPhase, sitDown, standUp, placeBet, joinQueue, leaveQueue,
  placeInsurance, insuranceStake, resolveInsurancePhase, sweepStaleSeats, SEAT_PRESENCE_STALE_MS,
  bustLossForSeat, NUM_SEATS, BET_DENOMINATIONS, seatsToSettle,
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

describe('createShoe', () => {
  it('builds a shoe with the right number of cards', () => {
    const shoe = createShoe(6);
    expect(shoe.length).toBe(6 * 52);
  });
});

describe('createInitialTable', () => {
  it('creates 6 empty seats in the betting phase — humans only, no bots', () => {
    const table = createInitialTable();
    expect(table.phase).toBe('betting');
    expect(table.seats).toHaveLength(NUM_SEATS);
    expect(table.seats.every(s => !s.occupied)).toBe(true);
  });
});

describe('dealRound with nobody seated/betting', () => {
  it('never deals — just keeps the betting window open', () => {
    let table = createInitialTable();
    table = { ...table, bettingEndsAt: 0 };
    const before = table.bettingEndsAt;
    table = dealRound(table);
    expect(table.phase).toBe('betting');
    expect(table.bettingEndsAt).toBeGreaterThan(before);
    expect(table.seats.every(s => s.hands.length === 0)).toBe(true);
  });

  it('still refuses to deal if seats are occupied but nobody bet', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'u1', 'Alice');
    table = sitDown(table, 1, 'u2', 'Bob');
    table = { ...table, bettingEndsAt: 0 };
    table = dealRound(table);
    expect(table.phase).toBe('betting');
    expect(table.seats.every(s => s.hands.length === 0)).toBe(true);
  });
});

// A table saved before bots were removed has seats tagged occupied:true with
// no uid (the old AI seats) — every code path that decides whether a seat is
// "free" must treat that as open, or a leftover bot table would never let a
// real human sit down anywhere.
describe('legacy bot-seat data self-heals', () => {
  function legacyBotTable() {
    const table = createInitialTable();
    return {
      ...table,
      seats: table.seats.map(s => ({ ...s, occupied: true, uid: null, name: 'Ace Bot' })),
    };
  }

  it('lets a human sit into a seat that looks occupied but has no uid', () => {
    let table = legacyBotTable();
    table = sitDown(table, 0, 'u1', 'Alice');
    expect(table.seats[0].uid).toBe('u1');
    expect(table.seats[0].name).toBe('Alice');
  });

  it('lets joinQueue seat someone immediately instead of queuing them', () => {
    let table = legacyBotTable();
    table = joinQueue(table, 'u1', 'Alice');
    expect(table.seats.some(s => s.uid === 'u1')).toBe(true);
    expect(table.queue).toHaveLength(0);
  });

  it('dealRound drains the queue into legacy seats instead of getting stuck forever', () => {
    let table = legacyBotTable();
    table = { ...table, bettingEndsAt: 0, queue: [{ uid: 'u1', name: 'Alice', photoURL: null }] };
    table = dealRound(table);
    expect(table.phase).toBe('betting');
    expect(table.seats.some(s => s.uid === 'u1')).toBe(true);
    expect(table.queue).toHaveLength(0);
  });

  it('startBettingPhase cleans up any remaining legacy seats', () => {
    let table = legacyBotTable();
    table = startBettingPhase(table);
    expect(table.seats.every(s => !s.occupied)).toBe(true);
  });
});

describe('full round transition', () => {
  it('plays a full round: deal -> player turns -> dealer -> settle -> next betting phase', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'u1', 'Alice');
    table = sitDown(table, 1, 'u2', 'Bob');
    table = placeBet(table, 0, 10, {});
    table = placeBet(table, 1, 25, {});
    table = { ...table, bettingEndsAt: 0 };

    table = dealRound(table);
    expect(table.seats[0].hands.length).toBeGreaterThanOrEqual(1);
    expect(table.seats[1].hands.length).toBeGreaterThanOrEqual(1);
    // Unseated/unbet seats never got a hand.
    expect(table.seats.slice(2).every(s => s.hands.length === 0)).toBe(true);
    // Phase is 'playerTurns' unless the dealer shows an Ace (insurance offered
    // first) or was dealt a natural blackjack (skips straight to 'dealerTurn').
    expect(['playerTurns', 'insurance', 'dealerTurn']).toContain(table.phase);

    // Resolve the insurance window, if offered.
    if (table.phase === 'insurance') {
      table = resolveInsurancePhase(table);
    }
    expect(['playerTurns', 'dealerTurn']).toContain(table.phase);

    // Drive every human turn to completion by standing.
    let guard = 0;
    while (table.phase === 'playerTurns' && guard < 200) {
      table = advanceAfterAction(applyPlayerAction(table, table.activeSeat, 'stand'));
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

    // Every seated hand should have a settled result.
    for (const seat of [table.seats[0], table.seats[1]]) {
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
    // Both players are still seated for the next round.
    expect(table.seats[0].uid).toBe('u1');
    expect(table.seats[1].uid).toBe('u2');
  });

  it('handles a dealer blackjack by skipping straight to settlement', () => {
    let table = createInitialTable();
    const t = {
      ...table,
      phase: 'dealerTurn',
      dealer: { cards: [card('A'), card('K')] },
      seats: table.seats.map((s, i) => i === 0
        ? { ...s, occupied: true, uid: 'u1', bet: 10, sideBets: { perfectPairs: 0, twentyOnePlusThree: 0, insurance: 0, insuranceOptIn: false }, hands: [{ cards: [card('A'), card('Q')], bet: 10, doubled: false, fromSplit: false, status: 'blackjack', result: null, payout: 0 }], sideBetResults: {} }
        : s),
    };
    const settled = runDealerTurn(t);
    expect(settled.phase).toBe('payout');
    expect(settled.seats[0].hands[0].result).toBe('push');
    expect(settled.seats[0].hands[0].payout).toBe(0);
  });
});

describe('bustLossForSeat', () => {
  const hand = (status, bet, extra = {}) => ({
    cards: [card('9'), card('8'), card('6')], bet, doubled: false, fromSplit: false,
    status, result: null, payout: 0, ...extra,
  });

  it('is 0 with no hands, or no busted hands', () => {
    expect(bustLossForSeat({ hands: [] })).toBe(0);
    expect(bustLossForSeat({ hands: [hand('stand', 10)] })).toBe(0);
    expect(bustLossForSeat(null)).toBe(0);
    expect(bustLossForSeat(undefined)).toBe(0);
  });

  it('sums the bet of a single busted hand', () => {
    expect(bustLossForSeat({ hands: [hand('bust', 25)] })).toBe(25);
  });

  it('only counts busted hands, ignoring standing/blackjack hands on the same seat', () => {
    const seat = { hands: [hand('bust', 20), hand('stand', 15)] };
    expect(bustLossForSeat(seat)).toBe(20);
  });

  it('sums both hands of a split when both bust', () => {
    const seat = { hands: [hand('bust', 20), hand('bust', 40)] };
    expect(bustLossForSeat(seat)).toBe(60);
  });

  it('reflects a doubled bet (bet is already doubled by the time status is bust)', () => {
    expect(bustLossForSeat({ hands: [hand('bust', 40, { doubled: true })] })).toBe(40);
  });
});

describe('insurance', () => {
  function tableShowingAce(bet = 10, sideBets = {}) {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = placeBet(table, 0, bet, sideBets);
    table = { ...table, bettingEndsAt: 0 };
    table = dealRound(table);
    // Force the dealer's up-card to an Ace so the insurance window opens,
    // regardless of what was actually dealt — and force the player a plain
    // 16 so a randomly dealt natural blackjack can't skip their turn (that
    // randomness made the "moves to playerTurns" test flaky).
    table.dealer.cards[0] = card('A');
    table.dealer.cards[1] = { ...card('9'), faceUp: false };
    table.seats[0].hands[0].cards = [card('9'), card('7')];
    table.seats[0].hands[0].status = 'playing';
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

  /**
   * ── THE FOUR PLACES THAT HAVE TO AGREE ────────────────────────────────────
   *
   * What insurance costs was written out as `Math.floor(bet / 2)` in four
   * places doing four different jobs: the affordability check inside
   * BlackjackTable's transaction, the number printed on the Insurance button,
   * the stake dealRound records for a seat that opted in early, and the stake
   * placeInsurance records at the prompt. Only the last two are what the player
   * is actually charged — settleRound reads `sideBets.insurance` — so drift
   * between them is not a crash and not a red test. It is a button quoting one
   * number, a gate admitting another, and a seat staking a third.
   *
   * They now all call insuranceStake. These tests use an ODD bet, because that
   * is the only input that can tell the four apart: `bet / 2` and `Math.round`
   * both look identical on every even bet the chip denominations make easy to
   * reach, and 25 is one tap.
   */
  /**
   * A REAL deal with an Ace showing, stacked rather than forced.
   *
   * tableShowingAce above overwrites `dealer.cards[0]` AFTER dealRound has
   * finished, which is fine for the tests that only need the insurance phase to
   * be open — but it means dealRound itself computed `dealerHasAce` from
   * whatever was actually dealt, and so the early-opt-in line inside it never
   * runs. The first version of the test below used that helper and read a stake
   * of 0 while asserting 12: the line it was aimed at had not executed.
   *
   * `draw()` pops from the END of the shoe, and with one seated player the
   * order is seat's first card, dealer's up-card, seat's second, dealer's hole.
   * So the last four entries are laid out in reverse of that. The rest of the
   * shoe stays full-size, because a shoe under RESHUFFLE_THRESHOLD is replaced
   * wholesale and the stacking would be thrown away.
   */
  function dealtWithAceUp(bet, sideBets) {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = placeBet(table, 0, bet, sideBets);
    const shoe = createShoe();
    // Popped last → first: player 9, dealer A, player 7, dealer hole 9.
    shoe.splice(-4, 4, card('9'), card('7'), card('A'), card('9'));
    table = { ...table, shoe, bettingEndsAt: 0 };
    return dealRound(table);
  }

  it('CHARGES THE SAME HALF-BET WHETHER TAKEN EARLY OR AT THE PROMPT', () => {
    // 25 insures for 12, not 12.5 and not 13.
    const optedIn = dealtWithAceUp(25, { insuranceOptIn: true });
    const atPrompt = placeInsurance(tableShowingAce(25), 0, true);

    // Guard first: if the deal did not put an Ace up, dealRound's insurance
    // line never ran and everything below is vacuous.
    expect(optedIn.dealer.cards[0].value, 'the stacked shoe did not deal an Ace up')
      .toBe('A');
    expect(optedIn.phase, 'no Ace showing means no insurance window').toBe('insurance');

    expect(atPrompt.seats[0].sideBets.insurance).toBe(12);
    expect(optedIn.seats[0].sideBets.insurance,
      'the early opt-in staked a different amount than the prompt does')
      .toBe(atPrompt.seats[0].sideBets.insurance);
  });

  it('quotes the button and gates the check on that same number', () => {
    // BlackjackTable computes both of these with insuranceStake and nothing
    // else, so this is the contract those two lines depend on. A whole-coin
    // stake also matters on its own: a fractional side bet would reach
    // Firestore and settle into a fractional balance.
    expect(insuranceStake(25)).toBe(12);
    expect(Number.isInteger(insuranceStake(25))).toBe(true);
    expect(insuranceStake(1)).toBe(0);
    expect(insuranceStake(0)).toBe(0);
    expect(insuranceStake(undefined), 'a seat with no bet must not stake NaN').toBe(0);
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
  it('lets a human take an open seat during betting, carrying their photo', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice', 'https://example.com/alice.jpg');
    expect(table.seats[0].occupied).toBe(true);
    expect(table.seats[0].uid).toBe('uid1');
    expect(table.seats[0].photoURL).toBe('https://example.com/alice.jpg');
  });

  it('refuses to sit in an already-occupied seat', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = sitDown(table, 0, 'uid2', 'Bob');
    expect(table.seats[0].uid).toBe('uid1');
  });

  it('leaves the chair empty when standing during betting with no bet placed', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = standUp(table, 0);
    expect(table.seats[0].occupied).toBe(false);
    expect(table.seats[0].uid).toBeNull();
  });

  it('seats the next queued player into a vacated chair', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = { ...table, queue: [{ uid: 'uid2', name: 'Bob', photoURL: 'https://example.com/bob.jpg' }] };
    table = standUp(table, 0);
    expect(table.seats[0].occupied).toBe(true);
    expect(table.seats[0].uid).toBe('uid2');
    expect(table.seats[0].photoURL).toBe('https://example.com/bob.jpg');
    expect(table.queue).toHaveLength(0);
  });
});

describe('sweepStaleSeats', () => {
  const now = 1_000_000;

  it('leaves a seat alone whose presence heartbeat is recent', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = { ...table, presence: { uid1: now - 5000 } };
    const swept = sweepStaleSeats(table, now);
    expect(swept.seats[0].uid).toBe('uid1');
  });

  it('frees a betting-phase seat whose presence is older than the stale window', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    // Someone who went stale necessarily sat down before the window too
    table.seats[0] = { ...table.seats[0], seatedAt: now - SEAT_PRESENCE_STALE_MS - 1 };
    table = { ...table, presence: { uid1: now - SEAT_PRESENCE_STALE_MS - 1 } };
    const swept = sweepStaleSeats(table, now);
    expect(swept.seats[0].occupied).toBe(false);
  });

  it('gives a freshly seated player (no presence entry yet) the same grace window as everyone else', () => {
    // The presence heartbeat only writes lazily (up to 8s after sitting
    // down — see BlackjackTable.jsx's ping effect), while this sweep runs
    // every 1s. Falling back straight to epoch 0 for a missing presence
    // entry used to evict a player the instant the very next sweep ran,
    // right after they took a seat. Falling back to the seat's own
    // seatedAt timestamp instead gives them the same staleMs window.
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table.seats[0] = { ...table.seats[0], seatedAt: now - 5000 }; // sat down 5s ago
    expect(table.presence?.uid1).toBeUndefined();
    const swept = sweepStaleSeats(table, now);
    expect(swept.seats[0].occupied).toBe(true);
  });

  it('a stale presence entry left over from a PAST session does not evict a freshly re-seated player', () => {
    // Presence entries aren't scrubbed the instant someone stands up, so a
    // returning player can sit down carrying an ancient leftover entry.
    // The sweep must take the newest proof of life (heartbeat OR the seat's
    // own creation time), not blindly prefer the presence entry — that
    // preference caused the sit-down/instant-kick loop.
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table.seats[0] = { ...table.seats[0], seatedAt: now - 2000 };            // sat down 2s ago
    table = { ...table, presence: { uid1: now - SEAT_PRESENCE_STALE_MS * 5 } }; // leftover from yesterday
    const swept = sweepStaleSeats(table, now);
    expect(swept.seats[0].uid).toBe('uid1');
  });

  it('standing up during betting scrubs the presence entry along with the seat', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = { ...table, presence: { uid1: now } };
    table = standUp(table, 0, 'uid1');
    expect(table.seats[0].occupied).toBe(false);
    expect(table.presence.uid1).toBeUndefined();
  });

  it('treats a legacy seat with NO presence AND no seatedAt (pre-migration data) as maximally stale', () => {
    // Covers seats that went stale before either feature existed — must
    // still self-heal, not get a free pass just because both fields are
    // missing.
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table.seats[0] = { ...table.seats[0], seatedAt: undefined };
    expect(table.presence?.uid1).toBeUndefined();
    const swept = sweepStaleSeats(table, now);
    expect(swept.seats[0].occupied).toBe(false);
  });

  it('flags a stale mid-round seat leavingAfterRound instead of yanking it mid-hand', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = placeBet(table, 0, 10);
    table = dealRound(table);
    table.seats[0] = { ...table.seats[0], seatedAt: now - SEAT_PRESENCE_STALE_MS - 1 };
    table = { ...table, presence: { uid1: now - SEAT_PRESENCE_STALE_MS - 1 } };
    const swept = sweepStaleSeats(table, now);
    expect(swept.seats[0].occupied).toBe(true);
    expect(swept.seats[0].leavingAfterRound).toBe(true);
  });

  it('is a no-op (same object) when nothing is stale', () => {
    let table = createInitialTable();
    table = sitDown(table, 0, 'uid1', 'Alice');
    table = { ...table, presence: { uid1: now } };
    expect(sweepStaleSeats(table, now)).toBe(table);
  });

  it('ignores empty seats and legacy no-uid occupied seats', () => {
    const table = createInitialTable();
    table.seats[2] = { ...table.seats[2], occupied: true, uid: null, name: 'Ghost' };
    expect(sweepStaleSeats(table, now)).toBe(table);
  });
});

describe('joinQueue / leaveQueue', () => {
  it('seats a spectator immediately if a chair is open during betting', () => {
    let table = createInitialTable();
    table = joinQueue(table, 'uid1', 'Alice');
    expect(table.seats.some(s => s.uid === 'uid1')).toBe(true);
    expect(table.queue).toHaveLength(0);
  });

  it('queues a spectator when every chair is taken', () => {
    let table = createInitialTable();
    table = { ...table, seats: table.seats.map((s, i) => ({ ...s, occupied: true, uid: `u${i}` })) };
    table = joinQueue(table, 'uid-new', 'Newcomer');
    expect(table.queue).toEqual([{ uid: 'uid-new', name: 'Newcomer', photoURL: null }]);
  });

  it('removes a uid from the queue', () => {
    let table = createInitialTable();
    table = { ...table, queue: [{ uid: 'u1', name: 'A' }, { uid: 'u2', name: 'B' }] };
    table = leaveQueue(table, 'u1');
    expect(table.queue).toEqual([{ uid: 'u2', name: 'B' }]);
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
  it('opens up a no-bet human seat after 3 idle rounds (no bot takes over)', () => {
    let t = createInitialTable();
    t = sitDown(t, 0, 'u1', 'Idle Human');
    t = sitDown(t, 1, 'u2', 'Better'); // keeps the table dealing each round
    for (let i = 0; i < 3; i++) {
      t = placeBet(t, 1, 10);
      t = { ...t, bettingEndsAt: 0 };
      t = dealRound(t);          // seat 0 never bets
      t = startBettingPhase(t);  // next round begins
    }
    expect(t.seats[0].occupied).toBe(false);
    expect(t.seats[0].uid).toBeFalsy();
  });

  it('keeps a betting human seated indefinitely', () => {
    let t = createInitialTable();
    t = sitDown(t, 0, 'u1', 'Regular');
    for (let i = 0; i < 5; i++) {
      t = placeBet(t, 0, 10);
      t = { ...t, bettingEndsAt: 0 };
      t = dealRound(t);
      t = startBettingPhase(t);
    }
    expect(t.seats[0].uid).toBe('u1');
    expect(t.seats[0].occupied).toBe(true);
  });
});

/**
 * WHO GETS PAID AT THE END OF A ROUND.
 *
 * A busted hand is deducted the instant it busts, and the settlement at payout
 * is what credits it back — `lastNetChange` still carries that hand's full
 * -bet, so the two cancel. Which means being left out of the payout is not a
 * no-op for a player who busted: it is that bet, gone, with nothing on screen
 * to explain it.
 *
 * The filter used to be `s.uid && s.lastNetChange`, and zero is falsy.
 */
describe('seatsToSettle', () => {
  const seat = (over = {}) => ({ uid: 'p1', lastNetChange: -500, ...over });

  it('INCLUDES A SEAT THAT CAME OUT EXACTLY LEVEL', () => {
    // Split, busted one hand, won the other. The most ordinary way to land on
    // zero, and the case that silently cost a player their bet.
    expect(seatsToSettle([seat({ lastNetChange: 0 })])).toHaveLength(1);
  });

  it('includes winners and losers alike', () => {
    expect(seatsToSettle([
      seat({ lastNetChange: 750 }), seat({ lastNetChange: -500 }),
    ])).toHaveLength(2);
  });

  it('SKIPS A SEAT THAT DID NOT PLAY THIS ROUND', () => {
    // null is the "did not play" marker startBettingPhase writes — the one
    // thing that genuinely must not be paid.
    expect(seatsToSettle([seat({ lastNetChange: null })])).toHaveLength(0);
    expect(seatsToSettle([seat({ lastNetChange: undefined })])).toHaveLength(0);
  });

  it('skips empty chairs', () => {
    expect(seatsToSettle([seat({ uid: null })])).toHaveLength(0);
    expect(seatsToSettle([])).toHaveLength(0);
    expect(seatsToSettle(null)).toHaveLength(0);
  });
});
