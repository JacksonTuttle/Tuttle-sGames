/**
 * gameLogic.js — Five Crowns game logic.
 *
 * Five Crowns: 116 cards (2×58), 5 suits, ranks 3-K, 6 Jokers.
 * 11 rounds: round N deals N+2 cards. Wild rank = round + 2 (round 1 → 3s wild).
 * Jokers always wild. Go out when entire hand forms valid books + runs.
 * Lowest cumulative score after 11 rounds wins.
 *
 * Turn-flow state machine — shared pure logic for the vs-AI screen
 * (array-indexed: 0 = human, 1+ = AI) and the multiplayer screen (uid-keyed):
 *   nextPlayer / nextPlayerUid       — whose turn is next
 *   revealPlayer / revealPlayerUid   — flip a player's hand face-up & record their score
 *   endRound / endRoundGs            — pull recorded scores and pause for round-reveal
 *   concludeTurn / concludeTurnUid   — advance turn, detect going-out & last round
 *   buildGameState                   — initial local state for a new vs-AI game
 */

export const FC_SUITS = ['★', '♥', '♠', '♣', '♦'];
export const FC_VALUES = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const TOTAL_ROUNDS = 11;

// 'classic' plays all 11 rounds (3-13 cards). 'speed' skips ahead through
// hand sizes 3, 6, 9, 11, 13 for a much shorter game.
export const CLASSIC_ROUNDS = Array.from({ length: TOTAL_ROUNDS }, (_, i) => i + 1);
export const SPEED_ROUNDS = [1, 4, 7, 9, 11];

export function roundSequenceForMode(gameMode) {
  return gameMode === 'speed' ? SPEED_ROUNDS : CLASSIC_ROUNDS;
}

export function handSize(round) { return round + 2; }

export function wildRank(round) { return FC_VALUES[round - 1]; }

export function isWild(card, round) {
  return card.value === 'JKR' || card.value === wildRank(round);
}

export function fcCardScore(card, round) {
  if (card.value === 'JKR') return 50;
  if (card.value === wildRank(round)) return 20;
  if (card.value === 'J') return 11;
  if (card.value === 'Q') return 12;
  if (card.value === 'K') return 13;
  return parseInt(card.value, 10);
}

export function createFCDeck() {
  const cards = [];
  for (let d = 0; d < 2; d++) {
    for (const suit of FC_SUITS) {
      for (const val of FC_VALUES) {
        cards.push({ value: val, suit, faceUp: true });
      }
    }
    for (let j = 0; j < 3; j++) {
      cards.push({ value: 'JKR', suit: '🃏', faceUp: true });
    }
  }
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

// ── HAND VALIDATION ───────────────────────────────────────────────────────────

function rankIdx(val) { return FC_VALUES.indexOf(val); }

function isValidBook(cards, round) {
  const nonWilds = cards.filter(c => !isWild(c, round));
  if (nonWilds.length === 0) return cards.length >= 3;
  const val = nonWilds[0].value;
  return nonWilds.every(c => c.value === val);
}

function isValidRun(cards, round) {
  const nonWilds = cards.filter(c => !isWild(c, round));
  if (nonWilds.length === 0) return cards.length >= 3;
  const suit = nonWilds[0].suit;
  if (!nonWilds.every(c => c.suit === suit)) return false;
  const indices = nonWilds.map(c => rankIdx(c.value)).sort((a, b) => a - b);
  for (let i = 1; i < indices.length; i++) {
    if (indices[i] === indices[i - 1]) return false; // duplicate rank
  }
  const wildsCount = cards.length - nonWilds.length;
  const span = indices[indices.length - 1] - indices[0];
  const gaps = span - (nonWilds.length - 1);
  return gaps <= wildsCount && span <= cards.length - 1;
}

export function isValidSet(cards, round) {
  if (cards.length < 3) return false;
  return isValidBook(cards, round) || isValidRun(cards, round);
}

// Returns all size-k subarrays of arr (by element reference)
function getCombinations(arr, k) {
  if (k === 0) return [[]];
  if (arr.length < k) return [];
  const [first, ...rest] = arr;
  return [
    ...getCombinations(rest, k - 1).map(c => [first, ...c]),
    ...getCombinations(rest, k),
  ];
}

// Best partition of a hand into valid groups (books/runs) plus leftover unmatched
// cards, minimizing the leftover score. Returns index arrays into `hand`.
function bestPartition(hand, round) {
  const n = hand.length;
  if (n === 0) return { groups: [], leftover: [] };
  const used = new Array(n).fill(false);
  let bestScore = hand.reduce((s, c) => s + fcCardScore(c, round), 0);
  let bestGroups = [];
  let bestLeftover = hand.map((_, i) => i);

  const groups = [];
  const leftover = [];

  function bt(start, score) {
    if (score >= bestScore) return; // prune
    let i = start;
    while (i < n && used[i]) i++;
    if (i === n) {
      bestScore = score;
      bestGroups = groups.map(g => [...g]);
      bestLeftover = [...leftover];
      return;
    }

    // Leave card i unmatched
    used[i] = true;
    leftover.push(i);
    bt(i + 1, score + fcCardScore(hand[i], round));
    leftover.pop();
    used[i] = false;

    // Try card i as start of a valid group
    const available = [];
    for (let j = i + 1; j < n; j++) if (!used[j]) available.push(j);
    for (let size = 2; size <= available.length; size++) {
      for (const combo of getCombinations(available, size)) {
        const groupIdx = [i, ...combo];
        const group = groupIdx.map(idx => hand[idx]);
        if (isValidSet(group, round)) {
          groupIdx.forEach(idx => { used[idx] = true; });
          groups.push(groupIdx);
          bt(i + 1, score);
          groups.pop();
          groupIdx.forEach(idx => { used[idx] = false; });
        }
      }
    }
  }

  bt(0, 0);
  return { groups: bestGroups, leftover: bestLeftover };
}

// Minimum unmatched card score over all valid partitions of hand into books/runs.
// Score 0 means every card is in a valid set (i.e., the player can go out).
function findMinScore(hand, round) {
  if (hand.length === 0) return 0;
  const { leftover } = bestPartition(hand, round);
  return leftover.reduce((s, idx) => s + fcCardScore(hand[idx], round), 0);
}

export function fcHandScore(hand, round) {
  return findMinScore(hand, round);
}

export function canGoOut(hand, round) {
  return findMinScore(hand, round) === 0;
}

// True if discarding any single card from `hand` would leave a zero-point hand —
// used to hint a player that they're able to go out this turn.
export function canGoOutByDiscarding(hand, round) {
  for (let i = 0; i < hand.length; i++) {
    const remaining = hand.filter((_, idx) => idx !== i);
    if (canGoOut(remaining, round)) return true;
  }
  return false;
}

// Orders the indices of a single book/run group for display, greatest to
// least value. Books have no inherent order (every card is the same rank),
// so wilds simply trail the non-wilds. Runs slot each wild into the gap it's
// covering (e.g. 8-[wild]-6 when the 7 is missing); any wilds left over after
// filling gaps extend the run and trail at the end.
function orderGroupForDisplay(g, hand, round) {
  const wilds = g.filter(i => isWild(hand[i], round));
  const nonWilds = g
    .filter(i => !isWild(hand[i], round))
    .sort((a, b) => rankIdx(hand[b].value) - rankIdx(hand[a].value));

  if (nonWilds.length < 2) return [...nonWilds, ...wilds];

  const isBook = nonWilds.every(i => hand[i].value === hand[nonWilds[0]].value);
  if (isBook) return [...nonWilds, ...wilds];

  const remainingWilds = [...wilds];
  const order = [nonWilds[0]];
  for (let k = 1; k < nonWilds.length; k++) {
    const gap = rankIdx(hand[nonWilds[k - 1]].value) - rankIdx(hand[nonWilds[k]].value) - 1;
    for (let j = 0; j < gap && remainingWilds.length > 0; j++) {
      order.push(remainingWilds.shift());
    }
    order.push(nonWilds[k]);
  }
  order.push(...remainingWilds);
  return order;
}

// Orders a hand for display so books/runs sit together, with leftover cards
// at the end. Returns original indices in display order plus the set of
// display positions that end a group (used to draw a visual separator).
export function groupHandForDisplay(hand, round) {
  if (hand.length === 0) return { order: [], groupEnds: new Set() };
  const { groups, leftover } = bestPartition(hand, round);
  const order = [];
  const groupEnds = new Set();
  for (const g of groups) {
    order.push(...orderGroupForDisplay(g, hand, round));
    groupEnds.add(order.length - 1);
  }
  order.push(...[...leftover].sort((a, b) => fcCardScore(hand[b], round) - fcCardScore(hand[a], round)));
  return { order, groupEnds };
}

// ── DECK MANAGEMENT ───────────────────────────────────────────────────────────

export function reshuffleIfNeeded(deck, discard) {
  if (deck.length > 0) return { deck, discard };
  if (discard.length <= 1) return { deck, discard };
  const top = discard[discard.length - 1];
  const pile = discard.slice(0, -1);
  for (let i = pile.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pile[i], pile[j]] = [pile[j], pile[i]];
  }
  return { deck: pile, discard: [top] };
}

// ── AI DECISION ───────────────────────────────────────────────────────────────

// Picks the card to discard: the highest-scoring NON-WILD card. Wilds and
// jokers carry a high point penalty (which is what makes them "risky" to be
// stuck holding), but that's exactly what makes them valuable to keep — they
// complete any book or run. Scoring them as "worst" would make the AI draw a
// wild from the discard and immediately throw it right back.
function worstCardIdx(hand, round) {
  let idx = -1;
  for (let i = 0; i < hand.length; i++) {
    if (isWild(hand[i], round)) continue;
    if (idx === -1 || fcCardScore(hand[i], round) > fcCardScore(hand[idx], round)) idx = i;
  }
  if (idx !== -1) return idx;
  // Whole hand is wild/jokers — fall back to the highest-scoring card.
  return hand.reduce((mi, c, i) =>
    fcCardScore(c, round) > fcCardScore(hand[mi], round) ? i : mi, 0);
}

export function computeFCAIMove(hand, discard, deck, round, difficulty) {
  const discardTop = discard[discard.length - 1];
  const drawn = deck[deck.length - 1];

  // Check: taking discard and going out?
  const withDiscard = [...hand, discardTop];
  for (let i = 0; i < withDiscard.length; i++) {
    if (canGoOut(withDiscard.filter((_, j) => j !== i), round)) {
      return { action: 'takeDiscard', discardIdx: i };
    }
  }

  // Check: drawing from deck and going out?
  if (drawn) {
    const withDeck = [...hand, drawn];
    for (let i = 0; i < withDeck.length; i++) {
      if (canGoOut(withDeck.filter((_, j) => j !== i), round)) {
        return { action: 'drawDeck', discardIdx: i };
      }
    }
  }

  // Easy: draw from deck, discard highest scorer
  if (difficulty === 'easy' || !drawn) {
    const ext = drawn ? [...hand, drawn] : [...hand, discardTop];
    return {
      action: drawn ? 'drawDeck' : 'takeDiscard',
      discardIdx: worstCardIdx(ext, round),
    };
  }

  // Medium / Hard: take discard if it's a wild or very low value
  const discardScore = fcCardScore(discardTop, round);
  if (isWild(discardTop, round) || discardScore <= 4) {
    return { action: 'takeDiscard', discardIdx: worstCardIdx([...hand, discardTop], round) };
  }

  // Otherwise draw from deck, discard worst
  return { action: 'drawDeck', discardIdx: worstCardIdx([...hand, drawn], round) };
}

// ── ROUND INITIALIZATION ──────────────────────────────────────────────────────

export function initFCRound(round, numAI) {
  const deck = createFCDeck();
  const n = handSize(round);
  const humanCards = [];
  for (let i = 0; i < n; i++) humanCards.push({ ...deck.shift(), faceUp: true });
  const aiHands = [];
  for (let a = 0; a < numAI; a++) {
    const aiCards = [];
    for (let i = 0; i < n; i++) aiCards.push({ ...deck.shift(), faceUp: true });
    aiHands.push(aiCards);
  }
  const firstDiscard = deck.shift();
  return { deck, discard: [{ ...firstDiscard, faceUp: true }], humanCards, aiHands };
}

// ── MULTIPLAYER HELPERS ───────────────────────────────────────────────────────

export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

function dealFCRound(allPlayers, round) {
  const deck = createFCDeck();
  const n = handSize(round);
  const hands = {};
  for (const p of allPlayers) {
    hands[p.uid] = [];
    for (let i = 0; i < n; i++) hands[p.uid].push({ ...deck.shift(), faceUp: true });
  }
  const firstDiscard = deck.shift();
  return { deck, discard: [{ ...firstDiscard, faceUp: true }], hands };
}

export function buildInitialFCState(humanPlayers, { numAI = 0, difficulty = 'medium', manualGrouping = false, gameMode = 'classic' } = {}) {
  const aiPlayers = Array.from({ length: numAI }, (_, i) => ({
    uid: `ai_${i}`,
    name: `AI ${i + 1}`,
    isAI: true,
    difficulty,
  }));
  const allPlayers = [...humanPlayers, ...aiPlayers];
  const roundSequence = roundSequenceForMode(gameMode);
  const round = roundSequence[0];
  const { deck, discard, hands } = dealFCRound(allPlayers, round);
  const startingPlayerUid = allPlayers[Math.floor(Math.random() * allPlayers.length)].uid;
  return {
    round,
    roundIndex: 0,
    roundSequence,
    gameMode,
    phase: 'playing',
    manualGrouping,
    deck,
    discard,
    hands,
    players: allPlayers,
    currentPlayerUid: startingPlayerUid,
    startingPlayerUid,
    turnStep: 'draw',
    lastRound: false,
    lastRoundInitiatorUid: null,
    finalTurnsLeft: 0,
    scores: Object.fromEntries(allPlayers.map(p => [p.uid, []])),
    roundScores: null,
    revealedUids: {},
    revealedScores: {},
  };
}

// ── TURN-FLOW STATE MACHINE — AI MODE (array-indexed: 0 = human, 1+ = AI) ─────

export function nextPlayer(cur, numAI) { return (cur + 1) % (numAI + 1); }

/** Reveals a player's cards face-up and records their score in the state. */
export function revealPlayer(gs, actingPlayer) {
  const revealedPlayers = [...(gs.revealedPlayers || Array(gs.numAI + 1).fill(false))];
  const revealedScores = [...(gs.revealedScores || Array(gs.numAI + 1).fill(null))];
  let humanCards = gs.humanCards;
  let aiHands = gs.aiHands.map(h => [...h]);

  revealedPlayers[actingPlayer] = true;
  if (actingPlayer === 0) {
    revealedScores[0] = fcHandScore(humanCards, gs.round);
    humanCards = humanCards.map(c => ({ ...c, faceUp: true }));
  } else {
    const i = actingPlayer - 1;
    revealedScores[actingPlayer] = fcHandScore(aiHands[i], gs.round);
    aiHands[i] = aiHands[i].map(c => ({ ...c, faceUp: true }));
  }

  return { ...gs, humanCards, aiHands, revealedPlayers, revealedScores };
}

/** Pulls the pre-computed (progressively revealed) scores and pauses for the round-reveal. */
export function endRound(gs) {
  const revealedScores = gs.revealedScores || Array(gs.numAI + 1).fill(null);
  const roundScoreHuman = revealedScores[0] ?? fcHandScore(gs.humanCards, gs.round);
  const roundScoreAIs = gs.aiHands.map((h, i) => revealedScores[i + 1] ?? fcHandScore(h, gs.round));
  return {
    ...gs,
    turnStep: 'draw',
    phase: 'roundReveal', // pause so the last hand can be seen before the modal appears
    roundScoreHuman,
    roundScoreAIs,
    message: 'Round over!',
  };
}

/** Advances the turn, revealing a player who goes out and tracking the last-round countdown. */
export function concludeTurn(gs, actingPlayer) {
  const complete = actingPlayer === 0
    ? canGoOut(gs.humanCards, gs.round)
    : canGoOut(gs.aiHands[actingPlayer - 1], gs.round);

  // Going out → reveal this player immediately
  if (complete && !gs.lastRound) {
    const revealed = revealPlayer(gs, actingPlayer);
    return {
      ...revealed,
      lastRound: true,
      lastRoundInitiator: actingPlayer,
      finalTurnsLeft: gs.numAI,
      currentPlayer: nextPlayer(actingPlayer, gs.numAI),
      turnStep: 'draw',
    };
  }

  // Final round: reveal this player after their last turn
  if (gs.lastRound) {
    const revealed = revealPlayer(gs, actingPlayer);
    const turnsLeft = gs.finalTurnsLeft - 1;
    if (turnsLeft <= 0) return endRound({ ...revealed, finalTurnsLeft: 0 });
    return {
      ...revealed,
      finalTurnsLeft: turnsLeft,
      currentPlayer: nextPlayer(actingPlayer, gs.numAI),
      turnStep: 'draw',
    };
  }

  return { ...gs, currentPlayer: nextPlayer(actingPlayer, gs.numAI), turnStep: 'draw' };
}

/** Builds the initial local game state for a new vs-AI game. */
export function buildGameState(cfg) {
  const { numAI, difficulty, manualGrouping = false, gameMode = 'classic' } = cfg;
  const roundSequence = roundSequenceForMode(gameMode);
  const firstRound = roundSequence[0];
  const round = initFCRound(firstRound, numAI);
  return {
    ...round,
    phase: 'playing',
    turnStep: 'draw',
    currentPlayer: 0,
    startingPlayer: 0,
    lastRound: false,
    lastRoundInitiator: -1,
    finalTurnsLeft: 0,
    revealedPlayers: Array(numAI + 1).fill(false),
    revealedScores: Array(numAI + 1).fill(null),
    humanScores: [],
    aiScores: Array.from({ length: numAI }, () => []),
    roundScoreHuman: 0,
    roundScoreAIs: Array(numAI).fill(0),
    round: firstRound,
    roundIndex: 0,
    roundSequence,
    gameMode,
    numAI,
    difficulty,
    manualGrouping,
    message: 'Your turn — draw from the deck or take the discard',
  };
}

// ── TURN-FLOW STATE MACHINE — MULTIPLAYER MODE (uid-keyed) ───────────────────

export function nextPlayerUid(players, currentUid) {
  const idx = players.findIndex(p => p.uid === currentUid);
  return players[(idx + 1) % players.length].uid;
}

/** Reveals a player's cards face-up and records their score in the state. */
export function revealPlayerUid(gs, uid) {
  const revealedUids = { ...(gs.revealedUids || {}), [uid]: true };
  const score = fcHandScore(gs.hands[uid], gs.round);
  const revealedScores = { ...(gs.revealedScores || {}), [uid]: score };
  const hands = {
    ...gs.hands,
    [uid]: gs.hands[uid].map(c => ({ ...c, faceUp: true })),
  };
  return { ...gs, revealedUids, revealedScores, hands };
}

/** Pulls the pre-computed (progressively revealed) scores and pauses for the round-reveal. */
export function endRoundGs(gs, players) {
  const revealedScores = gs.revealedScores || {};
  const roundScores = {};
  for (const p of players) {
    roundScores[p.uid] = revealedScores[p.uid] ?? fcHandScore(gs.hands[p.uid], gs.round);
  }
  return { ...gs, roundScores, phase: 'roundReveal', turnStep: 'draw' };
}

/** Advances the turn, revealing a player who goes out and tracking the last-round countdown. */
export function concludeTurnUid(gs, actingUid, players) {
  const handComplete = canGoOut(gs.hands[actingUid], gs.round);

  // Going out → reveal this player immediately
  if (handComplete && !gs.lastRound) {
    const revealed = revealPlayerUid(gs, actingUid);
    return {
      ...revealed,
      lastRound: true, lastRoundInitiatorUid: actingUid,
      finalTurnsLeft: players.length - 1,
      currentPlayerUid: nextPlayerUid(players, actingUid),
      turnStep: 'draw',
    };
  }

  // Final round: reveal this player after their last turn
  if (gs.lastRound) {
    const revealed = revealPlayerUid(gs, actingUid);
    const turnsLeft = gs.finalTurnsLeft - 1;
    if (turnsLeft <= 0) return endRoundGs({ ...revealed, finalTurnsLeft: 0 }, players);
    return {
      ...revealed, finalTurnsLeft: turnsLeft,
      currentPlayerUid: nextPlayerUid(players, actingUid),
      turnStep: 'draw',
    };
  }

  return { ...gs, currentPlayerUid: nextPlayerUid(players, actingUid), turnStep: 'draw' };
}

export function dealNextFCRound(gs, players) {
  const roundSequence = gs.roundSequence || CLASSIC_ROUNDS;
  const roundIndex = (gs.roundIndex ?? (gs.round - 1)) + 1;
  const round = roundSequence[roundIndex];
  const { deck, discard, hands } = dealFCRound(players, round);
  const curStartIdx = players.findIndex(p => p.uid === gs.startingPlayerUid);
  const nextStartIdx = ((curStartIdx >= 0 ? curStartIdx : 0) + 1) % players.length;
  const nextStartUid = players[nextStartIdx].uid;
  return {
    ...gs,
    round,
    roundIndex,
    roundSequence,
    phase: 'playing',
    deck,
    discard,
    hands,
    currentPlayerUid: nextStartUid,
    startingPlayerUid: nextStartUid,
    turnStep: 'draw',
    lastRound: false,
    lastRoundInitiatorUid: null,
    finalTurnsLeft: 0,
    roundScores: null,
    revealedUids: {},
    revealedScores: {},
  };
}
