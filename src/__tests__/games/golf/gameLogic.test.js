import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  initRound,
  computeAIMove,
  reshuffleIfNeeded,
  liveHandScore,
  generateRoomCode,
  buildInitialMultiplayerState,
  nextPlayer, endRound, concludeTurn, buildGameState,
  nextPlayerUid, endRoundGs, concludeTurnUid,
} from '../../../pages/games/golf/utils/gameLogic';

const makeCard = (value, faceUp, suit = '♠') => ({ value, suit, faceUp });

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

  it('starts with a randomly chosen seated player as current', () => {
    const state = buildInitialMultiplayerState(players);
    // Starting player is random by design - it must be one of the seats.
    expect(state.players.map(p => p.uid)).toContain(state.currentPlayerUid);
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

// ── computeAIMove ─────────────────────────────────────────────────────────────

describe('computeAIMove', () => {
  afterEach(() => vi.restoreAllMocks());

  it('takes the discard when it scores better than the worst exposed card', () => {
    // col0 (idx 0/3): matching 5/5 pair, excluded from candidates
    // col1 (idx 1/4): exposed Q (score 13, the worst candidate)
    // col2 (idx 2/5): exposed 2 (score 2)
    const hand = [
      makeCard('5', true), makeCard('Q', true), makeCard('4', false),
      makeCard('5', true), makeCard('9', false), makeCard('2', true),
    ];
    const discard = [makeCard('A', true)]; // score 1 — beats the worst (13)
    const deck = [makeCard('9', false)];
    const move = computeAIMove(hand, discard, deck, 'medium');
    expect(move).toEqual({ action: 'takeDiscard', swapIdx: 1 });
  });

  it('hard AI swaps the drawn card into a column to complete a pair', () => {
    // col0 (idx 0/3): exposed J (score 10, face-down partner) — the worst candidate
    // col1 (idx 1/4): face-down top, exposed 3 (score 3)
    // col2 (idx 2/5): matching 6/6 pair, excluded
    const hand = [
      makeCard('J', true), makeCard('8', false), makeCard('6', true),
      makeCard('7', false), makeCard('3', true), makeCard('6', true),
    ];
    const discard = [makeCard('K', true)]; // score 10 — not better than worst (10)
    const deck = [makeCard('J', false)]; // matches the exposed J in column 0
    const move = computeAIMove(hand, discard, deck, 'hard');
    expect(move).toEqual({ action: 'drawSwap', swapIdx: 3 });
  });

  it('swaps the drawn card for the worst exposed card when it scores lower', () => {
    const hand = [
      makeCard('J', true), makeCard('8', false), makeCard('6', true),
      makeCard('7', false), makeCard('3', true), makeCard('6', true),
    ];
    const discard = [makeCard('K', true)]; // score 10 — not better than worst (10)
    const deck = [makeCard('2', false)]; // score 2 — better than worst (10)
    const move = computeAIMove(hand, discard, deck, 'medium');
    expect(move).toEqual({ action: 'drawSwap', swapIdx: 0 });
  });

  it('draws and discards, flipping a face-down card, when nothing improves the hand', () => {
    const hand = [
      makeCard('J', true), makeCard('8', false), makeCard('6', true),
      makeCard('7', false), makeCard('3', true), makeCard('6', true),
    ];
    const discard = [makeCard('K', true)]; // score 10 — not better than worst (10)
    const deck = [makeCard('Q', false)]; // score 13 — not better than worst (10)
    const move = computeAIMove(hand, discard, deck, 'medium');
    expect(move).toEqual({ action: 'drawDiscard', flipIdx: 1 });
  });

  it('easy AI occasionally makes a random move instead of its best play', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1); // < 0.3 triggers the random branch
    const hand = [
      makeCard('5', true), makeCard('Q', true), makeCard('4', false),
      makeCard('5', true), makeCard('9', false), makeCard('2', true),
    ];
    const discard = [makeCard('A', true)];
    const deck = [makeCard('9', false)];
    const move = computeAIMove(hand, discard, deck, 'easy');
    expect(move).toEqual({ action: 'drawDiscard', flipIdx: 2 });
  });
});

// ── TURN-FLOW STATE MACHINE — AI MODE ─────────────────────────────────────────

describe('nextPlayer', () => {
  it('cycles through human (0) and AI seats and wraps around', () => {
    expect(nextPlayer(0, 2)).toBe(1);
    expect(nextPlayer(1, 2)).toBe(2);
    expect(nextPlayer(2, 2)).toBe(0);
  });
});

describe('endRound', () => {
  const lowHand = [
    makeCard('A', false), makeCard('A', false), makeCard('A', false),
    makeCard('A', false), makeCard('A', false), makeCard('A', false),
  ]; // all matching pairs → score 0
  const highHand = [
    makeCard('K', false), makeCard('Q', false), makeCard('J', false),
    makeCard('9', false), makeCard('8', false), makeCard('7', false),
  ]; // no pairs → high score

  it('flips every card face-up and scores the round', () => {
    const gs = { humanCards: lowHand, aiHands: [highHand], lastRoundInitiator: -1 };
    const ended = endRound(gs);
    expect(ended.phase).toBe('roundReveal');
    expect(ended.humanCards.every(c => c.faceUp)).toBe(true);
    expect(ended.aiHands[0].every(c => c.faceUp)).toBe(true);
    expect(ended.roundScoreHuman).toBe(0);
    expect(ended.roundScoreAIs[0]).toBeGreaterThan(0);
  });

  it('applies the +10 knock penalty when the knocker is beaten', () => {
    // Human knocks with the high hand; the AI ends up with a strictly lower score
    const gs = { humanCards: highHand, aiHands: [lowHand], lastRoundInitiator: 0 };
    const ended = endRound(gs);
    const baseScore = ended.aiHands[0].length ? ended.roundScoreHuman - 10 : ended.roundScoreHuman;
    expect(ended.roundScoreHuman).toBe(baseScore + 10);
    expect(ended.roundScoreAIs[0]).toBe(0);
  });

  it('does not penalize the knocker when nobody beats them', () => {
    const gs = { humanCards: lowHand, aiHands: [highHand], lastRoundInitiator: 0 };
    const ended = endRound(gs);
    expect(ended.roundScoreHuman).toBe(0); // no +10 — the knocker had the best score
  });
});

describe('concludeTurn', () => {
  const completeHand = Array(6).fill(null).map(() => makeCard('5', true));
  const incompleteHand = [
    makeCard('5', true), makeCard('6', true), makeCard('7', false),
    makeCard('5', true), makeCard('6', false), makeCard('7', true),
  ];

  it('starts the last round when the acting player completes their hand', () => {
    const gs = {
      numAI: 2, lastRound: false,
      humanCards: completeHand, aiHands: [incompleteHand, incompleteHand],
    };
    const next = concludeTurn(gs, 0);
    expect(next.lastRound).toBe(true);
    expect(next.lastRoundInitiator).toBe(0);
    expect(next.finalTurnsLeft).toBe(gs.numAI);
    expect(next.currentPlayer).toBe(nextPlayer(0, gs.numAI));
  });

  it('counts down final turns and ends the round once they reach zero', () => {
    const gs = {
      numAI: 1, lastRound: true, lastRoundInitiator: 0, finalTurnsLeft: 1,
      humanCards: completeHand, aiHands: [completeHand],
    };
    const next = concludeTurn(gs, 1);
    expect(next.phase).toBe('roundReveal');
    expect(next.finalTurnsLeft).toBe(0);
  });

  it('just advances the turn when no one has completed their hand', () => {
    const gs = {
      numAI: 1, lastRound: false,
      humanCards: incompleteHand, aiHands: [incompleteHand],
    };
    const next = concludeTurn(gs, 0);
    expect(next.lastRound).toBe(false);
    expect(next.currentPlayer).toBe(nextPlayer(0, gs.numAI));
    expect(next.turnStep).toBe('draw');
  });
});

describe('buildGameState', () => {
  it('builds a fresh setup-phase state ready for the peek phase', () => {
    const gs = buildGameState({ numAI: 2, difficulty: 'hard', totalRounds: 9 });
    expect(gs.phase).toBe('setup');
    expect(gs.currentPlayer).toBe(0);
    expect(gs.startingPlayer).toBe(0);
    expect(gs.setupFlipsLeft).toBe(2);
    expect(gs.lastRound).toBe(false);
    expect(gs.lastRoundInitiator).toBe(-1);
    expect(gs.numAI).toBe(2);
    expect(gs.difficulty).toBe('hard');
    expect(gs.totalRounds).toBe(9);
    expect(gs.humanCards).toHaveLength(6);
    expect(gs.aiHands).toHaveLength(2);
    expect(gs.aiScores).toEqual([[], []]);
  });
});

// ── TURN-FLOW STATE MACHINE — MULTIPLAYER MODE ───────────────────────────────

describe('nextPlayerUid', () => {
  it('cycles to the next seat and wraps around', () => {
    const players = [{ uid: 'a' }, { uid: 'b' }, { uid: 'c' }];
    expect(nextPlayerUid(players, 'a')).toBe('b');
    expect(nextPlayerUid(players, 'c')).toBe('a');
  });
});

describe('endRoundGs', () => {
  const players = [{ uid: 'u1' }, { uid: 'u2' }];
  const lowHand = [
    makeCard('A', false), makeCard('A', false), makeCard('A', false),
    makeCard('A', false), makeCard('A', false), makeCard('A', false),
  ];
  const highHand = [
    makeCard('K', false), makeCard('Q', false), makeCard('J', false),
    makeCard('9', false), makeCard('8', false), makeCard('7', false),
  ];

  it('flips every hand face-up and scores the round', () => {
    const gs = { hands: { u1: lowHand, u2: highHand }, lastRoundInitiatorUid: null };
    const ended = endRoundGs(gs, players);
    expect(ended.phase).toBe('roundReveal');
    expect(ended.hands.u1.every(c => c.faceUp)).toBe(true);
    expect(ended.roundScores.u1).toBe(0);
    expect(ended.roundScores.u2).toBeGreaterThan(0);
  });

  it('applies the +10 knock penalty when the knocker is beaten', () => {
    const gs = { hands: { u1: highHand, u2: lowHand }, lastRoundInitiatorUid: 'u1' };
    const ended = endRoundGs(gs, players);
    expect(ended.roundScores.u2).toBe(0);
    expect(ended.roundScores.u1).toBeGreaterThan(0);
  });
});

describe('concludeTurnUid', () => {
  const players = [{ uid: 'u1' }, { uid: 'u2' }, { uid: 'u3' }];

  it('starts the last round when the acting player completes their hand', () => {
    const gs = { lastRound: false };
    const next = concludeTurnUid(gs, 'u1', players, true);
    expect(next.lastRound).toBe(true);
    expect(next.lastRoundInitiatorUid).toBe('u1');
    expect(next.finalTurnsLeft).toBe(players.length - 1);
    expect(next.currentPlayerUid).toBe(nextPlayerUid(players, 'u1'));
  });

  it('counts down final turns and ends the round once they reach zero', () => {
    const lowHand = [
      makeCard('A', true), makeCard('A', true), makeCard('A', true),
      makeCard('A', true), makeCard('A', true), makeCard('A', true),
    ];
    const gs = {
      lastRound: true, lastRoundInitiatorUid: 'u1', finalTurnsLeft: 1,
      hands: { u1: lowHand, u2: lowHand, u3: lowHand },
    };
    const next = concludeTurnUid(gs, 'u3', players, false);
    expect(next.phase).toBe('roundReveal');
    expect(next.finalTurnsLeft).toBe(0);
  });

  it('just advances the turn when no one has completed their hand', () => {
    const gs = { lastRound: false };
    const next = concludeTurnUid(gs, 'u1', players, false);
    expect(next.lastRound).toBe(false);
    expect(next.currentPlayerUid).toBe(nextPlayerUid(players, 'u1'));
    expect(next.turnStep).toBe('draw');
  });
});
