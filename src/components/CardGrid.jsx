/**
 * CardGrid.jsx — 3×2 playing card grid for Golf.
 *
 * Renders 6 cards (3 columns × 2 rows). Each card is individually
 * selectable. Uses PlayingCard for rendering and Cards.css for layout.
 *
 * The `sizeClass` prop adds a CSS modifier that shrinks the grid for
 * opponent zones where multiple grids must fit side-by-side:
 *   ''             → full size  (~58px cards)
 *   'golf-grid-md' → medium     (~44px cards)
 *   'golf-grid-sm' → small      (~36px cards)
 */

import PlayingCard from './PlayingCard';
import './Cards.css';

/**
 * @param {{
 *   cards: Array<{value: string, suit: string, faceUp: boolean}|null>,
 *   selectableIndices?: number[],
 *   onCardClick?: (index: number) => void,
 *   sizeClass?: string,
 *   cardBack?: string,
 * }} props
 */
export default function CardGrid({
  cards,
  selectableIndices = [],
  onCardClick,
  sizeClass = '',
  cardBack,
}) {
  const selectableSet = new Set(selectableIndices);

  return (
    <div className={`golf-grid${sizeClass ? ` ${sizeClass}` : ''}`}>
      {cards.map((card, idx) => (
        <PlayingCard
          key={`${idx}-${card?.faceUp}`}
          card={card}
          selectable={selectableSet.has(idx)}
          onClick={onCardClick ? () => onCardClick(idx) : undefined}
          cardBack={cardBack}
        />
      ))}
    </div>
  );
}
