/**
 * HandRow.jsx — Horizontal scrollable row of cards for Five Crowns hands.
 *
 * When `round` is given, cards are reordered into books/runs/leftovers via
 * `groupHandForDisplay` and a divider (`fc-group-end`) is drawn after each
 * group; otherwise cards render in their given order (used for opponents'
 * face-down hands, where grouping would leak information).
 */

import PlayingCard from '../PlayingCard';
import { groupHandForDisplay } from '../../pages/games/fivecrowns/utils/gameLogic';

export default function HandRow({ cards, selectableIndices = [], onCardClick, sizeClass = '', round = null }) {
  let order = cards.map((_, i) => i);
  let groupEnds = new Set();
  if (round != null && cards.length > 0) {
    const g = groupHandForDisplay(cards, round);
    order = g.order;
    groupEnds = g.groupEnds;
  }
  return (
    <div className={`fc-hand ${sizeClass}`}>
      {order.map((origIdx, pos) => {
        const card = cards[origIdx];
        const selectable = selectableIndices.includes(origIdx);
        const classes = [
          card.justDrawn ? 'fc-just-drawn' : '',
          groupEnds.has(pos) ? 'fc-group-end' : '',
        ].filter(Boolean).join(' ');
        return (
          <div key={origIdx} className={classes || undefined}>
            <PlayingCard
              card={card}
              selectable={selectable}
              onClick={selectable ? () => onCardClick(origIdx) : undefined}
            />
          </div>
        );
      })}
    </div>
  );
}
