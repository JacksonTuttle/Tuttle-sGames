/**
 * GolfTournamentRules — the "?" panel.
 *
 * Every number is imported. A rules page that quietly disagrees with the game
 * is worse than none, and this app has shipped one before.
 */
import {
  ROUNDS, PRIZES, ROUND_HOLES, KICKOFF, addDays,
} from '../../../utils/golfTournament';
import '../golf/css/Golf.css';

export default function GolfTournamentRules() {
  return (
    <div className="golf-howto">
      <h3>The idea</h3>
      <p>
        A knockout, over one week. Everybody starts, half go home on Wednesday,
        and two are left for a championship on Friday. The winner is decided at
        <strong> midnight on Sunday</strong>.
      </p>

      <h3>The week</h3>
      <table className="golf-card-table">
        <thead>
          <tr><th>Round</th><th>When</th><th>Attempts</th><th>Who plays</th></tr>
        </thead>
        <tbody>
          <tr><td>{ROUNDS[0].name}</td><td>Mon–Tue</td><td>{ROUNDS[0].attempts}</td><td>Anyone</td></tr>
          <tr><td>{ROUNDS[1].name}</td><td>Wed–Thu</td><td>{ROUNDS[1].attempts}</td><td>Half the field</td></tr>
          <tr><td>{ROUNDS[2].name}</td><td>Fri–Sun</td><td>{ROUNDS[2].attempts}</td><td>The top two</td></tr>
        </tbody>
      </table>
      <p>
        Each round is <strong>{ROUND_HOLES} holes on a different course</strong>,
        and only your <strong>best</strong> round counts. A second attempt is a
        chance to improve, never a way to add up — and a worse round still
        costs you the attempt, so there is no free re-roll.
      </p>
      <p>
        A round you have started has to be <strong>finished, not restarted</strong>.
        Step away whenever you like — your card is saved and you come back to
        the hole you left — but there is no way to bin a bad card and tee off
        again, because that would be an extra go at the course. Finishing a bad
        one is safe: only your best card counts, so a poor round can cost you an
        attempt but can never cost you a score.
      </p>

      <h3>The cut</h3>
      <p>
        Half the field goes through, and the <strong>cut rounds down</strong>:
        nine players means four are cut and five carry on. The odd player stays
        in. If only one person enters, they are not cut — they are the
        champion.
      </p>

      <h3>If nobody turns up</h3>
      <p>
        The week still ends with a result. If a round goes unplayed, the last
        round anybody <em>did</em> play decides it — so two finalists who both
        skip the championship do not throw the week away, and whoever was
        leading takes it. A tournament nobody entered pays nothing.
      </p>

      <h3>Prizes</h3>
      <p>
        <strong>{PRIZES[1].toLocaleString()} coins</strong> to the winner and{' '}
        <strong>{PRIZES[2].toLocaleString()}</strong> to the runner-up. A
        one-player tournament pays the winner only, because there was nobody to
        come second. Prizes are handed out by an admin.
      </p>

      <h3>Missed the cut?</h3>
      <p>
        You keep the board. Every round is readable by everybody all week —
        who went through, who is leading, and how the championship finishes.
      </p>

      <h3>This first week</h3>
      <p>
        The opening tournament is a short one so it can start straight away:
        <strong> Round 1 on Friday</strong> ({KICKOFF}), Round 2 on Saturday,
        the championship on Sunday, finishing at midnight. The normal Monday
        schedule begins on {addDays(KICKOFF, 3)}.
      </p>
    </div>
  );
}
