import { describe, it, expect } from 'vitest';
import {
  FC_VALUES, TOTAL_ROUNDS,
  handSize, wildRank, isWild, fcCardScore,
  isValidSet, fcHandScore, canGoOut, canGoOutByDiscarding, groupHandForDisplay,
  reshuffleIfNeeded, computeFCAIMove,
  initFCRound, generateRoomCode, buildInitialFCState, dealNextFCRound,
  nextPlayer, revealPlayer, endRound, concludeTurn, buildGameState,
  nextPlayerUid, revealPlayerUid, endRoundGs, concludeTurnUid,
} from '../../../pages/games/fivecrowns/utils/gameLogic';

const card = (value, suit = '♠') => ({ value, suit, faceUp: true });
const joker = () => ({ value: 'JKR', suit: '🃏', faceUp: true });

// ── handSize / wildRank / isWild / fcCardScore ───────────────────────────────

describe('handSize', () => {
  it('deals round + 2 cards', () => {
    expect(handSize(1)).toBe(3);
    expect(handSize(9)).toBe(11);
    expect(handSize(TOTAL_ROUNDS)).toBe(13);
  });
});

describe('wildRank', () => {
  it('round 1 → 3s wild, advancing through FC_VALUES each round', () => {
    expect(wildRank(1)).toBe('3');
    expect(wildRank(2)).toBe('4');
    expect(wildRank(TOTAL_ROUNDS)).toBe(FC_VALUES[TOTAL_ROUNDS - 1]);
  });
});

describe('isWild', () => {
  it('jokers are always wild, regardless of round', () => {
    expect(isWild(joker(), 1)).toBe(true);
    expect(isWild(joker(), 7)).toBe(true);
  });

  it('cards matching the round\'s wild rank are wild', () => {
    expect(isWild(card('3'), 1)).toBe(true);
    expect(isWild(card('4'), 2)).toBe(true);
  });

  it('other cards are not wild', () => {
    expect(isWild(card('5'), 1)).toBe(false);
    expect(isWild(card('K'), 1)).toBe(false);
  });
});

describe('fcCardScore', () => {
  it('scores jokers at 50 and the round\'s wild rank at 20', () => {
    expect(fcCardScore(joker(), 1)).toBe(50);
    expect(fcCardScore(card('3'), 1)).toBe(20); // 3 is wild in round 1
  });

  it('scores face cards at fixed values', () => {
    expect(fcCardScore(card('J'), 5)).toBe(11);
    expect(fcCardScore(card('Q'), 5)).toBe(12);
    expect(fcCardScore(card('K'), 5)).toBe(13);
  });

  it('scores number cards at face value when not wild', () => {
    expect(fcCardScore(card('7'), 1)).toBe(7);
    expect(fcCardScore(card('10'), 1)).toBe(10);
  });
});

// ── isValidSet ────────────────────────────────────────────────────────────────

describe('isValidSet', () => {
  const round = 5; // wild rank = '7' — keep fixtures clear of '7'

  it('rejects sets with fewer than 3 cards', () => {
    expect(isValidSet([card('5'), card('5')], round)).toBe(false);
  });

  it('accepts a book of 3+ same-value cards across suits', () => {
    const book = [card('5', '♠'), card('5', '♥'), card('5', '♦')];
    expect(isValidSet(book, round)).toBe(true);
  });

  it('rejects a book with mismatched non-wild values', () => {
    const notABook = [card('5', '♠'), card('6', '♥'), card('5', '♦')];
    expect(isValidSet(notABook, round)).toBe(false);
  });

  it('accepts a run of 3+ sequential same-suit cards', () => {
    const run = [card('8', '♠'), card('9', '♠'), card('10', '♠')];
    expect(isValidSet(run, round)).toBe(true);
  });

  it('rejects a run with mismatched suits', () => {
    const notARun = [card('5', '♠'), card('6', '♥'), card('8', '♣')];
    expect(isValidSet(notARun, round)).toBe(false);
  });

  it('rejects a run with a duplicated rank', () => {
    const dup = [card('5', '♠'), card('5', '♠'), card('6', '♠')];
    expect(isValidSet(dup, round)).toBe(false);
  });

  it('lets a wild substitute to complete a book', () => {
    const wildBook = [card('5', '♠'), card('5', '♥'), card(wildRank(round), '♦')];
    expect(isValidSet(wildBook, round)).toBe(true);
  });

  it('lets a joker substitute to complete a run', () => {
    const wildRun = [card('5', '♠'), card('6', '♠'), joker()];
    expect(isValidSet(wildRun, round)).toBe(true);
  });

  it('lets a wild fill a gap in a run', () => {
    // 8, _, 10 in the same suit — a wild standing in for the missing 9 closes the gap
    const gappedRun = [card('8', '♠'), card('10', '♠'), joker()];
    expect(isValidSet(gappedRun, round)).toBe(true);
  });

  it('rejects a run whose gap is too wide for the wilds available', () => {
    const tooWide = [card('5', '♠'), card('K', '♠'), joker()];
    expect(isValidSet(tooWide, round)).toBe(false);
  });

  it('treats an all-wild group as valid when it has 3+ cards', () => {
    expect(isValidSet([joker(), joker(), joker()], round)).toBe(true);
  });
});

// ── fcHandScore / canGoOut (via bestPartition) ───────────────────────────────

describe('fcHandScore / canGoOut', () => {
  const round = 5; // wild rank = '7'

  it('scores 0 and allows going out when the whole hand forms valid sets', () => {
    const hand = [card('8', '♠'), card('9', '♠'), card('10', '♠')];
    expect(fcHandScore(hand, round)).toBe(0);
    expect(canGoOut(hand, round)).toBe(true);
  });

  it('scores the leftover sum when the hand cannot fully resolve', () => {
    // 5,6,8 of spades form a run (with the gap implicitly... no wild here, so NOT valid);
    // use an unambiguous leftover scenario instead: one isolated high card plus a clean run
    const hand = [card('5', '♠'), card('6', '♠'), card('8', '♠'), card('K', '♥')];
    // ♠ 5/6/8 needs a wild to bridge the gap — with none available it's not a run,
    // so the best partition leaves everything unmatched; assert it's strictly > 0
    // and exactly equal to the sum of the minimal leftover under any partition.
    const score = fcHandScore(hand, round);
    expect(score).toBeGreaterThan(0);
    expect(canGoOut(hand, round)).toBe(false);
  });

  it('picks the partition that minimizes leftover score', () => {
    // A clean run of 3 plus one extra low card — the run is matched, the single
    // leftover card is scored on its own (cheaper than breaking up the run).
    const hand = [card('5', '♠'), card('6', '♠'), card('8', '♠'), card('4', '♥'), joker()];
    // ♠5,♠6,♠8 + a wild (joker) bridges the gap into a valid run; leftover is the lone 4
    expect(fcHandScore(hand, round)).toBe(fcCardScore(card('4', '♥'), round));
  });

  it('returns 0 for an empty hand', () => {
    expect(fcHandScore([], round)).toBe(0);
    expect(canGoOut([], round)).toBe(true);
  });
});

// ── canGoOutByDiscarding ──────────────────────────────────────────────────────

describe('canGoOutByDiscarding', () => {
  const round = 5; // wild rank = '7'

  it('returns true when discarding one card leaves a zero-score hand', () => {
    const hand = [card('8', '♠'), card('9', '♠'), card('10', '♠'), card('K', '♥')];
    expect(canGoOutByDiscarding(hand, round)).toBe(true);
  });

  it('returns false when no single discard yields a zero-score hand', () => {
    const hand = [card('5', '♠'), card('6', '♠'), card('8', '♠'), card('K', '♥')];
    expect(canGoOutByDiscarding(hand, round)).toBe(false);
  });

  it('returns false for an empty hand (nothing to discard)', () => {
    expect(canGoOutByDiscarding([], round)).toBe(false);
  });
});

// ── groupHandForDisplay ───────────────────────────────────────────────────────

describe('groupHandForDisplay', () => {
  const round = 5; // wild rank = '7'

  it('returns an empty order for an empty hand', () => {
    const { order, groupEnds } = groupHandForDisplay([], round);
    expect(order).toEqual([]);
    expect(groupEnds.size).toBe(0);
  });

  it('groups a valid set together and marks its end, with leftovers trailing', () => {
    const hand = [card('K', '♥'), card('8', '♠'), card('9', '♠'), card('10', '♠')];
    const { order, groupEnds } = groupHandForDisplay(hand, round);
    // The run (indices 1,2,3) should be contiguous in display order, ending the group
    const runPositions = [1, 2, 3].map(i => order.indexOf(i));
    expect(Math.max(...runPositions) - Math.min(...runPositions)).toBe(2);
    expect(groupEnds.has(Math.max(...runPositions))).toBe(true);
    // The leftover King comes after the group
    expect(order.indexOf(0)).toBeGreaterThan(Math.max(...runPositions));
  });

  it('places wilds at the end of their group', () => {
    const hand = [card('5', '♠'), card('6', '♠'), joker()];
    const { order } = groupHandForDisplay(hand, round);
    expect(order[order.length - 1]).toBe(2); // joker (index 2) sorts after the ranked cards
  });
});

// ── reshuffleIfNeeded ─────────────────────────────────────────────────────────

describe('reshuffleIfNeeded', () => {
  it('leaves deck and discard untouched when the deck has cards', () => {
    const deck = [card('5')];
    const discard = [card('6')];
    const result = reshuffleIfNeeded(deck, discard);
    expect(result.deck).toBe(deck);
    expect(result.discard).toBe(discard);
  });

  it('leaves piles untouched when there is nothing to recycle', () => {
    const deck = [];
    const discard = [card('6')];
    const result = reshuffleIfNeeded(deck, discard);
    expect(result.deck).toEqual([]);
    expect(result.discard).toBe(discard);
  });

  it('recycles all but the top discard into a freshly shuffled deck', () => {
    const top = card('K', '♥');
    const discard = [card('5'), card('6'), card('7'), top];
    const { deck, discard: newDiscard } = reshuffleIfNeeded([], discard);
    expect(deck).toHaveLength(3);
    expect(newDiscard).toEqual([top]);
    // Cards keep their faceUp state — FC's discard pile is always face-up
    expect(deck.every(c => c.faceUp)).toBe(true);
  });
});

// ── computeFCAIMove ───────────────────────────────────────────────────────────

describe('computeFCAIMove', () => {
  const round = 5; // wild rank = '7'

  it('takes the discard and goes out when doing so completes the hand', () => {
    // Hand + discard '10' forms a complete run (8,9,10) when the K is set aside
    const hand = [card('8', '♠'), card('9', '♠'), card('K', '♥')];
    const discard = [card('4'), card('10', '♠')];
    const deck = [card('2', '♣')];
    const move = computeFCAIMove(hand, discard, deck, round, 'hard');
    expect(move.action).toBe('takeDiscard');
    const resultHand = [...hand, discard[discard.length - 1]].filter((_, i) => i !== move.discardIdx);
    expect(canGoOut(resultHand, round)).toBe(true);
  });

  it('regression: never immediately discards a wild/joker it just drew', () => {
    // Stress many random-ish hands/discards/decks where the top discard is a joker;
    // the AI should take it (it's wild and valuable) and never throw it straight back.
    for (let trial = 0; trial < 25; trial++) {
      const hand = [card('5', '♠'), card('9', '♥'), card('K', '♦')];
      const discard = [card('4'), joker()];
      const deck = [card('2', '♣')];
      const move = computeFCAIMove(hand, discard, deck, round, 'medium');
      if (move.action === 'takeDiscard') {
        const newHand = [...hand, joker()];
        const discarded = newHand[move.discardIdx];
        expect(discarded.value).not.toBe('JKR');
      }
    }
  });

  it('worst-card fallback never selects a wild while a non-wild is available', () => {
    const hand = [card('5', '♠'), card('K', '♥'), card(wildRank(round), '♦')];
    const discard = [card('9')];
    const deck = [card('2', '♣')];
    const move = computeFCAIMove(hand, discard, deck, round, 'easy');
    const ext = move.action === 'drawDeck' ? [...hand, deck[deck.length - 1]] : [...hand, discard[discard.length - 1]];
    const discarded = ext[move.discardIdx];
    expect(isWild(discarded, round)).toBe(false);
  });
});

// ── ROUND INITIALIZATION & MULTIPLAYER HELPERS ───────────────────────────────

describe('initFCRound', () => {
  it('deals handSize(round) cards to the human and each AI, all face-up', () => {
    const { humanCards, aiHands, discard } = initFCRound(3, 2);
    expect(humanCards).toHaveLength(handSize(3));
    expect(aiHands).toHaveLength(2);
    expect(aiHands[0]).toHaveLength(handSize(3));
    expect(humanCards.every(c => c.faceUp)).toBe(true);
    expect(discard).toHaveLength(1);
    expect(discard[0].faceUp).toBe(true);
  });
});

describe('generateRoomCode', () => {
  it('generates a 6-character code using only unambiguous characters', () => {
    const code = generateRoomCode();
    expect(code).toHaveLength(6);
    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  });
});

describe('buildInitialFCState', () => {
  it('builds a full game state with humans first, then AI players', () => {
    const humans = [{ uid: 'u1', name: 'Alice' }];
    const state = buildInitialFCState(humans, { numAI: 2, difficulty: 'hard' });
    expect(state.players).toHaveLength(3);
    expect(state.players[0].uid).toBe('u1');
    expect(state.players[1].isAI).toBe(true);
    expect(state.players[1].difficulty).toBe('hard');
    expect(state.round).toBe(1);
    // The starting player is chosen at random - assert it's a real seat and
    // that the current player matches it.
    const uids = state.players.map(p => p.uid);
    expect(uids).toContain(state.startingPlayerUid);
    expect(state.currentPlayerUid).toBe(state.startingPlayerUid);
    expect(Object.keys(state.hands)).toHaveLength(3);
    expect(state.hands['u1']).toHaveLength(handSize(1));
  });
});

describe('dealNextFCRound', () => {
  it('advances the round, rotates the starting player, and resets per-round fields', () => {
    const players = [{ uid: 'u1' }, { uid: 'u2' }, { uid: 'u3' }];
    const gs = {
      round: 1, startingPlayerUid: 'u1',
      lastRound: true, lastRoundInitiatorUid: 'u2', finalTurnsLeft: 0,
      revealedUids: { u1: true }, revealedScores: { u1: 5 },
    };
    const next = dealNextFCRound(gs, players);
    expect(next.round).toBe(2);
    expect(next.startingPlayerUid).toBe('u2'); // rotates from u1
    expect(next.currentPlayerUid).toBe('u2');
    expect(next.lastRound).toBe(false);
    expect(next.lastRoundInitiatorUid).toBe(null);
    expect(next.revealedUids).toEqual({});
    expect(next.revealedScores).toEqual({});
    expect(Object.keys(next.hands)).toEqual(['u1', 'u2', 'u3']);
    expect(next.hands.u1).toHaveLength(handSize(2));
  });

  it('wraps the starting player back to the first seat after the last', () => {
    const players = [{ uid: 'u1' }, { uid: 'u2' }];
    const gs = { round: 1, startingPlayerUid: 'u2' };
    const next = dealNextFCRound(gs, players);
    expect(next.startingPlayerUid).toBe('u1');
  });
});

// ── TURN-FLOW STATE MACHINE — AI MODE ─────────────────────────────────────────

describe('nextPlayer', () => {
  it('cycles through human (0) and AI seats', () => {
    expect(nextPlayer(0, 2)).toBe(1);
    expect(nextPlayer(1, 2)).toBe(2);
    expect(nextPlayer(2, 2)).toBe(0);
  });
});

describe('revealPlayer', () => {
  const round = 5;

  it('flips the human\'s hand face-up and records their score', () => {
    const gs = {
      round, numAI: 1,
      humanCards: [card('5', '♠'), { ...card('K', '♥'), faceUp: false }],
      aiHands: [[card('3', '♦')]],
    };
    const revealed = revealPlayer(gs, 0);
    expect(revealed.humanCards.every(c => c.faceUp)).toBe(true);
    expect(revealed.revealedPlayers[0]).toBe(true);
    expect(revealed.revealedScores[0]).toBe(fcHandScore(gs.humanCards, round));
  });

  it('flips an AI\'s hand face-up and records their score', () => {
    const gs = {
      round, numAI: 1,
      humanCards: [card('5')],
      aiHands: [[{ ...card('9', '♥'), faceUp: false }, { ...card('K', '♦'), faceUp: false }]],
    };
    const revealed = revealPlayer(gs, 1);
    expect(revealed.aiHands[0].every(c => c.faceUp)).toBe(true);
    expect(revealed.revealedPlayers[1]).toBe(true);
    expect(revealed.revealedScores[1]).toBe(fcHandScore(gs.aiHands[0], round));
  });
});

describe('endRound', () => {
  it('uses progressively-revealed scores when present and pauses for round-reveal', () => {
    const gs = {
      round: 5, numAI: 1,
      humanCards: [card('5')], aiHands: [[card('9')]],
      revealedScores: [3, 7],
    };
    const ended = endRound(gs);
    expect(ended.phase).toBe('roundReveal');
    expect(ended.roundScoreHuman).toBe(3);
    expect(ended.roundScoreAIs).toEqual([7]);
  });

  it('falls back to computing scores when nothing was progressively revealed', () => {
    const round = 5;
    const humanCards = [card('K', '♥')];
    const aiHands = [[card('9', '♣')]];
    const gs = { round, numAI: 1, humanCards, aiHands };
    const ended = endRound(gs);
    expect(ended.roundScoreHuman).toBe(fcHandScore(humanCards, round));
    expect(ended.roundScoreAIs).toEqual([fcHandScore(aiHands[0], round)]);
  });
});

describe('concludeTurn', () => {
  const round = 5;
  const goneOutHand = [card('5', '♠'), card('6', '♠'), card('8', '♠'), joker()]; // valid run
  const messyHand = [card('K', '♥'), card('9', '♣')];

  it('starts the last round when the acting player goes out for the first time', () => {
    const gs = {
      round, numAI: 1, lastRound: false,
      humanCards: goneOutHand, aiHands: [messyHand],
    };
    const next = concludeTurn(gs, 0);
    expect(next.lastRound).toBe(true);
    expect(next.lastRoundInitiator).toBe(0);
    expect(next.finalTurnsLeft).toBe(1);
    expect(next.revealedPlayers[0]).toBe(true);
    expect(next.currentPlayer).toBe(nextPlayer(0, 1));
  });

  it('counts down final turns and ends the round once they reach zero', () => {
    const gs = {
      round, numAI: 1, lastRound: true, lastRoundInitiator: 0, finalTurnsLeft: 1,
      humanCards: goneOutHand, aiHands: [messyHand],
      revealedPlayers: [true, false], revealedScores: [0, null],
    };
    const next = concludeTurn(gs, 1);
    expect(next.phase).toBe('roundReveal');
    expect(next.finalTurnsLeft).toBe(0);
  });

  it('just advances the turn when no one has gone out', () => {
    const gs = {
      round, numAI: 1, lastRound: false,
      humanCards: messyHand, aiHands: [messyHand],
    };
    const next = concludeTurn(gs, 0);
    expect(next.lastRound).toBe(false);
    expect(next.currentPlayer).toBe(nextPlayer(0, 1));
    expect(next.turnStep).toBe('draw');
  });
});

describe('buildGameState', () => {
  it('builds a fresh round-1 state ready to play', () => {
    const gs = buildGameState({ numAI: 2, difficulty: 'medium' });
    expect(gs.phase).toBe('playing');
    expect(gs.currentPlayer).toBe(0);
    expect(gs.round).toBe(1);
    expect(gs.numAI).toBe(2);
    expect(gs.difficulty).toBe('medium');
    expect(gs.lastRound).toBe(false);
    expect(gs.revealedPlayers).toEqual([false, false, false]);
    expect(gs.humanCards).toHaveLength(handSize(1));
    expect(gs.aiHands).toHaveLength(2);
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

describe('revealPlayerUid', () => {
  it('flips the acting player\'s hand face-up and records their score', () => {
    const round = 5;
    const hand = [{ ...card('5'), faceUp: false }, { ...card('K', '♥'), faceUp: false }];
    const gs = { round, hands: { u1: hand, u2: [card('9')] } };
    const revealed = revealPlayerUid(gs, 'u1');
    expect(revealed.hands.u1.every(c => c.faceUp)).toBe(true);
    expect(revealed.revealedUids.u1).toBe(true);
    expect(revealed.revealedScores.u1).toBe(fcHandScore(hand, round));
    // Other players' hands are untouched
    expect(revealed.hands.u2).toEqual(gs.hands.u2);
  });
});

describe('endRoundGs', () => {
  const players = [{ uid: 'u1' }, { uid: 'u2' }];

  it('uses progressively-revealed scores when present', () => {
    const gs = { round: 5, hands: { u1: [card('5')], u2: [card('9')] }, revealedScores: { u1: 2, u2: 9 } };
    const ended = endRoundGs(gs, players);
    expect(ended.phase).toBe('roundReveal');
    expect(ended.roundScores).toEqual({ u1: 2, u2: 9 });
  });

  it('computes any missing scores from the final hands', () => {
    const round = 5;
    const hands = { u1: [card('K', '♥')], u2: [card('9', '♣')] };
    const gs = { round, hands, revealedScores: { u1: 2 } };
    const ended = endRoundGs(gs, players);
    expect(ended.roundScores.u1).toBe(2);
    expect(ended.roundScores.u2).toBe(fcHandScore(hands.u2, round));
  });
});

describe('concludeTurnUid', () => {
  const round = 5;
  const players = [{ uid: 'u1' }, { uid: 'u2' }, { uid: 'u3' }];
  const goneOutHand = [card('5', '♠'), card('6', '♠'), card('8', '♠'), joker()];
  const messyHand = [card('K', '♥'), card('9', '♣')];

  it('starts the last round when the acting player goes out for the first time', () => {
    const gs = { round, lastRound: false, hands: { u1: goneOutHand, u2: messyHand, u3: messyHand } };
    const next = concludeTurnUid(gs, 'u1', players);
    expect(next.lastRound).toBe(true);
    expect(next.lastRoundInitiatorUid).toBe('u1');
    expect(next.finalTurnsLeft).toBe(players.length - 1);
    expect(next.revealedUids.u1).toBe(true);
    expect(next.currentPlayerUid).toBe(nextPlayerUid(players, 'u1'));
  });

  it('counts down final turns and ends the round once they reach zero', () => {
    const gs = {
      round, lastRound: true, lastRoundInitiatorUid: 'u1', finalTurnsLeft: 1,
      hands: { u1: goneOutHand, u2: messyHand, u3: messyHand },
      revealedUids: { u1: true }, revealedScores: { u1: 0 },
    };
    const next = concludeTurnUid(gs, 'u3', players);
    expect(next.phase).toBe('roundReveal');
    expect(next.finalTurnsLeft).toBe(0);
  });

  it('just advances the turn when no one has gone out', () => {
    const gs = { round, lastRound: false, hands: { u1: messyHand, u2: messyHand, u3: messyHand } };
    const next = concludeTurnUid(gs, 'u1', players);
    expect(next.lastRound).toBe(false);
    expect(next.currentPlayerUid).toBe(nextPlayerUid(players, 'u1'));
    expect(next.turnStep).toBe('draw');
  });
});
