/**
 * DrawRevealOverlay.jsx — Brief flip-and-hover animation shown over a pile
 * right after a player draws, so they have a clear moment to register the
 * card before it lands in their hand. Purely presentational: the hand already
 * updates instantly underneath; this just layers a fading ghost card on top.
 */

import PlayingCard from '../PlayingCard';

export default function DrawRevealOverlay({ card }) {
  if (!card) return null;
  return (
    <div className="fc-draw-reveal">
      <PlayingCard card={{ ...card, faceUp: true }} />
    </div>
  );
}
