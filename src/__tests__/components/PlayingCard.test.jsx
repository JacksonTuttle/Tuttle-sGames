import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import PlayingCard from '../../components/PlayingCard';

// Cards.css is not executed in jsdom — mock it so the import doesn't throw
vi.mock('../../components/Cards.css', () => ({}));

describe('PlayingCard', () => {
  it('renders a face-down card when card is null', () => {
    const { container } = render(<PlayingCard card={null} />);
    expect(container.firstChild).toHaveClass('golf-card', 'face-down');
  });

  it('renders a face-down card when faceUp is false', () => {
    const card = { value: 'A', suit: '♠', faceUp: false };
    const { container } = render(<PlayingCard card={card} />);
    expect(container.firstChild).toHaveClass('face-down');
  });

  it('renders a face-up card with value and suit', () => {
    const card = { value: 'A', suit: '♠', faceUp: true };
    render(<PlayingCard card={card} />);
    // Two corner labels + one center suit = 3 spans
    const labels = screen.getAllByText('A♠');
    expect(labels).toHaveLength(2);
    expect(screen.getAllByText('♠')).toHaveLength(1);
  });

  it('adds red class for hearts', () => {
    const card = { value: 'K', suit: '♥', faceUp: true };
    const { container } = render(<PlayingCard card={card} />);
    expect(container.firstChild).toHaveClass('red');
  });

  it('adds red class for diamonds', () => {
    const card = { value: '10', suit: '♦', faceUp: true };
    const { container } = render(<PlayingCard card={card} />);
    expect(container.firstChild).toHaveClass('red');
  });

  it('does not add red class for spades or clubs', () => {
    const card = { value: '7', suit: '♣', faceUp: true };
    const { container } = render(<PlayingCard card={card} />);
    expect(container.firstChild).not.toHaveClass('red');
  });

  it('adds selectable class and responds to click when selectable', () => {
    const onClick = vi.fn();
    const card = { value: '5', suit: '♠', faceUp: false };
    const { container } = render(<PlayingCard card={card} selectable onClick={onClick} />);
    fireEvent.click(container.firstChild);
    expect(onClick).toHaveBeenCalledOnce();
    expect(container.firstChild).toHaveClass('selectable');
  });

  it('does not call onClick when not selectable', () => {
    const onClick = vi.fn();
    const card = { value: '5', suit: '♠', faceUp: false };
    const { container } = render(<PlayingCard card={card} selectable={false} onClick={onClick} />);
    fireEvent.click(container.firstChild);
    expect(onClick).not.toHaveBeenCalled();
  });
});
