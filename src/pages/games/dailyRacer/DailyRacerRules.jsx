/**
 * DailyRacerRules — rules body shown in the in-game "?" modal.
 */
import '../golf/css/Golf.css';

export default function DailyRacerRules() {
  return (
    <div className="golf-howto">
      <h3>Goal</h3>
      <p>
        One new track every day — everyone races the <strong>same track</strong>, and the
        <strong> fastest time</strong> tops the leaderboard. You get <strong>one official
        run</strong> per day, so warm up your thumbs first — up to <strong>3 practice
        attempts</strong> are there for that, though they're totally optional. Unlimited
        practice unlocks once your official run is done. On a keyboard, <strong>R</strong>
        restarts a practice run — before your official run, the run you abandon still
        counts as one of the three.
      </p>

      <h3>The Start</h3>
      <p>
        Five red lights come on one by one, just like Formula 1. They hold… and go out at a
        <strong> random moment</strong> — that's GO. Holding the stick down before lights-out
        does <strong>nothing</strong>: release and press again once they go out. No jump starts.
      </p>

      <h3>Driving</h3>
      <ul>
        <li><strong>Touch anywhere</strong> and a joystick appears under your finger.</li>
        <li><strong>Drag up</strong> — accelerate. Further = faster.</li>
        <li><strong>Drag sideways</strong> — steer. Combine with up to corner at speed.</li>
        <li><strong>Drag down</strong> — brake, then reverse if you're stuck.</li>
        <li>On desktop: <strong>WASD / arrow keys</strong> work too.</li>
      </ul>

      <h3>The Track &amp; Car Damage</h3>
      <ul>
        <li>Barrier walls line both edges — hitting one at any speed bounces you off and
          scrubs your speed hard. Speed doesn't matter; <strong>damage adds up</strong>.</li>
        <li>The car survives <strong>5 wall hits</strong>. The <strong>6th hit breaks it</strong> —
          💥 dead stop, instant DNF. A damage counter appears after your first hit.</li>
        <li>Pass both blue <strong>checkpoint arches in order</strong> — cutting the course
          means the finish won't count until you do.</li>
        <li>Cross the gold finish arch to stop the clock.</li>
      </ul>

      <h3>Sectors &amp; Leaderboards</h3>
      <ul>
        <li>Each checkpoint splits your lap into 3 <strong>sectors</strong> — your splits show
          on the finish screen and on each leaderboard entry.</li>
        <li><strong style={{ color: '#c084fc' }}>Purple</strong> = fastest recorded for that
          sector today, <strong style={{ color: '#4ade80' }}>green</strong> = your own best so
          far today, <strong style={{ color: '#facc15' }}>yellow</strong> = neither.</li>
        <li>The leaderboard shows the <strong>Best Possible Lap</strong> — today's fastest
          sectors added together, even if no single run hit all three.</li>
        <li>"Official" is your one submitted run; "Best (incl. Practice)" shows everyone's
          fastest lap of the day, practice included.</li>
      </ul>

      <h3>Ghost Car &amp; Delta</h3>
      <ul>
        <li>During practice, a translucent 👻 <strong>ghost car</strong> drives today's
          fastest recorded real lap alongside you — a genuine racing line someone actually
          drove, not a synthetic composite.</li>
        <li>A <strong>delta</strong> readout (top-left) shows how far ahead/behind your own
          best-today pace you are, updating live as you drive.</li>
        <li>Beat the current ghost and yours takes over for everyone else's practice runs.</li>
      </ul>

      <h3>Tips</h3>
      <ul>
        <li>Brake <em>before</em> the hairpin, not in it.</li>
        <li>Ease off the stick mid-corner — full throttle plows you wide into the wall.</li>
        <li>Straighten the wheel before flooring it out of a corner.</li>
      </ul>
    </div>
  );
}
