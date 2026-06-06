import { describe, it, expect } from 'vitest';
import {
  initRound,
  reshuffleIfNeeded,
  liveHandScore,
  generateRoomCode,
  buildInitialMultiplayerState,
} from '../../../pages/games/golf/utils/gameLogic';

// ── initRound ────────────────────────────────────────────────────────────────

describe('initRound', () => {
  it('deals 6 cards to the human and 6 to each AI', () => {
    const { humanCards, aiHands } = initRound(2);
    expect(humanCards).toHaveLength(6);
    expect(aiHands).toHaveLength(2);
    expect(aiHands[0]).toHaveLength(6);
  });

  it('all human cards start face-down', () => {
    const { humanCards } = initRound(1);
    expect(humanCards.every(c => !c.faceUp)).toBe(true);
  });

  it('each AI hand has exactly 2 cards revealed', () => {
    const { aiHands } = initRound(3);
    for (const hand of aiHands) {
      expect(hand.filter(c => c.faceUp)).toHaveLength(2);
    }
  });

  it('leaves a discard pile with exactly one card', () => {
    const { discard } = initRound(1);
    expect(discard).toHaveLength(1);
  });
});

// ── reshuffleIfNeeded ─────────────────────────────────────────────────────────

describe('reshuffleIfNeeded', () => {
  it('returns the same state when the deck is not empty', () => {
    const deck = [{ value: 'A', suit: '♠' }];
    const discard = [{ value: '2', suit: '♥' }];
    const result = reshuffleIfNeeded(deck, discard);
    expect(result.deck).toHaveLength(1);
    expect(result.discard).toHaveLength(1);
  });

  it('recycles the discard pile into a new deck when deck is empty', () => {
    const deck = [];
    const discard = [
      { value: '2', suit: '♥', faceUp: true },
      { value: '3', suit: '♣', faceUp: true },
      { value: 'A', suit: '♠', faceUp: true }, // this stays on top of discard
    ];
    const { deck: newDeck, discard: newDiscard } = reshuffleIfNeeded(deck, discard);
    expect(newDeck).toHaveLength(2);
    expect(newDiscard).toHaveLength(1);
    expect(newDiscard[0].value).toBe('A'); // top card preserved
    // Recycled cards should be face-down
    expect(newDeck.every(c => !c.faceUp)).toBe(true);
  });
});

// ── liveHandScore ─────────────────────────────────────────────────────────────

describe('liveHandScore', () => {
  const makeCard = (value, faceUp) => ({ value, suit: '♠', faceUp });

  it('counts only face-up cards', () => {
    const cards = [
      makeCard('A', true), makeCard('2', false), makeCard('3', false),
      makeCard('4', false), makeCard('5', false), makeCard('6', false),
    ];
    expect(liveHandScore(cards)).toBe(1); // only the Ace
  });

  it('cancels face-up pairs in the same column', () => {
    const cards = [
      makeCard('5', true), makeCard('2', true), makeCard('3', false),
      makeCard('5', true), makeCard('K', true), makeCard('6', false),
    ];
    // col 0: 5/5 both up → 0. col 1: 2/K both up, no match → 2+10=12.
    expect(liveHandScore(cards)).toBe(12);
  });

  it('returns 0 for a fully face-down hand', () => {
    const cards = Array(6).fill(null).map(() => makeCard('Q', false));
    expect(liveHandScore(cards)).toBe(0);
  });
});

// ── generateRoomCode ──────────────────────────────────────────────────────────

describe('generateRoomCode', () => {
  it('generates a 6-character code', () => {
    expect(generateRoomCode()).toHaveLength(6);
  });

  it('uses only uppercase alphanumeric characters (no 0/O/1/I)', () => {
    for (let i = 0; i < 20; i++) {
      expect(generateRoomCode()).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    }
  });
});

// ── buildInitialMultiplayerState ──────────────────────────────────────────────

describe('buildInitialMultiplayerState', () => {
  const players = [
    { uid: 'u1', name: 'Alice' },
    { uid: 'u2', name: 'Bob' },
  ];

  it('sets phase to setup', () => {
    const state = buildInitialMultiplayerState(players);
    expect(state.phase).toBe('setup');
  });

  it('deals 6 cards to each player', () => {
    const state = buildInitialMultiplayerState(players);
    expect(state.hands['u1']).toHaveLength(6);
    expect(state.hands['u2']).toHaveLength(6);
  });

  it('initializes scores to empty arrays', () => {
    const state = buildInitialMultiplayerState(players);
    expect(state.scores['u1']).toEqual([]);
    expect(state.scores['u2']).toEqual([]);
  });

  it('sets the first player as current', () => {
    const state = buildInitialMultiplayerState(players);
    expect(state.currentPlayerUid).toBe('u1');
  });

  it('respects totalRounds option', () => {
    const state = buildInitialMultiplayerState(players, { totalRounds: 18 });
    expect(state.totalRounds).toBe(18);
  });

  it('includes AI players with 2 cards pre-revealed', () => {
    const state = buildInitialMultiplayerState([{ uid: 'u1', name: 'Alice' }], { numAI: 1 });
    const aiUid = 'ai_0';
    expect(state.players.find(p => p.uid === aiUid)).toBeTruthy();
    expect(state.hands[aiUid].filter(c => c.faceUp)).toHaveLength(2);
  });
});
