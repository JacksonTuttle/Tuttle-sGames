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
    fireEvent.click(rendered[1]);
    expect(onCardClick).toHaveBeenCalledWith(1);
    fireEvent.click(rendered[0]); // not selectable — no onClick wired up
    expect(onCardClick).toHaveBeenCalledTimes(1);
  });

  it('requires a double-tap on the same card before invoking onCardClick', () => {
    const cards = [card('5'), card('6'), card('7')];
    const onCardClick = vi.fn();
    const { getAllByTestId } = render(
      <HandRow cards={cards} selectableIndices={[0, 1]} onCardClick={onCardClick} />
    );
    const rendered = getAllByTestId('playing-card');

    // A single tap only "arms" the card — no discard yet
    fireEvent.click(rendered[0]);
    expect(onCardClick).not.toHaveBeenCalled();
    expect(rendered[0].parentElement).toHaveClass('fc-tap-armed');

    // Tapping a different card re-arms instead of confirming the first
    fireEvent.click(rendered[1]);
    expect(onCardClick).not.toHaveBeenCalled();
    expect(rendered[0].parentElement).not.toHaveClass('fc-tap-armed');
    expect(rendered[1].parentElement).toHaveClass('fc-tap-armed');

    // A second tap on the same (now-armed) card confirms it
    fireEvent.click(rendered[1]);
    expect(onCardClick).toHaveBeenCalledTimes(1);
    expect(onCardClick).toHaveBeenCalledWith(1);
    expect(rendered[1].parentElement).not.toHaveClass('fc-tap-armed');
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

  describe('manual grouping mode', () => {
    it('bypasses auto-grouping and renders cards in original order with tappable gap toggles', () => {
      const round = 5;
      const cards = [card('K', { suit: '♥' }), card('8'), card('9'), card('10')];
      const { getAllByTestId, getAllByRole } = render(
        <HandRow cards={cards} onCardClick={() => {}} round={round} manualGrouping />
      );
      const rendered = getAllByTestId('playing-card');
      // Original order is preserved — groupHandForDisplay is bypassed
      expect(rendered.map(el => el.dataset.value)).toEqual(['K', '8', '9', '10']);
      // One gap toggle between each pair of adjacent cards
      const toggles = getAllByRole('button', { name: /group divider/i });
      expect(toggles).toHaveLength(cards.length - 1);
      toggles.forEach(t => expect(t).toHaveClass('fc-gap-toggle'));
      expect(toggles[0]).not.toHaveClass('active');
    });

    it('toggles a divider on and off when its gap is tapped', () => {
      const cards = [card('5'), card('6'), card('7')];
      const { getAllByRole } = render(
        <HandRow cards={cards} onCardClick={() => {}} round={5} manualGrouping />
      );
      const [gap] = getAllByRole('button', { name: /add group divider/i });

      fireEvent.click(gap);
      expect(gap).toHaveClass('active');
      expect(gap).toHaveAccessibleName(/remove group divider/i);

      fireEvent.click(gap);
      expect(gap).not.toHaveClass('active');
      expect(gap).toHaveAccessibleName(/add group divider/i);
    });

    it('still requires a double-tap to discard in manual grouping mode', () => {
      const cards = [card('5'), card('6'), card('7')];
      const onCardClick = vi.fn();
      const { getAllByTestId } = render(
        <HandRow cards={cards} selectableIndices={[0]} onCardClick={onCardClick} round={5} manualGrouping />
      );
      const [target] = getAllByTestId('playing-card');

      fireEvent.click(target);
      expect(onCardClick).not.toHaveBeenCalled();

      fireEvent.click(target);
      expect(onCardClick).toHaveBeenCalledWith(0);
    });

    it('selecting a card reveals a move bar that nudges it left and right', () => {
      const cards = [card('5'), card('6'), card('7'), card('8')];
      const { getAllByTestId, getByRole, queryByRole } = render(
        <HandRow cards={cards} onCardClick={() => {}} round={5} manualGrouping />
      );

      // No move bar until a card is selected
      expect(queryByRole('button', { name: /move selected card/i })).not.toBeInTheDocument();

      const rendered = getAllByTestId('playing-card');
      fireEvent.click(rendered[1]); // select '6' (currently at position 1)

      const left = getByRole('button', { name: /move selected card left/i });
      const right = getByRole('button', { name: /move selected card right/i });
      expect(left).not.toBeDisabled();
      expect(right).not.toBeDisabled();

      fireEvent.click(left);
      let values = getAllByTestId('playing-card').map(el => el.dataset.value);
      expect(values).toEqual(['6', '5', '7', '8']);

      // '6' is now first — the left nudge disables, right stays enabled
      expect(getByRole('button', { name: /move selected card left/i })).toBeDisabled();
      fireEvent.click(getByRole('button', { name: /move selected card right/i }));
      values = getAllByTestId('playing-card').map(el => el.dataset.value);
      expect(values).toEqual(['5', '6', '7', '8']);
    });

    it('selecting a different card replaces the selection instead of moving the old one', () => {
      const cards = [card('5'), card('6'), card('7')];
      const { getAllByTestId, getByRole } = render(
        <HandRow cards={cards} onCardClick={() => {}} round={5} manualGrouping />
      );
      const rendered = getAllByTestId('playing-card');

      fireEvent.click(rendered[0]); // select '5'
      fireEvent.click(rendered[2]); // select '7' instead

      fireEvent.click(getByRole('button', { name: /move selected card left/i }));
      const values = getAllByTestId('playing-card').map(el => el.dataset.value);
      // '7' (the active selection) moved left, not '5'
      expect(values).toEqual(['5', '7', '6']);
    });

    it('does not crash when a card is discarded (hand shrinks) right after a reorder', () => {
      // Regression: useManualHandOrder used to reset its order in an effect,
      // committing one render too late — the in-between render indexed the
      // shorter `cards` array with a now-out-of-range original index and threw.
      const cards = [card('5'), card('6'), card('7'), card('8')];
      const onCardClick = vi.fn();
      const { getAllByTestId, rerender } = render(
        <HandRow cards={cards} selectableIndices={[0, 1, 2, 3]} onCardClick={onCardClick} round={5} manualGrouping />
      );

      const shorter = [card('6'), card('7'), card('8')];
      expect(() => rerender(
        <HandRow cards={shorter} selectableIndices={[0, 1, 2]} onCardClick={onCardClick} round={5} manualGrouping />
      )).not.toThrow();

      const rendered = getAllByTestId('playing-card');
      expect(rendered.map(el => el.dataset.value)).toEqual(['6', '7', '8']);
    });
  });

  it('applies the sizeClass to the row container', () => {
    const cards = [card('5'), card('6'), card('7')];
    const { container } = render(<HandRow cards={cards} onCardClick={() => {}} sizeClass="fc-hand-sm" />);
    expect(container.firstChild).toHaveClass('fc-hand', 'fc-hand-sm');
  });
});
