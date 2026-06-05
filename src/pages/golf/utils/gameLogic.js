export const SUITS = ['♠', '♥', '♦', '♣'];
export const VALUES = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export function createShuffledDeck(numDecks = 3) {
  const deck = [];
  for (let d = 0; d < numDecks; d++) {
    for (const suit of SUITS) {
      for (const value of VALUES) {
        deck.push({ suit, value });
      }
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function cardScore(value) {
  if (value === 'Q') return 13;
  if (value === 'K') return 10;
  if (value === 'A') return 1;
  if (value === 'J') return 10;
  return parseInt(value, 10);
}

export function calcHandScore(cards) {
  let score = 0;
  for (let col = 0; col < 3; col++) {
    const top = cards[col];
    const bot = cards[col + 3];
    if (top.value === bot.value) continue;
    score += cardScore(top.value);
    score += cardScore(bot.value);
  }
  return score;
}

export function isHandComplete(cards) {
  return cards.every(c => c.faceUp);
}

// difficulty: 'easy' | 'medium' | 'hard'
export function initRound(numAI = 1, difficulty = 'medium') {
  const deck = createShuffledDeck(3);
  const humanCards = [];
  const aiHands = []; // array of 6-card arrays, one per AI

  for (let i = 0; i < 6; i++) humanCards.push({ ...deck.shift(), faceUp: false });

  for (let a = 0; a < numAI; a++) {
    const aiCards = [];
    for (let i = 0; i < 6; i++) aiCards.push({ ...deck.shift(), faceUp: false });

    // AI always starts with exactly 2 cards flipped, regardless of difficulty
    const peekIndices = new Set();
    while (peekIndices.size < 2) peekIndices.add(Math.floor(Math.random() * 6));
    peekIndices.forEach(i => { aiCards[i].faceUp = true; });

    aiHands.push(aiCards);
  }

  const firstDiscard = deck.shift();
  return { deck, discard: [firstDiscard], humanCards, aiHands, difficulty };
}

// difficulty-aware AI move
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

  // Easy AI sometimes makes a random move instead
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

  // Hard AI: also considers making column pairs with face-down cards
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

export function reshuffleIfNeeded(deck, discard) {
  if (deck.length > 0) return { deck, discard };
  if (discard.length <= 1) return { deck, discard };
  // Recycle the discard pile (minus the top card) into a new shuffled deck
  const top = discard[discard.length - 1];
  const pile = discard.slice(0, -1).map(c => ({ ...c, faceUp: false }));
  for (let i = pile.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pile[i], pile[j]] = [pile[j], pile[i]];
  }
  return { deck: pile, discard: [top] };
}

// Score of visible (face-up) cards only — used for live in-round display
export function liveHandScore(cards) {
  let score = 0;
  for (let col = 0; col < 3; col++) {
    const top = cards[col];
    const bot = cards[col + 3];
    if (!top || !bot) continue;
    if (top.faceUp && bot.faceUp && top.value === bot.value) continue; // pair cancels
    if (top.faceUp) score += cardScore(top.value);
    if (bot.faceUp) score += cardScore(bot.value);
  }
  return score;
}

export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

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
    setupFlips[p.uid] = p.isAI ? 2 : 0; // AI skips the setup flip phase
    for (let i = 0; i < 6; i++) {
      hands[p.uid].push({ ...deck.shift(), faceUp: false });
    }
    if (p.isAI) {
      // Auto-peek 2 random cards for AI (face-up like in the single-player game)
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
    players: allPlayers, // full list including AI — embedded so all clients see it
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
