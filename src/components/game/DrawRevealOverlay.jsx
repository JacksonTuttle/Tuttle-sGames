/**
 * DrawRevealOverlay.jsx — Brief flip-and-hover animation shown over a pile
 * right after a player draws, so they have a clear moment to register the
 * card before it settles. Shared by Golf and Five Crowns (relies on the
 * .golf-draw-reveal styles in Golf.css). Purely presentational — it just
 * layers a fading ghost card over the pile; the real state updates underneath.
 */

import PlayingCard from '../PlayingCard';

export default function DrawRevealOverlay({ card }) {
  if (!card) return null;
  return (
    <div className="golf-draw-reveal">
      <PlayingCard card={{ ...card, faceUp: true }} />
    </div>
  );
}
