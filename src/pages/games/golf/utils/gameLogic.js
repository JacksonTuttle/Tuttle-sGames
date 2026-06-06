/**
 * gameLogic.js — Golf game logic.
 *
 * Generic deck utilities (SUITS, VALUES, createShuffledDeck, cardScore,
 * calcHandScore, isHandComplete) live in src/utils/deck.js and are
 * re-exported here so the game components that import from this file
 * don't need their import paths changed.
 *
 * Golf-specific functions in this file:
 *   initRound              — deal cards for one round of Golf
 *   computeAIMove          — difficulty-aware AI decision
 *   reshuffleIfNeeded      — recycle the discard pile into a new deck
 *   liveHandScore          — score of visible cards only (used during play)
 *   generateRoomCode       — random 6-char alphanumeric code
 *   buildInitialMultiplayerState — full Firestore game state for a new game
 */

// Re-export shared utilities so game components can keep their existing imports
export {
  SUITS, VALUES, createShuffledDeck,
  cardScore, calcHandScore, isHandComplete,
} from '../../../../utils/deck';

import {
  cardScore, calcHandScore, isHandComplete, createShuffledDeck,
} from '../../../../utils/deck';

// ── ROUND INITIALIZATION ──────────────────────────────────────────────────────

/**
 * Deals a fresh round: 6 face-down cards per player plus one discard starter.
 * AI players immediately peek at 2 random cards to mirror the human setup phase.
 *
 * @param {number} [numAI=1]
 * @param {'easy'|'medium'|'hard'} [difficulty='medium']
 */
export function initRound(numAI = 1, difficulty = 'medium') {
  const deck = createShuffledDeck(3); // Golf uses 3 shuffled decks combined
  const humanCards = [];
  const aiHands = [];

  for (let i = 0; i < 6; i++) humanCards.push({ ...deck.shift(), faceUp: false });

  for (let a = 0; a < numAI; a++) {
    const aiCards = [];
    for (let i = 0; i < 6; i++) aiCards.push({ ...deck.shift(), faceUp: false });

    // AI always starts with exactly 2 cards revealed (simulates the peek phase)
    const peekIndices = new Set();
    while (peekIndices.size < 2) peekIndices.add(Math.floor(Math.random() * 6));
    peekIndices.forEach(i => { aiCards[i].faceUp = true; });

    aiHands.push(aiCards);
  }

  const firstDiscard = deck.shift();
  return { deck, discard: [firstDiscard], humanCards, aiHands, difficulty };
}

// ── AI DECISION ───────────────────────────────────────────────────────────────

/**
 * Returns the AI's chosen move for its turn.
 *
 * Action shapes:
 *   { action: 'takeDiscard', swapIdx }  — take top of discard, replace card at swapIdx
 *   { action: 'drawSwap',   swapIdx }  — draw from deck, replace card at swapIdx
 *   { action: 'drawDiscard', flipIdx } — draw from deck, discard it, optionally flip a face-down card
 *
 * @param {{ value: string, suit: string, faceUp: boolean }[]} aiCards - 6-card hand
 * @param {{ value: string }[]} discard
 * @param {{ value: string }[]} deck
 * @param {'easy'|'medium'|'hard'} [difficulty='medium']
 */
export function computeAIMove(aiCards, discard, deck, difficulty = 'medium') {
  const discardTop = discard[discard.length - 1];
  const dVal = cardScore(discardTop.value);

  const pairCols = new Set();
  for (let col = 0; col < 3; col++) {
    const t = aiCards[col], b = aiCards[col + 3];
    if (t.faceUp && b.faceUp && t.value === b.value) pairCols.add(col);
  }

  const candidates = aiCards
    .map((c, idx) => ({ ...c, idx }))
    .filter(c => c.faceUp && !pairCols.has(c.idx % 3));

  const worst = candidates.length
    ? candidates.reduce((w, c) => cardScore(c.value) > cardScore(w.value) ? c : w)
    : null;

  // Easy AI uses a higher threshold — less likely to make good swaps
  const threshold = difficulty === 'easy' ? 8 : difficulty === 'hard' ? 4 : 6;
  const worstVal = worst ? cardScore(worst.value) : threshold;

  // Easy AI sometimes makes a random move instead of optimal play
  if (difficulty === 'easy' && Math.random() < 0.3) {
    const flipIdx = aiCards.findIndex(c => !c.faceUp);
    return { action: 'drawDiscard', flipIdx };
  }

  if (dVal < worstVal) {
    const swapIdx = worst ? worst.idx : aiCards.findIndex(c => !c.faceUp);
    return { action: 'takeDiscard', swapIdx: swapIdx >= 0 ? swapIdx : 0 };
  }

  const drawn = deck[deck.length - 1];
  const drawnVal = cardScore(drawn.value);

  // Hard AI: check if the drawn card can complete a column pair with a face-down card
  if (difficulty === 'hard' && drawn) {
    for (let col = 0; col < 3; col++) {
      const t = aiCards[col], b = aiCards[col + 3];
      if (t.faceUp && !b.faceUp && t.value === drawn.value) {
        return { action: 'drawSwap', swapIdx: col + 3 };
      }
      if (b.faceUp && !t.faceUp && b.value === drawn.value) {
        return { action: 'drawSwap', swapIdx: col };
      }
    }
  }

  if (drawnVal < worstVal) {
    return { action: 'drawSwap', swapIdx: worst ? worst.idx : 0 };
  }

  const flipIdx = aiCards.findIndex(c => !c.faceUp);
  return { action: 'drawDiscard', flipIdx };
}

// ── DECK MANAGEMENT ───────────────────────────────────────────────────────────

/**
 * If the draw pile is empty, recycles the discard pile (minus the top card)
 * into a new shuffled deck.
 */
export function reshuffleIfNeeded(deck, discard) {
  if (deck.length > 0) return { deck, discard };
  if (discard.length <= 1) return { deck, discard };
  const top = discard[discard.length - 1];
  const pile = discard.slice(0, -1).map(c => ({ ...c, faceUp: false }));
  for (let i = pile.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pile[i], pile[j]] = [pile[j], pile[i]];
  }
  return { deck: pile, discard: [top] };
}

// ── SCORING ───────────────────────────────────────────────────────────────────

/**
 * Score of only the face-up cards in a hand — used for the live score display
 * during a round (before all cards are revealed).
 * Column pairs that are both face-up still cancel each other.
 *
 * @param {{ value: string, faceUp: boolean }[]} cards
 * @returns {number}
 */
export function liveHandScore(cards) {
  let score = 0;
  for (let col = 0; col < 3; col++) {
    const top = cards[col];
    const bot = cards[col + 3];
    if (!top || !bot) continue;
    if (top.faceUp && bot.faceUp && top.value === bot.value) continue;
    if (top.faceUp) score += cardScore(top.value);
    if (bot.faceUp) score += cardScore(bot.value);
  }
  return score;
}

// ── MULTIPLAYER HELPERS ───────────────────────────────────────────────────────

/**
 * Generates a random 6-character room code (uppercase letters + digits,
 * ambiguous characters like 0/O and 1/I removed).
 */
export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

/**
 * Builds the full initial Firestore game state for a new multiplayer game.
 *
 * @param {{ uid: string, name: string }[]} humanPlayers - Authenticated human players
 * @param {{ numAI?: number, difficulty?: string, totalRounds?: number }} [opts]
 */
export function buildInitialMultiplayerState(humanPlayers, { numAI = 0, difficulty = 'medium', totalRounds = 9 } = {}) {
  const aiPlayers = Array.from({ length: numAI }, (_, i) => ({
    uid: `ai_${i}`,
    name: `AI ${i + 1}`,
    isAI: true,
    difficulty,
  }));
  const allPlayers = [...humanPlayers, ...aiPlayers];

  const deck = createShuffledDeck(3);
  const hands = {};
  const setupFlips = {};

  for (const p of allPlayers) {
    hands[p.uid] = [];
    setupFlips[p.uid] = p.isAI ? 2 : 0; // AI skips the human peek phase
    for (let i = 0; i < 6; i++) {
      hands[p.uid].push({ ...deck.shift(), faceUp: false });
    }
    if (p.isAI) {
      const peekIndices = new Set();
      while (peekIndices.size < 2) peekIndices.add(Math.floor(Math.random() * 6));
      peekIndices.forEach(i => { hands[p.uid][i] = { ...hands[p.uid][i], faceUp: true }; });
    }
  }

  const firstDiscard = deck.shift();

  return {
    round: 1,
    totalRounds,
    difficulty,
    phase: 'setup',
    deck,
    discard: [firstDiscard],
    hands,
    setupFlips,
    players: allPlayers,
    currentPlayerUid: allPlayers[0].uid,
    turnStep: 'draw',
    drawnCard: null,
    drawnFrom: null,
    lastRound: false,
    lastRoundInitiatorUid: null,
    finalTurnsLeft: 0,
    scores: Object.fromEntries(allPlayers.map(p => [p.uid, []])),
    roundScores: null,
  };
}
