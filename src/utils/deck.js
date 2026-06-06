/**
 * deck.js — Generic playing card deck utilities.
 *
 * These functions are game-agnostic and can be imported by any card game
 * in this project. Golf-specific logic lives in games/golf/utils/gameLogic.js.
 */

export const SUITS  = ['♠', '♥', '♦', '♣'];
export const VALUES = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

/**
 * Creates and shuffles one or more standard 52-card decks.
 *
 * @param {number} numDecks - Number of decks to combine (default: 1)
 * @returns {{ suit: string, value: string }[]}
 */
export function createShuffledDeck(numDecks = 1) {
  const deck = [];
  for (let d = 0; d < numDecks; d++) {
    for (const suit of SUITS) {
      for (const value of VALUES) {
        deck.push({ suit, value });
      }
    }
  }
  // Fisher-Yates shuffle
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

/**
 * Returns the Golf scoring value for a card.
 * Pairs in the same column cancel each other out (handled in calcHandScore).
 *
 * @param {string} value - Card value (e.g. 'A', '10', 'Q')
 * @returns {number}
 */
export function cardScore(value) {
  if (value === 'Q') return 13;
  if (value === 'K') return 10;
  if (value === 'A') return 1;
  if (value === 'J') return 10;
  return parseInt(value, 10);
}

/**
 * Calculates the Golf score for a full 6-card hand (3 columns × 2 rows).
 * Matching pairs in the same column score 0 for that column.
 *
 * @param {{ value: string, faceUp: boolean }[]} cards - Array of 6 cards, row-major order
 * @returns {number}
 */
export function calcHandScore(cards) {
  let score = 0;
  for (let col = 0; col < 3; col++) {
    const top = cards[col];
    const bot = cards[col + 3];
    if (top.value === bot.value) continue; // matching pair → no points
    score += cardScore(top.value);
    score += cardScore(bot.value);
  }
  return score;
}

/**
 * Returns true when every card in the hand is face-up (round is over for this player).
 *
 * @param {{ faceUp: boolean }[]} cards
 * @returns {boolean}
 */
export function isHandComplete(cards) {
  return cards.every(c => c.faceUp);
}
