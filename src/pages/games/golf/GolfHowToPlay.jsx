import { useNavigate } from 'react-router-dom';
import './css/Golf.css';

// Reusable rules body — rendered by this page AND the in-game "?" modal.
export function GolfRules() {
  return (
    <div className="golf-howto">
        <h3>Goal</h3>
        <p>
          Have the <strong>lowest score</strong> after 9 rounds — just like the sport of golf.
          Each round is one "hole."
        </p>

        <h3>Setup</h3>
        <ul>
          <li>Each player is dealt <strong>6 cards</strong> face-down in a 2&times;3 grid.</li>
          <li>The remaining cards form the draw pile. The top card is placed face-up to start the discard pile.</li>
          <li>Each player secretly peeks at <strong>2 of their own cards</strong> by tapping them.</li>
        </ul>

        <h3>Taking a Turn</h3>
        <p>On your turn, choose one of two actions:</p>
        <ul>
          <li>
            <strong>Draw from the deck</strong> — take the top card from the draw pile, then:
            <ul>
              <li>Swap it with any card in your grid (swapped card goes face-up on the discard), OR</li>
              <li>Discard it and optionally flip one of your face-down cards face-up.</li>
            </ul>
          </li>
          <li>
            <strong>Take from the discard</strong> — you must immediately swap it with one of your grid cards.
            The replaced card goes face-up on the discard pile.
          </li>
        </ul>

        <h3>Ending a Round</h3>
        <p>
          When a player's last face-down card is revealed (all 6 are face-up), they <strong>knock</strong>.
          Every other player gets <strong>one final turn</strong>, then the round ends and all
          remaining face-down cards are flipped over.
        </p>
        <p>
          <strong>The Curt Rule:</strong> if anyone ends up with a <strong>lower</strong> score than
          the player who knocked, the knocker gets a <strong>+10 penalty</strong> added to their
          score for the round. This penalty <strong>stacks</strong> — if 2 players beat the knocker's
          score, they get +20; if 3 players beat it, +30; and so on.
        </p>

        <h3>Scoring</h3>
        <table className="golf-card-table">
          <thead>
            <tr><th>Card</th><th>Value</th></tr>
          </thead>
          <tbody>
            <tr><td>Ace</td><td>1 pt</td></tr>
            <tr><td>2 – 10</td><td>Face value</td></tr>
            <tr><td>Jack or King</td><td>10 pts</td></tr>
            <tr><td>Queen</td><td>13 pts</td></tr>
          </tbody>
        </table>
        <p>
          <strong>Column pairs cancel!</strong> If both cards in the same column share the same rank,
          that column scores <strong>0 points</strong> — even if they are high cards.
        </p>

        <h3>Winning</h3>
        <p>
          After all 9 rounds, total up each player's scores. The player with the
          <strong> lowest grand total wins!</strong>
        </p>

        <h3>Strategy Tips</h3>
        <ul>
          <li>Aces are your best cards — keep them whenever possible (1 point).</li>
          <li>Queens are the worst card at 13 pts — get rid of them fast.</li>
          <li>Try to match cards in the same column to cancel them out (0 points).</li>
          <li>Keep track of the discard pile — you can see what your opponent takes.</li>
          <li>Don't knock too early; make sure your own hand is low first.</li>
        </ul>
    </div>
  );
}

export default function GolfHowToPlay() {
  const navigate = useNavigate();

  return (
    <div className="golf-container">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>How to Play Golf</h2>
      </div>
      <GolfRules />
    </div>
  );
}
