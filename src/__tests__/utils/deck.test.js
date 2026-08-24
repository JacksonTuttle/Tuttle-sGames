import { describe, it, expect } from 'vitest';
import {
  SUITS, VALUES,
  createShuffledDeck,
  cardScore,
  calcHandScore,
  isHandComplete,
} from '../../utils/casino/deck';

describe('SUITS and VALUES', () => {
  it('has 4 suits', () => expect(SUITS).toHaveLength(4));
  it('has 13 values', () => expect(VALUES).toHaveLength(13));
});

describe('createShuffledDeck', () => {
  it('creates 52 cards by default', () => {
    expect(createShuffledDeck()).toHaveLength(52);
  });

  it('creates 156 cards with 3 decks', () => {
    expect(createShuffledDeck(3)).toHaveLength(156);
  });

  it('every card has a suit and value', () => {
    const deck = createShuffledDeck();
    for (const card of deck) {
      expect(SUITS).toContain(card.suit);
      expect(VALUES).toContain(card.value);
    }
  });

  it('shuffles cards (very unlikely to be in original order)', () => {
    const d1 = createShuffledDeck();
    const d2 = createShuffledDeck();
    // Two independent shuffles should differ in at least one position
    const identical = d1.every((c, i) => c.suit === d2[i].suit && c.value === d2[i].value);
    expect(identical).toBe(false);
  });
});

describe('cardScore', () => {
  it('scores Ace as 1', () => expect(cardScore('A')).toBe(1));
  it('scores numeric cards at face value', () => {
    expect(cardScore('2')).toBe(2);
    expect(cardScore('10')).toBe(10);
  });
  it('scores Jack as 10', () => expect(cardScore('J')).toBe(10));
  it('scores Queen as 13 (highest penalty)', () => expect(cardScore('Q')).toBe(13));
  it('scores King as 10', () => expect(cardScore('K')).toBe(10));
});

describe('calcHandScore', () => {
  const makeCard = (value, faceUp = true) => ({ value, suit: '♠', faceUp });

  it('sums all cards when no pairs', () => {
    // 3 cols: [A,2,3] top / [4,5,6] bottom → 1+2+3+4+5+6 = 21
    const cards = [makeCard('A'), makeCard('2'), makeCard('3'),
                   makeCard('4'), makeCard('5'), makeCard('6')];
    expect(calcHandScore(cards)).toBe(21);
  });

  it('cancels matching column pairs', () => {
    // col 0: A/A → 0 pts, col 1: 2/3 → 5 pts, col 2: K/K → 0 pts
    const cards = [makeCard('A'), makeCard('2'), makeCard('K'),
                   makeCard('A'), makeCard('3'), makeCard('K')];
    expect(calcHandScore(cards)).toBe(5);
  });

  it('returns 0 for three matching pairs', () => {
    const cards = [makeCard('5'), makeCard('5'), makeCard('5'),
                   makeCard('5'), makeCard('5'), makeCard('5')];
    expect(calcHandScore(cards)).toBe(0);
  });
});

describe('isHandComplete', () => {
  it('returns true when all cards are face-up', () => {
    const cards = Array(6).fill(null).map(() => ({ value: 'A', suit: '♠', faceUp: true }));
    expect(isHandComplete(cards)).toBe(true);
  });

  it('returns false when any card is face-down', () => {
    const cards = Array(6).fill(null).map(() => ({ value: 'A', suit: '♠', faceUp: true }));
    cards[3].faceUp = false;
    expect(isHandComplete(cards)).toBe(false);
  });
});
