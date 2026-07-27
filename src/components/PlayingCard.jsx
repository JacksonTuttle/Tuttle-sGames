/**
 * PlayingCard.jsx — Shared playing card component.
 *
 * Renders a single card: face-up (shows value + suit), face-down (dark back),
 * or an empty placeholder. Supports a "selectable" state that adds a teal glow
 * and lift animation when the user can interact with it.
 *
 * Relies on Cards.css for all visual styles.
 */

import './Cards.css';
import { CARD_BACK_CLASSES } from './cardBacks';

/**
 * @param {{ card: object|null, selectable?: boolean, onClick?: () => void, cardBack?: string }} props
 *
 * card shape: { value: string, suit: string, faceUp: boolean } | null
 *   null → renders an empty placeholder slot
 * cardBack: equipped card-back skin id (e.g. 'cards_shark'), or falsy for the default back
 */
export default function PlayingCard({ card, selectable = false, onClick, cardBack }) {
  const backClass = CARD_BACK_CLASSES[cardBack] || '';

  // Empty slot (e.g. a dealt-away position)
  if (!card) {
    return <div className={`golf-card face-down${backClass}`} />;
  }

  // Face-down card
  if (!card.faceUp) {
    return (
      <div
        className={`golf-card face-down${backClass}${selectable ? ' selectable' : ''}`}
        onClick={selectable ? onClick : undefined}
      />
    );
  }

  // Face-up card
  const isRed = card.suit === '♥' || card.suit === '♦';
  return (
    <div
      className={`golf-card face-up${isRed ? ' red' : ''}${selectable ? ' selectable' : ''}`}
      onClick={selectable ? onClick : undefined}
    >
      <span className="card-corner">{card.value}{card.suit}</span>
      <span className="card-suit-center">{card.suit}</span>
      <span className="card-corner bottom">{card.value}{card.suit}</span>
    </div>
  );
}
