/**
 * gameLogic.js — Blackjack pure-function state machine.
 *
 * The whole table lives in one Firestore doc (`blackjackTables/main`).
 * All transitions below are pure: given a table state, return the next
 * table state. The caller (BlackjackTable.jsx) wraps these in
 * `runTransaction`, re-validating phase/seat/turn before applying.
 */

export const BJ_SUITS = ['♠', '♥', '♦', '♣'];
export const BJ_VALUES = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export const NUM_DECKS = 6;
export const NUM_SEATS = 6;
export const RESHUFFLE_THRESHOLD = 52; // reshuffle when shoe drops below one deck

export const BET_DENOMINATIONS = [1, 5, 10, 25, 50, 100, 500, 1000];

export const BETTING_DURATION_MS = 25000;
export const INSURANCE_DURATION_MS = 8000;
export const TURN_DURATION_MS = 20000;
export const PAYOUT_DURATION_MS = 8000;
export const DEALER_STEP_DELAY_MS = 900;
export const AI_ACTION_DELAY_MS = 1100;

export const STARTING_AI_BANKROLL = 100;
export const AI_NAMES = ['Ace Bot', 'Bella Bot', 'Carlos Bot', 'Dana Bot', 'Eli Bot', 'Fiona Bot'];

// ── DECK / SHOE ─────────────────────────────────────────────────────────────

export function createShoe(numDecks = NUM_DECKS) {
  const cards = [];
  for (let d = 0; d < numDecks; d++) {
    for (const suit of BJ_SUITS) {
      for (const value of BJ_VALUES) {
        cards.push({ value, suit, faceUp: true });
      }
    }
  }
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

// ── HAND VALUES ─────────────────────────────────────────────────────────────

export function handValue(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.value === 'A') {
      aces++;
      total += 11;
    } else if (c.value === 'J' || c.value === 'Q' || c.value === 'K' || c.value === '10') {
      total += 10;
    } else {
      total += Number(c.value);
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { value: total, soft: aces > 0 };
}

export function isBlackjack(cards) {
  return cards.length === 2 && handValue(cards).value === 21;
}

export function dealerShouldHit(cards) {
  return handValue(cards).value < 17;
}

// ── SIDE BETS ────────────────────────────────────────────────────────────────

const RED_SUITS = new Set(['♥', '♦']);

/** Perfect Pairs — payout multipliers against the original bet. */
export function evaluatePerfectPairs(cards) {
  const [a, b] = cards;
  if (a.value !== b.value) return null;
  if (a.suit === b.suit) return { result: 'Perfect Pair', payout: 30 };
  const sameColor = RED_SUITS.has(a.suit) === RED_SUITS.has(b.suit);
  if (sameColor) return { result: 'Colored Pair', payout: 10 };
  return { result: 'Mixed Pair', payout: 5 };
}

function bjRankValue(value) {
  if (value === 'A') return 14;
  if (value === 'K') return 13;
  if (value === 'Q') return 12;
  if (value === 'J') return 11;
  return Number(value);
}

function isStraight3(ranks) {
  const sorted = [...ranks].sort((x, y) => x - y);
  if (sorted[0] + 1 === sorted[1] && sorted[1] + 1 === sorted[2]) return true;
  // Ace-low straight (A-2-3)
  const lowAce = ranks.map(r => (r === 14 ? 1 : r)).sort((x, y) => x - y);
  return lowAce[0] + 1 === lowAce[1] && lowAce[1] + 1 === lowAce[2];
}

/** 21+3 — player's two cards plus the dealer's up-card form a 3-card poker hand. */
export function evaluate21Plus3(playerCards, dealerUpcard) {
  const cards = [...playerCards, dealerUpcard];
  const ranks = cards.map(c => bjRankValue(c.value));
  const suits = cards.map(c => c.suit);
  const isFlush = suits[0] === suits[1] && suits[1] === suits[2];
  const isTrips = ranks[0] === ranks[1] && ranks[1] === ranks[2];
  const isStraight = isStraight3(ranks);

  if (isTrips && isFlush) return { result: 'Suited Trips', payout: 100 };
  if (isStraight && isFlush) return { result: 'Straight Flush', payout: 40 };
  if (isTrips) return { result: 'Three of a Kind', payout: 30 };
  if (isStraight) return { result: 'Straight', payout: 10 };
  if (isFlush) return { result: 'Flush', payout: 5 };
  return null;
}

// ── BASIC STRATEGY (AI) ──────────────────────────────────────────────────────

/** Returns 'hit' | 'stand' | 'double' | 'split'. */
export function computeBJAction(cards, dealerUpcard, canDouble, canSplit) {
  const upRank = bjRankValue(dealerUpcard.value); // 2-11 (A=14 -> treat as 11 below)
  const up = upRank === 14 ? 11 : upRank;

  if (canSplit && cards.length === 2 && cards[0].value === cards[1].value) {
    const v = cards[0].value;
    if (v === 'A' || v === '8') return 'split';
    if (v === '9') {
      if (up === 7 || up === 10 || up === 11) return 'stand';
      return 'split';
    }
    if (v === '7') return up <= 7 ? 'split' : 'hit';
    if (v === '6') return up <= 6 ? 'split' : 'hit';
    if (v === '4') return up === 5 || up === 6 ? 'split' : 'hit';
    if (v === '2' || v === '3') return up <= 7 ? 'split' : 'hit';
    // 5s and 10-value pairs fall through to hard-total logic
  }

  const { value, soft } = handValue(cards);

  if (soft) {
    if (value >= 19) return 'stand';
    if (value === 18) {
      if (up >= 9) return 'hit';
      if (up >= 3 && up <= 6 && canDouble) return 'double';
      return 'stand';
    }
    if (value === 17) return canDouble && up >= 3 && up <= 6 ? 'double' : 'hit';
    if (value === 15 || value === 16) return canDouble && up >= 4 && up <= 6 ? 'double' : 'hit';
    return canDouble && up >= 5 && up <= 6 ? 'double' : 'hit'; // soft 13/14
  }

  if (value >= 17) return 'stand';
  if (value >= 13) return up <= 6 ? 'stand' : 'hit';
  if (value === 12) return up >= 4 && up <= 6 ? 'stand' : 'hit';
  if (value === 11) return canDouble ? 'double' : 'hit';
  if (value === 10) return canDouble && up <= 9 ? 'double' : 'hit';
  if (value === 9) return canDouble && up >= 3 && up <= 6 ? 'double' : 'hit';
  return 'hit';
}

/** AI bet sizing — roughly 5% of bankroll, rounded down to a chip denomination. */
export function computeAIBet(bankroll) {
  if (bankroll <= 0) return 0;
  const target = Math.max(1, Math.floor(bankroll * 0.05));
  let bet = 0;
  for (const d of BET_DENOMINATIONS) {
    if (d <= bankroll && d <= target) bet = d;
  }
  if (bet === 0 && bankroll >= BET_DENOMINATIONS[0]) bet = BET_DENOMINATIONS[0];
  return Math.min(bet, bankroll);
}

// ── SEAT / TABLE FACTORIES ───────────────────────────────────────────────────

function emptySideBets() {
  return { perfectPairs: 0, twentyOnePlusThree: 0, insurance: 0, insuranceOptIn: false, insuranceDecided: false };
}

function createAISeat(name) {
  return {
    occupied: true,
    uid: null,
    name,
    isAI: true,
    bankroll: STARTING_AI_BANKROLL,
    bet: 0,
    sideBets: emptySideBets(),
    hands: [],
    activeHandIndex: 0,
    sideBetResults: {},
    leavingAfterRound: false,
  };
}

function createHumanSeat(uid, name) {
  return {
    occupied: true,
    uid,
    name,
    isAI: false,
    bankroll: 0,
    bet: 0,
    sideBets: emptySideBets(),
    hands: [],
    activeHandIndex: 0,
    sideBetResults: {},
    leavingAfterRound: false,
  };
}

// Fills a seat that's about to become vacant: the next person waiting in the
// queue takes it, otherwise it reverts to an AI bot.
function fillVacantSeat(queue, seatIndex) {
  if (queue.length > 0) {
    const [next, ...rest] = queue;
    return { seat: createHumanSeat(next.uid, next.name), queue: rest };
  }
  // Vacant with nobody waiting — a fresh named bot takes the chair
  return { seat: createAISeat(AI_NAMES[seatIndex % AI_NAMES.length]), queue };
}

export function createInitialTable() {
  return {
    phase: 'betting',
    shoe: createShoe(),
    dealer: { cards: [] },
    seats: AI_NAMES.slice(0, NUM_SEATS).map(createAISeat),
    activeSeat: null,
    activeHand: 0,
    bettingEndsAt: Date.now() + BETTING_DURATION_MS,
    turnDeadline: null,
    insuranceEndsAt: null,
    payoutEndsAt: null,
    roundNumber: 1,
    queue: [],
  };
}

// ── SIT / STAND ──────────────────────────────────────────────────────────────

export function sitDown(table, seatIndex, uid, name) {
  const seat = table.seats[seatIndex];
  if (table.phase !== 'betting' || !seat.isAI) return table;
  if (table.seats.some(s => s.uid === uid)) return table;
  const seats = table.seats.map((s, i) => (i === seatIndex ? createHumanSeat(uid, name) : s));
  const queue = (table.queue || []).filter(q => q.uid !== uid);
  return { ...table, seats, queue };
}

export function standUp(table, seatIndex, callerUid = null) {
  const seat = table.seats[seatIndex];
  if (seat.isAI) return table;
  // callerUid is null only for system-driven stand-ups (e.g. leaving the whole
  // page); every human-initiated call must own the seat it's trying to vacate.
  if (callerUid != null && seat.uid !== callerUid) return table;
  if (table.phase === 'betting' && seat.hands.length === 0) {
    const { seat: replacement, queue } = fillVacantSeat(table.queue || [], seatIndex);
    const seats = table.seats.map((s, i) => (i === seatIndex ? replacement : s));
    return { ...table, seats, queue };
  }
  // Mid-round: revert to AI (or seat the next queued player) once the round finishes
  const seats = table.seats.map((s, i) => (i === seatIndex ? { ...s, leavingAfterRound: true } : s));
  return { ...table, seats };
}

// Lets a spectator wait for a seat: if an AI seat is currently open during
// betting, they take it immediately; otherwise they're added to the queue
// and will be seated automatically as soon as a spot frees up.
export function joinQueue(table, uid, name) {
  if (table.seats.some(s => s.uid === uid)) return table;
  const queue = table.queue || [];
  if (queue.some(q => q.uid === uid)) return table;

  if (table.phase === 'betting') {
    const aiSeatIndex = table.seats.findIndex(s => s.isAI);
    if (aiSeatIndex !== -1) {
      return sitDown(table, aiSeatIndex, uid, name);
    }
  }
  return { ...table, queue: [...queue, { uid, name }] };
}

export function leaveQueue(table, uid) {
  return { ...table, queue: (table.queue || []).filter(q => q.uid !== uid) };
}

// ── BETTING ──────────────────────────────────────────────────────────────────

export function placeBet(table, seatIndex, betAmount, sideBets = {}) {
  if (table.phase !== 'betting') return table;
  const seats = table.seats.map((s, i) => {
    if (i !== seatIndex || !s.occupied) return s;
    return {
      ...s,
      idleRounds: 0,
      // Remembered for the "Rebet" button next round
      lastBet: {
        main: betAmount,
        pp: sideBets.perfectPairs || 0,
        tp: sideBets.twentyOnePlusThree || 0,
      },
      bet: betAmount,
      sideBets: {
        perfectPairs: sideBets.perfectPairs || 0,
        twentyOnePlusThree: sideBets.twentyOnePlusThree || 0,
        insurance: 0,
        insuranceOptIn: !!sideBets.insuranceOptIn,
      },
    };
  });
  return { ...table, seats };
}

// ── DEALING ──────────────────────────────────────────────────────────────────

function findNextActiveHand(seats, afterSeat, afterHand) {
  for (let i = afterSeat; i < seats.length; i++) {
    const seat = seats[i];
    if (!seat.hands.length) continue;
    const startHand = i === afterSeat ? afterHand + 1 : 0;
    for (let h = startHand; h < seat.hands.length; h++) {
      if (seat.hands[h].status === 'playing') return { seatIndex: i, handIndex: h };
    }
  }
  return null;
}

function placeActiveSeat(table, next) {
  if (!next) return revealDealerHole(table);
  const seat = table.seats[next.seatIndex];
  const delay = seat.isAI ? AI_ACTION_DELAY_MS : TURN_DURATION_MS;
  return {
    ...table,
    activeSeat: next.seatIndex,
    activeHand: next.handIndex,
    turnDeadline: Date.now() + delay,
  };
}

export function dealRound(table) {
  if (table.phase !== 'betting') return table;

  let shoe = table.shoe.length < RESHUFFLE_THRESHOLD ? createShoe() : [...table.shoe];
  const draw = () => ({ ...shoe.pop(), faceUp: true });

  // Humans who didn't bet simply sit the round out — like at a real table.
  // Only after 3 consecutive idle rounds is the seat handed to the queue
  // (or back to a bot), so slow bettors aren't punished.
  let queue = table.queue || [];
  let seats = table.seats.map((s, i) => {
    if (!s.isAI && s.occupied && s.bet <= 0) {
      const idleRounds = (s.idleRounds || 0) + 1;
      if (idleRounds >= 3) {
        const filled = fillVacantSeat(queue, i);
        queue = filled.queue;
        return filled.seat;
      }
      return { ...s, idleRounds, hands: [], sideBets: emptySideBets(), sideBetResults: {}, lastNetChange: null };
    }
    return s;
  });

  // AI seats with no bet yet place one now.
  seats = seats.map(s => {
    if (s.isAI && s.bet <= 0) {
      return { ...s, bet: computeAIBet(s.bankroll) };
    }
    return s;
  });

  seats = seats.map(s => {
    if (!s.occupied || s.bet <= 0) {
      return { ...s, hands: [], activeHandIndex: 0, sideBetResults: {} };
    }
    return {
      ...s,
      hands: [{ cards: [], bet: s.bet, doubled: false, fromSplit: false, status: 'playing', result: null, payout: 0 }],
      activeHandIndex: 0,
      sideBetResults: {},
    };
  });

  const dealerCards = [];
  for (const seat of seats) {
    if (seat.hands.length) seat.hands[0].cards.push(draw());
  }
  dealerCards.push(draw());
  for (const seat of seats) {
    if (seat.hands.length) seat.hands[0].cards.push(draw());
  }
  dealerCards.push({ ...shoe.pop(), faceUp: false });

  const dealerUpcard = dealerCards[0];
  const dealerHasAce = dealerUpcard.value === 'A';

  seats = seats.map(seat => {
    if (!seat.hands.length) return seat;
    const cards = seat.hands[0].cards;
    const sideBetResults = {};
    if (seat.sideBets.perfectPairs > 0) {
      const pp = evaluatePerfectPairs(cards);
      sideBetResults.perfectPairs = { result: pp?.result || null, payout: pp?.payout || 0, bet: seat.sideBets.perfectPairs };
    }
    if (seat.sideBets.twentyOnePlusThree > 0) {
      const tp = evaluate21Plus3(cards, dealerUpcard);
      sideBetResults.twentyOnePlusThree = { result: tp?.result || null, payout: tp?.payout || 0, bet: seat.sideBets.twentyOnePlusThree };
    }
    const insurance = dealerHasAce && seat.sideBets.insuranceOptIn ? Math.floor(seat.bet / 2) : 0;
    const hands = isBlackjack(cards) ? [{ ...seat.hands[0], status: 'blackjack' }] : seat.hands;
    return { ...seat, hands, sideBetResults, sideBets: { ...seat.sideBets, insurance } };
  });

  let table2 = {
    ...table,
    shoe,
    queue,
    dealer: { cards: dealerCards },
    seats,
    phase: 'playerTurns',
    activeSeat: null,
    activeHand: 0,
    turnDeadline: null,
    insuranceEndsAt: null,
  };

  if (dealerHasAce) {
    return { ...table2, phase: 'insurance', insuranceEndsAt: Date.now() + INSURANCE_DURATION_MS };
  }

  if (isBlackjack(dealerCards)) {
    return revealDealerHole(table2);
  }

  return placeActiveSeat(table2, findNextActiveHand(seats, 0, -1));
}

/** Records a human seat's insurance decision while the dealer shows an Ace. */
export function placeInsurance(table, seatIndex, takeInsurance) {
  if (table.phase !== 'insurance') return table;
  const seats = table.seats.map((s, i) => {
    if (i !== seatIndex || !s.hands.length) return s;
    const insurance = takeInsurance ? Math.floor(s.bet / 2) : 0;
    return { ...s, sideBets: { ...s.sideBets, insurance, insuranceOptIn: takeInsurance, insuranceDecided: true } };
  });
  return { ...table, seats };
}

/** Ends the insurance window: settle immediately on a dealer blackjack, else begin player turns. */
export function resolveInsurancePhase(table) {
  if (table.phase !== 'insurance') return table;
  const table2 = { ...table, insuranceEndsAt: null };
  if (isBlackjack(table.dealer.cards)) {
    return revealDealerHole(table2);
  }
  return placeActiveSeat({ ...table2, phase: 'playerTurns' }, findNextActiveHand(table2.seats, 0, -1));
}

// ── PLAYER ACTIONS ───────────────────────────────────────────────────────────

export function applyPlayerAction(table, seatIndex, action, callerUid = null) {
  if (table.phase !== 'playerTurns' || table.activeSeat !== seatIndex) return table;
  const seat = table.seats[seatIndex];
  // callerUid is null only for the system's own auto-stand-on-timeout/AI turns;
  // a human-initiated action must own the seat it's acting for.
  if (callerUid != null && seat.uid !== callerUid) return table;
  const handIndex = table.activeHand;
  const hand = seat.hands[handIndex];
  if (!hand || hand.status !== 'playing') return table;

  let shoe = [...table.shoe];
  const draw = () => ({ ...shoe.pop(), faceUp: true });
  let newHand = { ...hand, cards: [...hand.cards] };
  let newHands = [...seat.hands];

  if (action === 'hit') {
    newHand.cards.push(draw());
    const { value } = handValue(newHand.cards);
    if (value > 21) newHand.status = 'bust';
    else if (value === 21) newHand.status = 'stand';
    newHands[handIndex] = newHand;
  } else if (action === 'stand') {
    newHand.status = 'stand';
    newHands[handIndex] = newHand;
  } else if (action === 'double') {
    if (newHand.cards.length !== 2) return table;
    newHand.cards.push(draw());
    newHand.bet = newHand.bet * 2;
    newHand.doubled = true;
    const { value } = handValue(newHand.cards);
    newHand.status = value > 21 ? 'bust' : 'stand';
    newHands[handIndex] = newHand;
  } else if (action === 'split') {
    if (newHand.cards.length !== 2 || newHand.cards[0].value !== newHand.cards[1].value) return table;
    if (seat.hands.length > 1 || newHand.fromSplit) return table; // one split max
    const isAces = newHand.cards[0].value === 'A';
    const card1 = newHand.cards[0];
    const card2 = newHand.cards[1];
    const handA = { cards: [card1, draw()], bet: newHand.bet, doubled: false, fromSplit: true, status: 'playing', result: null, payout: 0 };
    const handB = { cards: [card2, draw()], bet: newHand.bet, doubled: false, fromSplit: true, status: 'playing', result: null, payout: 0 };
    if (isAces) {
      handA.status = 'stand';
      handB.status = 'stand';
    }
    newHands = [handA, handB];
  } else {
    return table;
  }

  let newTable = {
    ...table,
    shoe,
    seats: table.seats.map((s, i) => (i === seatIndex ? { ...s, hands: newHands } : s)),
  };

  return advanceAfterAction(newTable);
}

export function advanceAfterAction(table) {
  if (table.phase !== 'playerTurns') return table;
  const seat = table.seats[table.activeSeat];
  const hand = seat.hands[table.activeHand];
  if (hand && hand.status === 'playing') return table; // still this player's turn

  const next = findNextActiveHand(table.seats, table.activeSeat, table.activeHand);
  return placeActiveSeat(table, next);
}

/** Plays one AI action for the currently active seat, if it's an AI's turn. */
export function playAITurn(table) {
  if (table.phase !== 'playerTurns' || table.activeSeat === null) return table;
  const seat = table.seats[table.activeSeat];
  if (!seat.isAI) return table;
  const hand = seat.hands[table.activeHand];
  const dealerUpcard = table.dealer.cards[0];
  const canDouble = hand.cards.length === 2 && !hand.fromSplit;
  const canSplit = hand.cards.length === 2 && !hand.fromSplit && hand.cards[0].value === hand.cards[1].value;
  const action = computeBJAction(hand.cards, dealerUpcard, canDouble, canSplit);
  return applyPlayerAction(table, table.activeSeat, action);
}

// ── DEALER TURN ──────────────────────────────────────────────────────────────

export function revealDealerHole(table) {
  const dealerCards = table.dealer.cards.map(c => ({ ...c, faceUp: true }));
  return {
    ...table,
    dealer: { cards: dealerCards },
    phase: 'dealerTurn',
    activeSeat: null,
    turnDeadline: Date.now() + DEALER_STEP_DELAY_MS,
  };
}

/** Draws one dealer card if still under 17; otherwise settles the round. */
export function runDealerTurn(table) {
  if (table.phase !== 'dealerTurn') return table;

  const anyoneStillIn = table.seats.some(s => s.hands.some(h => h.status === 'stand' || h.status === 'blackjack'));
  if (anyoneStillIn && dealerShouldHit(table.dealer.cards)) {
    let shoe = [...table.shoe];
    const card = { ...shoe.pop(), faceUp: true };
    return {
      ...table,
      shoe,
      dealer: { cards: [...table.dealer.cards, card] },
      turnDeadline: Date.now() + DEALER_STEP_DELAY_MS,
    };
  }

  return settleRound(table);
}

// ── SETTLEMENT ───────────────────────────────────────────────────────────────

export function settleRound(table) {
  const dealerCards = table.dealer.cards;
  const dealerBJ = isBlackjack(dealerCards);
  const dealerValue = handValue(dealerCards).value;
  const dealerBust = dealerValue > 21;

  const seats = table.seats.map(seat => {
    if (!seat.hands.length) return seat;

    let net = 0;

    const hands = seat.hands.map(hand => {
      let result;
      let payout = 0;
      if (hand.status === 'bust') {
        result = 'lose';
        payout = -hand.bet;
      } else if (hand.status === 'blackjack') {
        if (dealerBJ) {
          result = 'push';
          payout = 0;
        } else {
          result = 'blackjack';
          payout = hand.bet * 1.5;
        }
      } else if (dealerBJ) {
        result = 'lose';
        payout = -hand.bet;
      } else if (dealerBust) {
        result = 'win';
        payout = hand.bet;
      } else {
        const playerValue = handValue(hand.cards).value;
        if (playerValue > dealerValue) {
          result = 'win';
          payout = hand.bet;
        } else if (playerValue < dealerValue) {
          result = 'lose';
          payout = -hand.bet;
        } else {
          result = 'push';
          payout = 0;
        }
      }
      net += payout;
      return { ...hand, result, payout };
    });

    const sideBetResults = { ...seat.sideBetResults };
    if (sideBetResults.perfectPairs) {
      const { bet, payout } = sideBetResults.perfectPairs;
      const win = payout > 0 ? bet * payout : -bet;
      net += win;
      sideBetResults.perfectPairs = { ...sideBetResults.perfectPairs, win };
    }
    if (sideBetResults.twentyOnePlusThree) {
      const { bet, payout } = sideBetResults.twentyOnePlusThree;
      const win = payout > 0 ? bet * payout : -bet;
      net += win;
      sideBetResults.twentyOnePlusThree = { ...sideBetResults.twentyOnePlusThree, win };
    }
    if (seat.sideBets.insurance > 0) {
      const win = dealerBJ ? seat.sideBets.insurance * 2 : -seat.sideBets.insurance;
      net += win;
      sideBetResults.insurance = { bet: seat.sideBets.insurance, win };
    }

    const bankroll = seat.isAI ? Math.max(0, seat.bankroll + net) : seat.bankroll;

    return { ...seat, hands, sideBetResults, bankroll, lastNetChange: net };
  });

  return {
    ...table,
    seats,
    phase: 'payout',
    activeSeat: null,
    turnDeadline: null,
    payoutEndsAt: Date.now() + PAYOUT_DURATION_MS,
  };
}

// ── NEXT ROUND ───────────────────────────────────────────────────────────────

export function startBettingPhase(table) {
  let queue = table.queue || [];
  const seats = table.seats.map((seat, i) => {
    if (seat.leavingAfterRound || (!seat.isAI && (seat.idleRounds || 0) >= 3)) {
      const filled = fillVacantSeat(queue, i);
      queue = filled.queue;
      return filled.seat;
    }
    if (seat.isAI) {
      const bankroll = seat.bankroll <= 0 ? STARTING_AI_BANKROLL : seat.bankroll;
      return {
        ...seat,
        // Self-heal old data: any bot carrying a leftover player name gets a
        // proper bot identity.
        name: AI_NAMES.includes(seat.name) ? seat.name : AI_NAMES[i % AI_NAMES.length],
        bankroll,
        bet: 0,
        sideBets: emptySideBets(),
        hands: [],
        activeHandIndex: 0,
        sideBetResults: {},
        lastNetChange: null,
      };
    }
    return {
      ...seat,
      bet: 0,
      sideBets: emptySideBets(),
      hands: [],
      activeHandIndex: 0,
      sideBetResults: {},
      lastNetChange: null,
    };
  });

  // Anyone waiting in line automatically takes over a bot seat — no tapping
  // required. First in line, first seated.
  const seated = [...seats];
  while (queue.length > 0) {
    const idx = seated.findIndex(s => s.isAI);
    if (idx === -1) break;
    const [next, ...rest] = queue;
    seated[idx] = createHumanSeat(next.uid, next.name);
    queue = rest;
  }

  return {
    ...table,
    dealer: { cards: [] },   // old hand off the felt — fresh 'Place your bets' table
    seats: seated,
    queue,
    phase: 'betting',
    activeSeat: null,
    activeHand: 0,
    bettingEndsAt: Date.now() + BETTING_DURATION_MS,
    turnDeadline: null,
    insuranceEndsAt: null,
    payoutEndsAt: null,
    roundNumber: table.roundNumber + 1,
  };
}
