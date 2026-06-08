import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import HandRow from '../../../components/game/HandRow';

vi.mock('../../../components/Cards.css', () => ({}));
vi.mock('../../../components/PlayingCard', () => ({
  default: ({ card, selectable, onClick }) => (
    <div
      data-testid="playing-card"
      data-value={card?.value}
      data-selectable={String(selectable)}
      onClick={onClick}
    />
  ),
}));

const card = (value, extra = {}) => ({ value, suit: '♠', faceUp: true, ...extra });

describe('HandRow', () => {
  it('renders one card per slot, in given order, when no round is supplied', () => {
    const cards = [card('5'), card('6'), card('7')];
    const { getAllByTestId } = render(<HandRow cards={cards} onCardClick={() => {}} />);
    const rendered = getAllByTestId('playing-card');
    expect(rendered.map(el => el.dataset.value)).toEqual(['5', '6', '7']);
  });

  it('marks only the selectable indices as clickable and forwards the original index', () => {
    const cards = [card('5'), card('6'), card('7')];
    const onCardClick = vi.fn();
    const { getAllByTestId } = render(
      <HandRow cards={cards} selectableIndices={[1]} onCardClick={onCardClick} />
    );
    const rendered = getAllByTestId('playing-card');
    expect(rendered[0].dataset.selectable).toBe('false');
    expect(rendered[1].dataset.selectable).toBe('true');
    fireEvent.click(rendered[1]);
    expect(onCardClick).toHaveBeenCalledWith(1);
    fireEvent.click(rendered[0]); // not selectable — no onClick wired up
    expect(onCardClick).toHaveBeenCalledTimes(1);
  });

  it('marks a just-drawn card with the fc-just-drawn class', () => {
    const cards = [card('5'), card('6', { justDrawn: true })];
    const { getAllByTestId } = render(<HandRow cards={cards} onCardClick={() => {}} />);
    const wrappers = getAllByTestId('playing-card').map(el => el.parentElement);
    expect(wrappers[0]).not.toHaveClass('fc-just-drawn');
    expect(wrappers[1]).toHaveClass('fc-just-drawn');
  });

  it('groups a hand into runs/leftovers and marks the group end when a round is given', () => {
    const round = 5; // wild rank '7' — keep the run clear of it
    // A clean run (8,9,10 of spades) plus a lone King leftover
    const cards = [card('K', { suit: '♥' }), card('8'), card('9'), card('10')];
    const { getAllByTestId } = render(<HandRow cards={cards} onCardClick={() => {}} round={round} />);
    const rendered = getAllByTestId('playing-card');
    // The run is grouped together and ordered before the leftover King
    const values = rendered.map(el => el.dataset.value);
    expect(values.indexOf('K')).toBeGreaterThan(Math.max(values.indexOf('8'), values.indexOf('9'), values.indexOf('10')));
    // The last card of the run group carries the divider class
    const wrappers = rendered.map(el => el.parentElement);
    const runEndPos = Math.max(values.indexOf('8'), values.indexOf('9'), values.indexOf('10'));
    expect(wrappers[runEndPos]).toHaveClass('fc-group-end');
  });

  it('applies the sizeClass to the row container', () => {
    const cards = [card('5'), card('6'), card('7')];
    const { container } = render(<HandRow cards={cards} onCardClick={() => {}} sizeClass="fc-hand-sm" />);
    expect(container.firstChild).toHaveClass('fc-hand', 'fc-hand-sm');
  });
});
