/**
 * GolfTournamentRules — the "?" panel.
 *
 * Every number is imported. A rules page that quietly disagrees with the game
 * is worse than none, and this app has shipped one before.
 */
import {
  ROUNDS, PRIZES, CUT_PRIZE, ROUND_HOLES, CYCLE_DAYS, MIN_FIELD_TO_CUT,
} from '../../../utils/golf/golfTournament';
import '../golf/css/Golf.css';

export default function GolfTournamentRules() {
  return (
    <div className="golf-howto">
      <h3>The idea</h3>
      <p>
        A knockout over <strong>{CYCLE_DAYS} days — a round a day</strong>.
        Everybody starts, half go home after day one <em>if enough people
        played</em>, and two are left for a championship on day three. It
        finishes at <strong>midnight</strong>, and the next one opens the same
        instant.
      </p>
      <p>
        There is always one running. Start Monday and it is done Wednesday; the
        next starts Thursday and is done Saturday, and so on — so the day a
        tournament opens walks around the week rather than always being a
        Monday.
      </p>

      <h3>The three days</h3>
      <table className="golf-card-table">
        <thead>
          <tr><th>Round</th><th>When</th><th>Attempts</th><th>Who plays</th></tr>
        </thead>
        <tbody>
          <tr><td>{ROUNDS[0].name}</td><td>Day 1</td><td>{ROUNDS[0].attempts}</td><td>Anyone</td></tr>
          <tr><td>{ROUNDS[1].name}</td><td>Day 2</td><td>{ROUNDS[1].attempts}</td><td>Half the field, and ties — or everyone, under {MIN_FIELD_TO_CUT}</td></tr>
          <tr><td>{ROUNDS[2].name}</td><td>Day 3</td><td>{ROUNDS[2].attempts}</td><td>The top two, and ties</td></tr>
        </tbody>
      </table>
      <p>
        Each round is <strong>{ROUND_HOLES} holes on a different course</strong>,
        and only your <strong>best</strong> round counts. A second attempt is a
        chance to improve, never a way to add up — and a worse round still
        costs you the attempt, so there is no free re-roll.
      </p>
      <p>
        Step away mid-round whenever you like. Your card is saved and coming
        back drops you on the hole you left, with the option to{' '}
        <strong>resume</strong> it.
      </p>
      <p>
        You can also <strong>give the round up and start fresh</strong> — but it
        spends the attempt, exactly as playing the bad round out would have. So
        it is only offered while you still have another attempt to play with:
        with two, that means once, and never on your last one. Giving up posts
        no score at all; it simply costs you the go. Finishing a bad round
        instead is always safe — only your best card counts, so a poor round can
        cost you an attempt but never a score.
      </p>

      <h3>The cut</h3>
      <p>
        <strong>It takes {MIN_FIELD_TO_CUT} players to make a cut.</strong>{' '}
        {MIN_FIELD_TO_CUT - 1} or fewer in Round 1 and everybody carries on to
        Round 2 — there is not enough field to knock half of it out on day one.
        Round 2 still cuts to the last two whatever the numbers, so the
        championship is always earned.
      </p>
      <p>
        Once there are {MIN_FIELD_TO_CUT}, half the field goes through and the{' '}
        <strong>cut rounds down</strong>: nine players means four are cut and
        five carry on. The odd player stays in.
      </p>
      <p>
        <strong>Anyone level with the last qualifying place goes through too.</strong>{' '}
        A tie is not a result, so nobody is sent home over who posted first —
        which means a round can send more than half through, and never fewer.
      </p>

      <h3>If nobody turns up</h3>
      <p>
        It still ends with a result. If a round goes unplayed, the last round
        anybody <em>did</em> play decides it — so two finalists who both skip
        the championship do not throw it away, and whoever was leading takes
        it. A tournament nobody entered pays nothing.
      </p>

      <h3>Prizes</h3>
      <p>
        <strong>{PRIZES[1].toLocaleString()} coins</strong> to the winner,{' '}
        <strong>{PRIZES[2].toLocaleString()}</strong> to the runner-up, and{' '}
        <strong>{CUT_PRIZE.toLocaleString()}</strong> to everyone who makes the
        cut. A one-player tournament pays the winner only, because there was
        nobody to come second.
      </p>
      <p>
        The cut prize is for <strong>getting through</strong>, not for playing
        Round 2 — qualify and it is yours whether or not you come back. The
        prizes stack, so the champion is paid for winning and for making the
        cut. Prizes are paid automatically — they land in your balance the
        next time you open the app after the tournament finishes, with a
        popup saying what you won.
      </p>

      <h3>Missed the cut?</h3>
      <p>
        You keep the board. Every round is readable by everybody the whole way
        through — who went through, who is leading, and how the championship
        finishes.
      </p>
    </div>
  );
}
