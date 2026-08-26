import { useNavigate } from 'react-router-dom';
import '../golf/css/Golf.css';
import './css/FiveCrowns.css';

// Reusable rules body — rendered by this page AND the in-game "?" modal.
export function FiveCrownsRules() {
  return (
      <div className="golf-howto">
        <h3>Goal</h3>
        <p>
          Have the <strong>lowest score</strong> after all 11 rounds. Each round you deal more cards —
          the last player to go out each round collects penalty points from their unmatched cards.
        </p>

        <h3>The Deck</h3>
        <ul>
          <li>116 cards: two identical 58-card decks combined.</li>
          <li><strong>5 suits</strong>: ★ Stars, ♥ Hearts, ♠ Spades, ♣ Clubs, ♦ Diamonds.</li>
          <li><strong>Ranks 3–King</strong> only (no Aces or 2s).</li>
          <li>6 Jokers total (3 per deck) — always wild.</li>
        </ul>

        <h3>Rounds &amp; Wild Cards</h3>
        <p>
          There are <strong>11 rounds</strong>. In round 1 you get 3 cards; in round 11 you get 13 cards.
          Each round, one rank is also wild:
        </p>
        <table className="golf-card-table">
          <thead><tr><th>Round</th><th>Cards dealt</th><th>Wild rank</th></tr></thead>
          <tbody>
            {[1,2,3,4,5,6,7,8,9,10,11].map(r => (
              <tr key={r}>
                <td>{r}</td>
                <td>{r + 2}</td>
                <td>{'3456789 10 J Q K'.split(' ')[r - 1]}s</td>
              </tr>
            ))}
          </tbody>
        </table>

        <p>
          <strong>Speed mode</strong> plays a shorter 5-round game using just the 3, 6, 9, 11,
          and 13-card hands above (skipping the rest) — same rules, faster finish.
        </p>

        <h3>Taking a Turn</h3>
        <ol>
          <li><strong>Draw</strong> one card from the deck or the top of the discard pile.</li>
          <li><strong>Discard</strong> one card from your hand (now N+1 cards → N cards).</li>
          <li>If your remaining N cards can all be arranged into valid books and/or runs, you
            <strong> go out</strong> — the round ends for you and every other player gets one final turn.</li>
        </ol>

        <h3>Books &amp; Runs</h3>
        <ul>
          <li><strong>Book</strong>: 3 or more cards of the <em>same rank</em> (suits don't matter). Example: 7★ 7♥ 7♣.</li>
          <li><strong>Run</strong>: 3 or more cards of the <em>same suit</em> in <em>consecutive rank order</em>. Example: 5♥ 6♥ 7♥.</li>
          <li>Wild cards (Jokers + the round's wild rank) can substitute for any card in a book or run.</li>
        </ul>

        <h3>Scoring</h3>
        <p>At the end of each round, <strong>only unmatched cards</strong> score against you:</p>
        <table className="golf-card-table">
          <thead><tr><th>Card</th><th>Points</th></tr></thead>
          <tbody>
            <tr><td>Joker</td><td>50 pts</td></tr>
            <tr><td>Wild-rank card</td><td>20 pts</td></tr>
            <tr><td>King</td><td>13 pts</td></tr>
            <tr><td>Queen</td><td>12 pts</td></tr>
            <tr><td>Jack</td><td>11 pts</td></tr>
            <tr><td>3 – 10</td><td>Face value (3 – 10 pts)</td></tr>
          </tbody>
        </table>
        <p>
          The player who <strong>goes out</strong> scores 0 for that round. All others score
          their best possible arrangement (leftover cards outside valid sets).
        </p>

        <h3>Winning</h3>
        <p>
          After all 11 rounds, the player with the <strong>lowest total score</strong> wins!
        </p>

        <h3>Strategy Tips</h3>
        <ul>
          <li>Jokers are worth 50 points — get rid of them quickly if you can&apos;t use them in a set.</li>
          <li>Wild-rank cards are worth 20 points if unmatched — use them wisely.</li>
          <li>Focus on books early; runs are harder to complete but powerful with wilds.</li>
          <li>Watch the discard pile — it shows what your opponents might need.</li>
          <li>In later rounds (9+ cards) the wilds become more valuable; plan around them.</li>
        </ul>
      </div>
  );
}

export default function FiveCrownsHowToPlay() {
  const navigate = useNavigate();

  return (
    <div className="golf-container fc-scope">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>How to Play Five Crowns</h2>
      </div>
      <FiveCrownsRules />
    </div>
  );
}
