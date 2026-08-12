/**
 * DailyGolfRules — rules body shown in the in-game "?" modal.
 * Reuses the shared .golf-howto typography from Golf.css.
 */
import { GOLF_FUN_DAILY_COIN_CAP } from './utils/scoring';
import '../golf/css/Golf.css';

export default function DailyGolfRules() {
  return (
    <div className="golf-howto">
      <h3>Goal</h3>
      <p>
        Sink the ball in as few strokes as possible. Everyone plays the
        <strong> same 5 holes each day</strong> — lowest total wins the daily leaderboard.
        You get one official round per day, so make it count!
      </p>

      <h3>Controls</h3>
      <ul>
        <li><strong>Tap &amp; drag the ball</strong> to aim — drag further for more power.</li>
        <li><strong>Drag back over the ball</strong> to cancel a shot.</li>
        <li><strong>Drag anywhere else</strong> to orbit the camera around the hole.</li>
      </ul>

      <h3>Swing Meter</h3>
      <p>
        Pull back a driver or iron and a meter appears with a sweeping needle —
        <strong> releasing IS the swing</strong>, locking the needle wherever it is.
        Dead-center green flies exactly where you aimed; yellow drifts a touch,
        orange pushes well off-line, and red is a full shank. The harder you pull
        back, the faster the needle and the smaller the green — and a
        <strong> driver off the deck</strong> (any drive after the tee shot) has the
        tiniest sweet spot in the game. Putts have no meter: on the green, it's
        all touch.
      </p>

      <h3>Clubs</h3>
      <ul>
        <li><strong>Driver</strong> — longest range, high flight. Best for big carries over water.</li>
        <li><strong>Iron</strong> — mid range, lower flight, more control.</li>
        <li><strong>Putter</strong> — rolls along the ground. It can <strong>never</strong> cross water!</li>
      </ul>
      <p>The game auto-picks a club for the distance, but you can always override it.</p>

      <h3>Wind</h3>
      <p>
        The wind arrow and speed are shown at the top. Wind pushes your ball
        <strong> while it's in the air</strong> — the longer the shot, the more it drifts.
        Aim into the wind to compensate.
      </p>

      <h3>Hazards</h3>
      <ul>
        <li><strong>Water / off the platform</strong> — +1 penalty stroke, replay from where you last stood.</li>
        <li><strong>Trees</strong> — same +1 penalty.</li>
        <li><strong>Bunkers</strong> — no penalty, but the ball buries in the sand and barely rolls.</li>
      </ul>

      <h3>Yardage</h3>
      <p>
        The header shows each hole's length, and the HUD shows how many yards remain
        from your ball to the pin — use it to judge club and power.
      </p>

      <h3>Scoring</h3>
      <table className="golf-card-table">
        <thead><tr><th>Score</th><th>Name</th></tr></thead>
        <tbody>
          <tr><td>4 under par</td><td>Condor</td></tr>
          <tr><td>3 under par</td><td>Albatross</td></tr>
          <tr><td>2 under par</td><td>Eagle</td></tr>
          <tr><td>1 under par</td><td>Birdie</td></tr>
          <tr><td>Even</td><td>Par</td></tr>
          <tr><td>1 over par</td><td>Bogey</td></tr>
        </tbody>
      </table>
      <p>
        These courses are <strong>tough</strong> — par means an expert round with two putts
        to finish. Shooting under par is genuinely rare. Marathon par 5s with many forced
        island hops are meant to punish; survive them with your scorecard intact.
      </p>

      <h3>Coins</h3>
      <p>
        Every hole you finish at par or better pays: <strong>20</strong> for a par,
        <strong> 45</strong> a birdie, <strong>90</strong> an eagle and{' '}
        <strong>150</strong> an albatross or better. Finishing top three on the day's
        leaderboard is worth far more — that's where the real money is.
      </p>

      <h3>Practice vs. Play for Fun</h3>
      <p>
        <strong>Practice Round</strong> replays today's five holes so you can rehearse
        them. It pays nothing and submits nothing — otherwise it would just be a way to
        farm the course you're about to be scored on.
      </p>
      <p>
        <strong>Play for Fun</strong> deals a <strong>brand-new random 5-hole
        course</strong>, as many times as you like, and it <strong>does</strong> pay —
        the same per-hole rates above. Because it's unlimited, its coins stop at{' '}
        <strong>{GOLF_FUN_DAILY_COIN_CAP.toLocaleString()} a day</strong>; the course
        keeps dealing after that, it just stops paying. Nothing here is submitted or
        ranked, and it never touches your one official round.
      </p>
    </div>
  );
}
