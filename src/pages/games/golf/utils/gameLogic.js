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
 *
 * Turn-flow state machine — shared pure logic for the vs-AI screen
 * (array-indexed: 0 = human, 1+ = AI) and the multiplayer screen (uid-keyed):
 *   nextPlayer / nextPlayerUid   — whose turn is next
 *   endRound / endRoundGs        — flip hands, score, apply the Curt Rule
 *   concludeTurn / concludeTurnUid — advance turn, detect knock & last round
 *   buildGameState               — initial local state for a new vs-AI game
 */

// Re-export shared utilities so game components can keep their existing imports
export {
  SUITS, VALUES, createShuffledDeck,
  cardScore, calcHandScore, isHandComplete,
} from '../../../../utils/casino/deck';

import {
  cardScore, calcHandScore, isHandComplete, createShuffledDeck,
} from '../../../../utils/casino/deck';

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
export function buildInitialMultiplayerState(humanPlayers, { numAI = 0, difficulty = 'medium', totalRounds = 3 } = {}) {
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

  const startingPlayerUid = allPlayers[Math.floor(Math.random() * allPlayers.length)].uid;

  return {
    round: 1,
    totalRounds,
    difficulty,
    phase: 'setup',
    setupStartedAt: Date.now(),
    deck,
    discard: [firstDiscard],
    hands,
    setupFlips,
    players: allPlayers,
    currentPlayerUid: startingPlayerUid,
    startingPlayerUid,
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

/**
 * Randomly flips face-down cards for `uid` until they've peeked at 2 cards
 * (or all 6, if fewer than 2 remain face-down). Used to auto-complete the
 * setup peek for a player who doesn't flip in time.
 */
export function autoFlipPlayerCards(gs, uid) {
  const hand = gs.hands[uid];
  const flipsNeeded = 2 - (gs.setupFlips?.[uid] || 0);
  if (!hand || flipsNeeded <= 0) return gs;

  const faceDownIdx = hand.map((c, i) => (!c.faceUp ? i : -1)).filter(i => i >= 0);
  for (let i = faceDownIdx.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [faceDownIdx[i], faceDownIdx[j]] = [faceDownIdx[j], faceDownIdx[i]];
  }
  const toFlip = new Set(faceDownIdx.slice(0, flipsNeeded));
  if (toFlip.size === 0) return gs;

  const newHand = hand.map((c, i) => (toFlip.has(i) ? { ...c, faceUp: true } : c));
  const newFlips = { ...gs.setupFlips, [uid]: (gs.setupFlips?.[uid] || 0) + toFlip.size };
  return { ...gs, hands: { ...gs.hands, [uid]: newHand }, setupFlips: newFlips };
}

// ── TURN-FLOW STATE MACHINE — AI MODE (array-indexed: 0 = human, 1+ = AI) ─────

export function nextPlayer(cur, numAI) {
  return (cur + 1) % (numAI + 1);
}

/**
 * Flips every hand face-up, scores the round, and applies the Curt Rule:
 * if the knocker is beaten by other players, they get +10 per player who
 * beat them (so being beaten by 2 players is +20, by 3 is +30, etc.).
 */
export function endRound(gs) {
  const hFinal = gs.humanCards.map(c => ({ ...c, faceUp: true }));
  const aiFinals = gs.aiHands.map(hand => hand.map(c => ({ ...c, faceUp: true })));
  let roundScoreHuman = calcHandScore(hFinal);
  let roundScoreAIs = aiFinals.map(h => calcHandScore(h));

  // Curt Rule: knocker gets +10 for every other player who beat their score
  const knocker = gs.lastRoundInitiator; // 0=human, 1+=(AI index+1)
  let curtRule = null;
  if (knocker >= 0) {
    const allScores = [roundScoreHuman, ...roundScoreAIs];
    const knockerScore = allScores[knocker];
    const beatCount = allScores.filter((s, i) => i !== knocker && s < knockerScore).length;
    if (beatCount > 0) {
      const penalty = beatCount * 10;
      if (knocker === 0) roundScoreHuman += penalty;
      else roundScoreAIs[knocker - 1] += penalty;
      curtRule = { player: knocker, count: beatCount, penalty };
    }
  }

  return {
    ...gs,
    humanCards: hFinal,
    aiHands: aiFinals,
    drawnCard: null,
    drawnFrom: null,
    turnStep: 'draw',
    phase: 'roundReveal', // cards flip first; modal shows after delay
    roundScoreHuman,
    roundScoreAIs,
    curtRule,
    message: 'Round over!',
  };
}

/** Advances the turn, detecting hand-completion (knock) and the last-round countdown. */
export function concludeTurn(gs, actingPlayer) {
  const complete = actingPlayer === 0
    ? isHandComplete(gs.humanCards)
    : isHandComplete(gs.aiHands[actingPlayer - 1]);

  const base = { ...gs, drawnCard: null, drawnFrom: null };

  if (complete && !gs.lastRound) {
    const finalTurnsLeft = gs.numAI; // every other player gets one more turn
    return {
      ...base,
      lastRound: true,
      lastRoundInitiator: actingPlayer,
      finalTurnsLeft,
      currentPlayer: nextPlayer(actingPlayer, gs.numAI),
      turnStep: 'draw',
    };
  }

  if (gs.lastRound) {
    const turnsLeft = gs.finalTurnsLeft - 1;
    if (turnsLeft <= 0) return endRound({ ...base, finalTurnsLeft: 0 });
    return {
      ...base,
      finalTurnsLeft: turnsLeft,
      currentPlayer: nextPlayer(actingPlayer, gs.numAI),
      turnStep: 'draw',
    };
  }

  return {
    ...base,
    currentPlayer: nextPlayer(actingPlayer, gs.numAI),
    turnStep: 'draw',
  };
}

/** Builds the initial local game state for a new vs-AI game. */
export function buildGameState(config) {
  const { numAI, difficulty, totalRounds } = config;
  const round = initRound(numAI, difficulty);
  return {
    ...round,
    phase: 'setup',
    turnStep: 'draw',
    drawnCard: null,
    drawnFrom: null,
    currentPlayer: 0,
    startingPlayer: 0,
    setupFlipsLeft: 2,
    lastRound: false,
    lastRoundInitiator: -1,
    finalTurnsLeft: 0,
    humanScores: [],
    aiScores: Array.from({ length: numAI }, () => []),
    roundScoreHuman: 0,
    roundScoreAIs: Array(numAI).fill(0),
    round: 1,
    totalRounds,
    numAI,
    difficulty,
    message: 'Tap 2 of your cards to peek at them',
  };
}

// ── TURN-FLOW STATE MACHINE — MULTIPLAYER MODE (uid-keyed) ───────────────────

export function nextPlayerUid(players, currentUid) {
  const idx = players.findIndex(p => p.uid === currentUid);
  return players[(idx + 1) % players.length].uid;
}

/**
 * Flips every hand face-up, scores the round, and applies the Curt Rule:
 * if the knocker is beaten by other players, they get +10 per player who
 * beat them (so being beaten by 2 players is +20, by 3 is +30, etc.).
 */
export function endRoundGs(gs, players) {
  const hands = {};
  for (const p of players) hands[p.uid] = gs.hands[p.uid].map(c => ({ ...c, faceUp: true }));
  const roundScores = {};
  for (const p of players) roundScores[p.uid] = calcHandScore(hands[p.uid]);

  const knockerUid = gs.lastRoundInitiatorUid;
  let curtRule = null;
  if (knockerUid) {
    const knockerScore = roundScores[knockerUid];
    const beatCount = players.filter(p => p.uid !== knockerUid && roundScores[p.uid] < knockerScore).length;
    if (beatCount > 0) {
      const penalty = beatCount * 10;
      roundScores[knockerUid] += penalty;
      curtRule = { uid: knockerUid, count: beatCount, penalty };
    }
  }

  return { ...gs, hands, drawnCard: null, drawnFrom: null, turnStep: 'draw', phase: 'roundReveal', roundScores, curtRule };
}

/** Advances the turn, detecting hand-completion (knock) and the last-round countdown. */
export function concludeTurnUid(gs, actingUid, players, handComplete) {
  if (handComplete && !gs.lastRound) {
    return {
      ...gs,
      lastRound: true, lastRoundInitiatorUid: actingUid,
      finalTurnsLeft: players.length - 1,
      currentPlayerUid: nextPlayerUid(players, actingUid),
      turnStep: 'draw', drawnCard: null, drawnFrom: null,
    };
  }
  if (gs.lastRound && actingUid !== gs.lastRoundInitiatorUid) {
    const turnsLeft = gs.finalTurnsLeft - 1;
    if (turnsLeft <= 0) return endRoundGs({ ...gs, finalTurnsLeft: 0 }, players);
    return {
      ...gs, finalTurnsLeft: turnsLeft,
      currentPlayerUid: nextPlayerUid(players, actingUid),
      turnStep: 'draw', drawnCard: null, drawnFrom: null,
    };
  }
  return { ...gs, currentPlayerUid: nextPlayerUid(players, actingUid), turnStep: 'draw', drawnCard: null, drawnFrom: null };
}
