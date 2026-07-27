import PlayingCard from './PlayingCard';
import { CARD_BACK_CLASSES } from './cardBacks';

const EMPTY_PILE_STYLE = { background: 'rgba(255,255,255,0.04)', border: '2px dashed rgba(255,255,255,0.15)' };

/** Face-down draw pile shown on the felt in Golf and Five Crowns. */
export function DeckPile({ count, clickable, onClick, overlay = null, cardBack }) {
  const backClass = CARD_BACK_CLASSES[cardBack] || '';
  return (
    <div className="golf-felt-pile">
      <div
        className={`golf-card face-down${backClass}${clickable ? ' selectable' : ''}`}
        onClick={clickable ? onClick : undefined}
      />
      <span className="golf-felt-pile-label">Deck ({count})</span>
      {overlay}
    </div>
  );
}

/** Discard pile — shows the top card face-up, or an empty placeholder slot. */
export function DiscardPile({ topCard, clickable, onClick, label = 'Discard', overlay = null }) {
  return (
    <div className="golf-felt-pile">
      {topCard ? (
        <PlayingCard
          key={`d-${topCard.value}${topCard.suit}`}
          card={{ ...topCard, faceUp: true }}
          selectable={clickable}
          onClick={onClick}
        />
      ) : (
        <div className="golf-card" style={EMPTY_PILE_STYLE} />
      )}
      <span className="golf-felt-pile-label">{label}</span>
      {overlay}
    </div>
  );
}
