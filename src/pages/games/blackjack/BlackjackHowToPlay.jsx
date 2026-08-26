import { useNavigate } from 'react-router-dom';
import '../golf/css/Golf.css';
import './css/Blackjack.css';

// Reusable rules body — rendered by this page AND the in-game "?" modal.
export function BlackjackRules() {
  return (
      <div className="golf-howto">
        <h3>The Table</h3>
        <p>
          Blackjack is a single shared table with <strong>6 seats</strong>, humans only — sit down
          in any open chair, and stand up to free it for someone else. The table runs continuously:
          betting, dealing, and payouts repeat in a loop as long as at least one seat is filled.
        </p>

        <h3>Coins &amp; Daily Bonus</h3>
        <p>
          Everyone starts with <strong>100 coins</strong> (play money — no real value).
          Every day at <strong>midnight Central Time</strong> a fresh coin bonus unlocks —
          claim it from the banner on the Games page or the button at the top of the
          table. It <strong>doubles every day you come back</strong>, from 100 up to
          25,000; miss a day and it starts over. Coins carry over between games.
        </p>

        <h3>Goal</h3>
        <p>
          Get a hand value <strong>closer to 21 than the dealer</strong> without going over (busting).
          Number cards are worth their face value, face cards (J/Q/K) are worth 10, and an Ace is worth
          11 or 1 — whichever helps your hand most.
        </p>

        <h3>Betting</h3>
        <p>
          During the betting phase, choose chips (1, 5, 10, 25, 50, 100, 500, 1000) to set your bet,
          capped at your coin balance. You can also place up to two side bets:
        </p>
        <table className="golf-card-table">
          <thead><tr><th>Side Bet</th><th>Wins When</th><th>Payout</th></tr></thead>
          <tbody>
            <tr><td>Perfect Pairs</td><td>Your first 2 cards are a pair (mixed colors)</td><td>5:1</td></tr>
            <tr><td>Perfect Pairs</td><td>Pair of the same color</td><td>10:1</td></tr>
            <tr><td>Perfect Pairs</td><td>Pair of the exact same suit</td><td>30:1</td></tr>
            <tr><td>21+3</td><td>Your 2 cards + dealer's up-card make a Flush</td><td>5:1</td></tr>
            <tr><td>21+3</td><td>...make a Straight</td><td>10:1</td></tr>
            <tr><td>21+3</td><td>...make Three of a Kind</td><td>30:1</td></tr>
            <tr><td>21+3</td><td>...make a Straight Flush</td><td>40:1</td></tr>
            <tr><td>21+3</td><td>...make Suited Trips</td><td>100:1</td></tr>
            <tr><td>Insurance</td><td>Dealer has Blackjack (offered when dealer shows an Ace)</td><td>2:1</td></tr>
          </tbody>
        </table>

        <h3>Your Turn</h3>
        <ul>
          <li><strong>Hit</strong> — take another card.</li>
          <li><strong>Stand</strong> — keep your current hand.</li>
          <li><strong>Double</strong> — double your bet, take exactly one more card, then stand. Only on your first decision.</li>
          <li><strong>Split</strong> — if your first two cards match, split them into two hands (one split max), each with its own bet.</li>
        </ul>

        <h3>Dealer Rules</h3>
        <p>
          The dealer reveals their hidden card after every player finishes, then must hit until
          reaching at least 17 — and <strong>stands on all 17s</strong> (including soft 17).
        </p>

        <h3>Payouts</h3>
        <ul>
          <li><strong>Blackjack</strong> (Ace + 10-value card on the first two cards) pays <strong>3:2</strong>, unless the dealer also has blackjack (push).</li>
          <li><strong>Win</strong> pays 1:1.</li>
          <li><strong>Push</strong> (tie) returns your bet.</li>
          <li><strong>Bust or lose</strong> forfeits your bet.</li>
        </ul>
      </div>
  );
}

export default function BlackjackHowToPlay() {
  const navigate = useNavigate();

  return (
    <div className="golf-container bj-scope">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>How to Play Blackjack</h2>
      </div>
      <BlackjackRules />
    </div>
  );
}
