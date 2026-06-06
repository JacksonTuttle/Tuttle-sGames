import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import CardGrid from '../../components/CardGrid';

vi.mock('../../components/Cards.css', () => ({}));
vi.mock('../../components/PlayingCard', () => ({
  default: ({ card, selectable, onClick }) => (
    <div
      data-testid="playing-card"
      data-selectable={String(selectable)}
      data-face-up={String(card?.faceUp ?? false)}
      onClick={onClick}
    />
  ),
}));

const makeCards = (n = 6) =>
  Array.from({ length: n }, (_, i) => ({ value: String(i + 1), suit: '♠', faceUp: i < 3 }));

describe('CardGrid', () => {
  it('renders 6 PlayingCard slots', () => {
    const { getAllByTestId } = render(<CardGrid cards={makeCards()} />);
    expect(getAllByTestId('playing-card')).toHaveLength(6);
  });

  it('applies the golf-grid class', () => {
    const { container } = render(<CardGrid cards={makeCards()} />);
    expect(container.firstChild).toHaveClass('golf-grid');
  });

  it('appends sizeClass to the grid element', () => {
    const { container } = render(<CardGrid cards={makeCards()} sizeClass="golf-grid-sm" />);
    expect(container.firstChild).toHaveClass('golf-grid', 'golf-grid-sm');
  });

  it('marks the correct indices as selectable', () => {
    const { getAllByTestId } = render(
      <CardGrid cards={makeCards()} selectableIndices={[0, 2, 4]} />
    );
    const cards = getAllByTestId('playing-card');
    expect(cards[0].dataset.selectable).toBe('true');
    expect(cards[1].dataset.selectable).toBe('false');
    expect(cards[2].dataset.selectable).toBe('true');
    expect(cards[4].dataset.selectable).toBe('true');
  });

  it('calls onCardClick with the correct index', () => {
    const onClick = vi.fn();
    const { getAllByTestId } = render(
      <CardGrid cards={makeCards()} selectableIndices={[3]} onCardClick={onClick} />
    );
    fireEvent.click(getAllByTestId('playing-card')[3]);
    expect(onClick).toHaveBeenCalledWith(3);
  });
});
