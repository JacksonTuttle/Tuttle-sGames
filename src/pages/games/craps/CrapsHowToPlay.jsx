import { useNavigate } from 'react-router-dom';
import '../golf/css/Golf.css';
import './css/Craps.css';

// Reusable rules body — rendered by this page AND the in-game "?" modal.
export function CrapsRules() {
  return (
    <div className="golf-howto">
      <h3>The Table</h3>
      <p>
        Craps is solo — you're the only shooter, playing against the house. This is
        <strong> Crapless Craps</strong>: unlike standard craps, only a <strong>7</strong> ends the
        come-out roll. Every other total — 2, 3, 4, 5, 6, 8, 9, 10, 11, or 12 — becomes the
        <strong> point</strong> (11 included, which is normally an instant winner in standard craps but
        just another point here).
      </p>

      <h3>The Come-Out / Point Cycle</h3>
      <ul>
        <li>Before a point is set: roll <strong>7</strong> → Pass Line wins, Don't Pass loses. Roll
          anything else → that total becomes the point.</li>
        <li>Once a point is set: roll the <strong>point again</strong> → Pass Line wins, Don't Pass
          loses, and it's a fresh come-out. Roll a <strong>7</strong> first ("seven-out") → Pass Line
          loses, Don't Pass wins, and <strong>everything else on the table clears</strong> — Come/Don't
          Come points, Place bets, and Hardways all resolve at once.</li>
      </ul>

      <h3>Bets</h3>
      <table className="golf-card-table">
        <thead><tr><th>Bet</th><th>Wins</th><th>Pays</th></tr></thead>
        <tbody>
          <tr><td>Pass Line / Don't Pass</td><td>See come-out/point cycle above — can only be bet during the come-out roll, before a point is up</td><td>1:1</td></tr>
          <tr><td>Come / Don't Come</td><td>Same as Pass/Don't Pass, but starting from whenever you place it — the next roll is its own "come-out," so these can be bet any time</td><td>1:1</td></tr>
          <tr><td>Odds</td><td>Behind a Pass/Come point (or laid behind Don't Pass/Don't Come) — fixed at 1x your flat bet</td><td>True odds — see table below</td></tr>
          <tr><td>Place 2/3/4/5/6/8/9/10/11/12</td><td>That number rolls before a 7 — but Place bets are <strong>off</strong> on the come-out roll (they can't win or lose until a point is up), same as a real table's default; crapless tables offer them on every point number, not just 4-10</td><td>2/12 11:5, 3/11 11:4, 4/10 9:5, 5/9 7:5, 6/8 7:6</td></tr>
          <tr><td>Hardways 4/6/8/10</td><td>Rolled as a matching pair (e.g. 2+2) before that number rolls easy or a 7 shows — always working, even on the come-out roll</td><td>4/10 7:1, 6/8 9:1</td></tr>
          <tr><td>Field</td><td>Next roll is 2, 3, 4, 9, 10, 11, or 12 (one roll only)</td><td>12 pays 3:1, 2 pays 2:1, rest pay 1:1</td></tr>
          <tr><td>Any Seven</td><td>Next roll is a 7 (one roll only)</td><td>4:1</td></tr>
          <tr><td>Any Craps</td><td>Next roll is 2, 3, or 12 (one roll only)</td><td>7:1</td></tr>
          <tr><td>Horn Bet</td><td>Splits evenly across 2, 3, 11, and 12 (one roll only) — only the number that hits pays, the other three quarters lose</td><td>2/12 pay 30:1, 3/11 pay 15:1</td></tr>
        </tbody>
      </table>
      <p>
        The <strong>C</strong> and <strong>E</strong> buttons next to the Hardways are quick-bet
        shortcuts, not separate wagers — <strong>C</strong> adds to Any Craps and <strong>E</strong>
        adds to Any Seven, same as tapping those spots directly.
      </p>

      <h3>True Odds by Point (crapless adds 2, 3, 11, 12)</h3>
      <table className="golf-card-table">
        <thead><tr><th>Point</th><th>Pass/Come odds</th><th>Don't Pass/Come lay odds</th></tr></thead>
        <tbody>
          <tr><td>2 or 12</td><td>6:1</td><td>1:6</td></tr>
          <tr><td>3 or 11</td><td>3:1</td><td>1:3</td></tr>
          <tr><td>4 or 10</td><td>2:1</td><td>1:2</td></tr>
          <tr><td>5 or 9</td><td>3:2</td><td>2:3</td></tr>
          <tr><td>6 or 8</td><td>6:5</td><td>5:6</td></tr>
        </tbody>
      </table>
      <p>
        The outer numbers (2/3/11/12) pay much better odds than a standard casino allows — real
        tables cap or reduce odds there to limit their own exposure. This table keeps it simple with
        a flat 1x odds bet on any point instead of variable odds multiples.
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

export default function CrapsHowToPlay() {
  const navigate = useNavigate();

  return (
    <div className="golf-container craps-scope">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>How to Play Craps</h2>
      </div>
      <CrapsRules />
    </div>
  );
}
