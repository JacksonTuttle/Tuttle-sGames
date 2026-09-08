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

/**
 * Collapses a stack of clicked chips into one pile per denomination.
 *
 * The betting stack used to render one chip per click, so building 22,000 a
 * thousand at a time drew 22 chips in a row that ran off both sides of the
 * phone. A real table doesn't lay chips out in a line either — it stacks the
 * matching ones. There are only eight denominations, so the display is
 * bounded no matter how many times someone taps.
 */
export function chipPiles(stack) {
  const counts = new Map();
  for (const d of stack) counts.set(d, (counts.get(d) || 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([denomination, count]) => ({ denomination, count }));
}

export const BETTING_DURATION_MS = 10000;
export const INSURANCE_DURATION_MS = 8000;
export const TURN_DURATION_MS = 20000;
/**
 * How long the finished round stays on screen. 8000 -> 4000.
 *
 * Reported as "make the payout on blackjack faster", and it was slow twice
 * over. This hold used to be dead time in the literal sense: tick() returned
 * without doing anything until it expired and only THEN sent the settlements,
 * so a winner watched "Paying out" for eight seconds, and their balance moved
 * at the ninth — at the same moment the next round dealt and the result they
 * were waiting to see was cleared off the felt.
 *
 * The round is settled on the FIRST payout tick now (see BlackjackTable's
 * payout branch), which leaves this as what it always read as: time to look at
 * who won. Four seconds covers the 2,600ms result flash with room to spare, and
 * it is the gap between two hands rather than a wait for anything to happen.
 */
export const PAYOUT_DURATION_MS = 4000;
export const DEALER_STEP_DELAY_MS = 900;
export const SEAT_PRESENCE_STALE_MS = 2 * 60 * 1000; // 2 minutes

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

/**
 * What insurance costs: half the main bet, rounded DOWN.
 *
 * ── WHY THIS IS A FUNCTION AND NOT FOUR `Math.floor(bet / 2)`s ──────────────
 *
 * It was four, and they are four DIFFERENT JOBS that have to produce the same
 * number or the table lies to somebody:
 *
 *   BlackjackTable  — the affordability check inside the transaction: "do you
 *                     have this much?"
 *   BlackjackTable  — the number printed on the Insurance button.
 *   dealInitial     — the stake recorded when a seat opted in ahead of time.
 *   placeInsurance  — the stake recorded when they take it at the prompt.
 *
 * Only the last two are what the player is actually charged (settleRound reads
 * `sideBets.insurance`, so the payout follows whatever those wrote). The first
 * two are a gate and a label. Drift between them is not a crash and not a
 * failing test — it is a button that says 50, a check that lets 50 through, and
 * a seat that quietly staked something else. The odd-bet rounding is where that
 * would start: a 25-coin bet insures for 12, and any one of the four written as
 * `bet / 2` or `Math.round` puts 12.5 or 13 on one of those lines.
 *
 * One function means an odd bet cannot round two ways in the same round.
 */
export function insuranceStake(bet) {
  return Math.floor((Number(bet) || 0) / 2);
}

// ── SEAT / TABLE FACTORIES ───────────────────────────────────────────────────

function emptySideBets() {
  return { perfectPairs: 0, twentyOnePlusThree: 0, insurance: 0, insuranceOptIn: false, insuranceDecided: false };
}

function createEmptySeat() {
  return {
    occupied: false,
    uid: null,
    name: null,
    bet: 0,
    sideBets: emptySideBets(),
    hands: [],
    activeHandIndex: 0,
    sideBetResults: {},
    leavingAfterRound: false,
  };
}

function createHumanSeat(uid, name, photoURL = null, now = Date.now()) {
  return {
    occupied: true,
    uid,
    name,
    photoURL,
    bet: 0,
    sideBets: emptySideBets(),
    hands: [],
    activeHandIndex: 0,
    sideBetResults: {},
    leavingAfterRound: false,
    // See sweepStaleSeats: the presence heartbeat only writes lazily (up to
    // 8s after sitting down), so a brand-new seat needs its OWN timestamp to
    // fall back on or the very next 1s sweep would see "no presence entry"
    // and evict it on the spot.
    seatedAt: now,
  };
}

// A seat is actually available if it's not occupied — OR if it's tagged
// occupied but has no uid, which can only mean it's leftover data from the
// old bot-filled table (every real human seat always carries a uid). This
// lets a table that still has old bot records sitting in Firestore
// self-heal into open chairs the moment anyone tries to sit in them, rather
// than staying permanently "full" of bots nobody can ever displace.
function isSeatFree(seat) {
  return !seat.occupied || !seat.uid;
}

// Fills a seat that's about to become vacant: the next person waiting in the
// queue takes it, otherwise the chair just sits empty.
function fillVacantSeat(queue) {
  if (queue.length > 0) {
    const [next, ...rest] = queue;
    return { seat: createHumanSeat(next.uid, next.name, next.photoURL), queue: rest };
  }
  return { seat: createEmptySeat(), queue };
}

export function createInitialTable() {
  return {
    phase: 'betting',
    shoe: createShoe(),
    dealer: { cards: [] },
    seats: Array.from({ length: NUM_SEATS }, createEmptySeat),
    activeSeat: null,
    activeHand: 0,
    bettingEndsAt: Date.now() + BETTING_DURATION_MS,
    turnDeadline: null,
    insuranceEndsAt: null,
    payoutEndsAt: null,
    roundNumber: 1,
    queue: [],
    presence: {},
  };
}

// ── SIT / STAND ──────────────────────────────────────────────────────────────

export function sitDown(table, seatIndex, uid, name, photoURL = null) {
  const seat = table.seats[seatIndex];
  if (table.phase !== 'betting' || !isSeatFree(seat)) return table;
  if (table.seats.some(s => s.uid === uid)) return table;
  const seats = table.seats.map((s, i) => (i === seatIndex ? createHumanSeat(uid, name, photoURL) : s));
  const queue = (table.queue || []).filter(q => q.uid !== uid);
  return { ...table, seats, queue };
}

export function standUp(table, seatIndex, callerUid = null) {
  const seat = table.seats[seatIndex];
  if (!seat.occupied) return table;
  // callerUid is null only for system-driven stand-ups (e.g. leaving the whole
  // page); every human-initiated call must own the seat it's trying to vacate.
  if (callerUid != null && seat.uid !== callerUid) return table;
  if (table.phase === 'betting' && seat.hands.length === 0) {
    const { seat: replacement, queue } = fillVacantSeat(table.queue || []);
    const seats = table.seats.map((s, i) => (i === seatIndex ? replacement : s));
    // Drop the leaver's presence entry with the seat — leftovers from past
    // sessions otherwise make the same player look long-gone the moment
    // they ever sit down again (see sweepStaleSeats).
    const presence = { ...(table.presence || {}) };
    delete presence[seat.uid];
    return { ...table, seats, queue, presence };
  }
  // Mid-round: the seat plays out (auto-stood if you don't respond in time —
  // see the table's phase-transition tick) and opens up once the round ends.
  const seats = table.seats.map((s, i) => (i === seatIndex ? { ...s, leavingAfterRound: true } : s));
  return { ...table, seats };
}

// Lets a spectator wait for a seat: if a chair is open during betting, they
// take it immediately; otherwise they're added to the queue and will be
// seated automatically as soon as a spot frees up.
export function joinQueue(table, uid, name, photoURL = null) {
  if (table.seats.some(s => s.uid === uid)) return table;
  const queue = table.queue || [];
  if (queue.some(q => q.uid === uid)) return table;

  if (table.phase === 'betting') {
    const openSeatIndex = table.seats.findIndex(isSeatFree);
    if (openSeatIndex !== -1) {
      return sitDown(table, openSeatIndex, uid, name, photoURL);
    }
  }
  return { ...table, queue: [...queue, { uid, name, photoURL }] };
}

export function leaveQueue(table, uid) {
  return { ...table, queue: (table.queue || []).filter(q => q.uid !== uid) };
}

// Frees any occupied seat whose player hasn't heartbeated recently (see the
// `presence.{uid}` writes in BlackjackTable.jsx) — closing the tab, or just
// losing connection, otherwise leaves a seat nobody will ever act on. That's
// worse than it sounds: if EVERY occupied seat is stuck like this, dealRound's
// "nobody's actually bet" branch fires every round and returns early without
// ever touching idleRounds, so the existing 3-idle-rounds eviction never even
// starts counting — the table (and anyone queued behind it) is stuck forever.
// A seat with NO presence entry at all (e.g. one that went stale before this
// feature shipped) counts as maximally stale, so already-stuck seats self-heal
// on the very first sweep after deploy. Reuses standUp() — the same "leave"
// path a human uses — so a betting-phase seat with no hand vacates (or hands
// to the queue) immediately, and a seat mid-round finishes the round first.
export function sweepStaleSeats(table, now = Date.now(), staleMs = SEAT_PRESENCE_STALE_MS) {
  const presence = table.presence || {};
  let next = table;
  table.seats.forEach((seat, i) => {
    if (!seat.occupied || !seat.uid || seat.leavingAfterRound) return;
    // Whichever proof of life is NEWEST: the last heartbeat, or this seat's
    // own creation time. Both fallbacks matter. A seat created moments ago
    // hasn't had its first heartbeat land yet (pings are on an 8s cadence,
    // this sweep runs every 1s). And a presence entry is not deleted the
    // moment someone stands up — so a player re-seating in a later session
    // can carry an ANCIENT leftover entry that makes them look long-gone the
    // instant they sit down. Preferring presence over seatedAt (instead of
    // taking the max) caused exactly that instant-eviction loop.
    const lastSeen = Math.max(presence[seat.uid] || 0, seat.seatedAt || 0);
    if (now - lastSeen > staleMs) next = standUp(next, i, null);
  });
  return next;
}

// ── BETTING ──────────────────────────────────────────────────────────────────

/**
 * TABLE LIMITS, AND THE REASON THIS GAME NEEDED THEM.
 *
 * "Blackjack max should be 25k a hand."
 *
 * There was no maximum at all. Chips stacked as high as anybody tapped, so the
 * only bound on a hand was the player's balance - and that is why the security
 * rule for a settlement had to be balance-scaled (`base * 120 + 5000`). A
 * balance-scaled bound cannot be an absolute ceiling, so a forged payout was
 * limited only by the daily gambling ledger.
 *
 * A real table limit is what makes an absolute ceiling derivable at all. With
 * these two numbers, the most a legitimate round can pay is a figure that does
 * not move with anybody's balance, and firestore.rules can simply refuse
 * anything above it. See MAX_ROUND_WIN below and isValidBlackjackSettlement.
 */
export const MAX_BET = 25000;

/**
 * Side bets are capped FAR lower, and the paytable is why.
 *
 * 21+3 pays 100:1 on suited trips and Perfect Pairs pays 30:1. At the main
 * limit those would be 2,500,000 and 750,000 from one round - more than the
 * whole daily gambling cap, which would make the ceiling below meaningless.
 * A tenth of the main bet keeps the side games worth playing while leaving the
 * round's maximum somewhere a rule can hold.
 */
export const MAX_SIDE_BET = 2500;

/**
 * The most a single legitimate round can pay a player, derived rather than
 * guessed - the rules carry this number and refuse anything above it.
 *
 *   main:      one split max (two hands), each doubled, both won
 *              2 x 25,000 x 2                                  = 100,000
 *   insurance: 2:1 on half the main bet                         =  25,000
 *   21+3:      100:1 on the side limit                          = 250,000
 *   pairs:     30:1 on the side limit                           =  75,000
 *                                                                --------
 *                                                                 450,000
 *
 * Rounded up to 500,000 for headroom, because a ceiling that a real hand can
 * touch is a ceiling that refuses somebody's best round of the year. It is not
 * rounded further: every coin of slack is a coin a forged settlement can take.
 */
export const MAX_ROUND_WIN = 500000;

/** Clamp a stake to the table limit. Applied where chips are added AND at
 *  placeBet, because the first is advice and the second is what is written. */
export const clampBet = (n, max = MAX_BET) =>
  Math.max(0, Math.min(Math.floor(Number(n) || 0), max));

export function placeBet(table, seatIndex, betAmount, sideBets = {}) {
  if (table.phase !== 'betting') return table;
  const seats = table.seats.map((s, i) => {
    if (i !== seatIndex || !s.occupied) return s;
    return {
      ...s,
      idleRounds: 0,
      // Remembered for the "Rebet" button next round — and clamped, like the
      // stakes below. Storing the raw request here would put a number the table
      // never accepted on the Rebet button ("Rebet 90,000") and charge the
      // limit instead, which reads as the table quietly pocketing the rest.
      lastBet: {
        main: clampBet(betAmount),
        pp: clampBet(sideBets.perfectPairs, MAX_SIDE_BET),
        tp: clampBet(sideBets.twentyOnePlusThree, MAX_SIDE_BET),
      },
      // CLAMPED HERE, not only in the UI. The table is written by clients, so
      // a stake above the limit is a thing a hand-rolled write can put on it -
      // and every payout is measured against what the table says.
      bet: clampBet(betAmount),
      sideBets: {
        perfectPairs: clampBet(sideBets.perfectPairs, MAX_SIDE_BET),
        twentyOnePlusThree: clampBet(sideBets.twentyOnePlusThree, MAX_SIDE_BET),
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
  return {
    ...table,
    activeSeat: next.seatIndex,
    activeHand: next.handIndex,
    turnDeadline: Date.now() + TURN_DURATION_MS,
  };
}

export function dealRound(table) {
  if (table.phase !== 'betting') return table;

  // Nobody's actually bet — nothing to deal. Auto-seat anyone waiting in the
  // queue into a free chair first (a table that never reaches 'payout' would
  // otherwise never run startBettingPhase's own queue-fill, leaving a
  // waiting player stuck indefinitely), then just keep the betting window
  // open instead of running a round with an empty table.
  if (!table.seats.some(s => s.occupied && s.uid && s.bet > 0)) {
    let queue = table.queue || [];
    const seats = [...table.seats];
    while (queue.length > 0) {
      const idx = seats.findIndex(isSeatFree);
      if (idx === -1) break;
      const [next, ...rest] = queue;
      seats[idx] = createHumanSeat(next.uid, next.name, next.photoURL);
      queue = rest;
    }
    return { ...table, seats, queue, bettingEndsAt: Date.now() + BETTING_DURATION_MS };
  }

  let shoe = table.shoe.length < RESHUFFLE_THRESHOLD ? createShoe() : [...table.shoe];
  const draw = () => ({ ...shoe.pop(), faceUp: true });

  // Players who didn't bet simply sit the round out — like at a real table.
  // Only after 3 consecutive idle rounds is the seat handed to the queue (or
  // left empty), so slow bettors aren't punished.
  let queue = table.queue || [];
  let seats = table.seats.map(s => {
    if (s.occupied && !s.uid) {
      // Legacy bot seat — clean up immediately rather than waiting out an
      // idle-round timeout that will never apply to it.
      const filled = fillVacantSeat(queue);
      queue = filled.queue;
      return filled.seat;
    }
    if (s.occupied && s.bet <= 0) {
      const idleRounds = (s.idleRounds || 0) + 1;
      if (idleRounds >= 3) {
        const filled = fillVacantSeat(queue);
        queue = filled.queue;
        return filled.seat;
      }
      return { ...s, idleRounds, hands: [], sideBets: emptySideBets(), sideBetResults: {}, lastNetChange: null };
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
    const insurance = dealerHasAce && seat.sideBets.insuranceOptIn ? insuranceStake(seat.bet) : 0;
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
    const insurance = takeInsurance ? insuranceStake(s.bet) : 0;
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
  // callerUid is null only for the system's own auto-stand-on-timeout;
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

/** Total stake already lost to busted hands on this seat — a bust is a
 *  certain loss the instant it happens (unlike a win/push, which still
 *  depends on the dealer's play), so this is safe to settle immediately
 *  instead of waiting for the whole round to reach payout. */
export function bustLossForSeat(seat) {
  return (seat?.hands || []).reduce((sum, h) => sum + (h.status === 'bust' ? h.bet : 0), 0);
}

/**
 * Everything a seat has at risk this round: every hand's bet (a split or a
 * double is a second wager, and shows up as its own hand) plus the three side
 * bets. Used by the casino tracker — a Blackjack round settles as one net
 * number, and net alone can't tell a 10-coin swing on a 10-coin hand from the
 * same swing on a 500-coin one.
 */
export function stakeForSeat(seat) {
  const hands = (seat?.hands || []).reduce((sum, h) => sum + (h.bet || 0), 0);
  const sb = seat?.sideBets || {};
  return hands + (sb.perfectPairs || 0) + (sb.twentyOnePlusThree || 0) + (sb.insurance || 0);
}

/**
 * What this seat still stands to LOSE if everything live goes against it.
 *
 * ── WHY THIS IS NOT JUST `hand.bet` ─────────────────────────────────────────
 *
 * Reported: "people are able to double down and go into debt."
 *
 * Blackjack here settles ONCE, at the end of the round — placing a bet writes
 * no coins, and `coins` therefore still holds the player's whole balance while
 * their stake is on the felt. So the affordability check on Double read
 * `coins < hand.bet`, compared the doubling cost against a balance that had not
 * yet paid for the FIRST half, and let somebody with 25,000 stake 50,000.
 * Losing that is a settlement for more than they have.
 *
 * Everything at risk has to be counted: both halves of a split, all three side
 * bets, and the hand being acted on. stakeForSeat already sums exactly that.
 *
 * A BUSTED HAND IS TAKEN OUT AGAIN, because a bust settles the instant it
 * happens — see bustLossForSeat and isValidBustSettlement. Its stake has
 * already left `coins`, so counting it here would charge the player twice and
 * refuse a double they can comfortably afford.
 */
export function outstandingStake(seat) {
  return Math.max(0, stakeForSeat(seat) - bustLossForSeat(seat));
}

/**
 * Whether `coins` covers what is already at risk plus `extra` more.
 *
 * One function for the five places that ask — the Double, Split and Insurance
 * transactions, and the two buttons that offer them. They had three different
 * wrong answers between them, and the button and the transaction MUST agree: a
 * Double that is lit but refused does nothing and says nothing, which is the
 * worse half of the same bug.
 */
export function canAfford(seat, coins, extra = 0) {
  const have = Number(coins);
  if (!Number.isFinite(have)) return false;
  return have >= outstandingStake(seat) + Math.max(0, Number(extra) || 0);
}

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

    return { ...seat, hands, sideBetResults, lastNetChange: net };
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

/**
 * The seats the payout has to write coins for.
 *
 * `lastNetChange` is null for a seat that did not play this round and a NUMBER
 * — possibly zero — for one that did. That distinction is the whole point of
 * this function: it was `seats.filter(s => s.uid && s.lastNetChange)`, and a
 * net of exactly zero is falsy, so a seat that came out level was skipped.
 *
 * Skipping looks harmless and is not. A busted hand is deducted the instant it
 * busts, and the settlement is what adds that back; a player who split, busted
 * one hand and won the other lands on a net of exactly zero — and so was
 * dropped from the payout with the bust still taken off them. They were simply
 * down that bet, permanently, with nothing on screen to say why.
 */
export function seatsToSettle(seats) {
  return (seats || []).filter(s => s.uid && s.lastNetChange != null);
}

// ── NEXT ROUND ───────────────────────────────────────────────────────────────

export function startBettingPhase(table) {
  let queue = table.queue || [];
  const seats = table.seats.map(seat => {
    // A legacy bot seat (occupied with no uid — see isSeatFree) is cleaned
    // up immediately rather than waiting out an idle-round timeout that
    // will never apply to it.
    const legacyBotSeat = seat.occupied && !seat.uid;
    if (seat.leavingAfterRound || legacyBotSeat || (seat.occupied && seat.uid && (seat.idleRounds || 0) >= 3)) {
      const filled = fillVacantSeat(queue);
      queue = filled.queue;
      return filled.seat;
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

  // Anyone waiting in line automatically takes over an open chair — no
  // tapping required. First in line, first seated.
  const seated = [...seats];
  while (queue.length > 0) {
    const idx = seated.findIndex(isSeatFree);
    if (idx === -1) break;
    const [next, ...rest] = queue;
    seated[idx] = createHumanSeat(next.uid, next.name, next.photoURL);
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
