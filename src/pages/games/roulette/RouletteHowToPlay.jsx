import { useNavigate } from 'react-router-dom';
import '../golf/css/Golf.css';
import './css/Roulette.css';

// Reusable rules body — rendered by this page AND the in-game "?" modal.
export function RouletteRules() {
  return (
    <div className="golf-howto">
      <h3>The Wheel</h3>
      <p>
        Roulette is solo — you against the house. This is <strong>American Roulette</strong>:
        38 pockets — <strong>1 through 36</strong>, plus a green <strong>0</strong> and{' '}
        <strong>00</strong>. Place your bets, spin, and the wheel decides everything in one go —
        every bet wins or loses on that single spin, nothing carries over to the next one.
      </p>

      <h3>Straight-Up &amp; Corner Bets</h3>
      <p>
        Tap any number — 1 through 36, 0, or 00 — to bet it straight-up. The
        small gold dots where four numbers meet are <strong>Corner bets</strong>:
        one chip covering all four numbers at once.
      </p>
      <table className="golf-card-table">
        <thead><tr><th>Bet</th><th>Covers</th><th>Pays</th></tr></thead>
        <tbody>
          <tr><td>Straight-Up</td><td>1 number</td><td>35:1</td></tr>
          <tr><td>Corner</td><td>4 numbers meeting at a point</td><td>8:1</td></tr>
        </tbody>
      </table>

      <h3>Outside Bets</h3>
      <table className="golf-card-table">
        <thead><tr><th>Bet</th><th>Wins on</th><th>Pays</th></tr></thead>
        <tbody>
          <tr><td>Red / Black</td><td>The number's color (0/00 are green — always lose)</td><td>1:1</td></tr>
          <tr><td>Odd / Even</td><td>The number's parity (0/00 always lose)</td><td>1:1</td></tr>
          <tr><td>1-18 / 19-36</td><td>Low or high half (0/00 always lose)</td><td>1:1</td></tr>
          <tr><td>1st 12 / 2nd 12 / 3rd 12 (Dozens)</td><td>That third of the board</td><td>2:1</td></tr>
          <tr><td>Column 1 / 2 / 3</td><td>That vertical column of 12 (0/00 always lose)</td><td>2:1</td></tr>
        </tbody>
      </table>
      <p>
        0 and 00 only pay out on a straight-up bet placed directly on them — every outside bet
        loses on a green spin, which is where the house edge comes from.
      </p>

      <h3>Coins &amp; Daily Bonus</h3>
      <p>
        Everyone starts with <strong>100 coins</strong> (play money — no real value). Every day at
        <strong> midnight Central Time</strong> a fresh coin bonus unlocks on the Games page — claim
        it there. It DOUBLES every day in a row you claim it, from 100 up to 25,000 — miss
        a day and it starts over. Coins carry over between games.
      </p>
    </div>
  );
}

export default function RouletteHowToPlay() {
  const navigate = useNavigate();

  return (
    <div className="golf-container roulette-scope">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>How to Play Roulette</h2>
      </div>
      <RouletteRules />
    </div>
  );
}
