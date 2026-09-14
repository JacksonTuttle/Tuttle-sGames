import { useNavigate } from 'react-router-dom';
import DailyRacerRules from '../dailyRacer/DailyRacerRules';
import '../golf/css/Golf.css';

// Reusable rules body — rendered by this page AND the in-game "?" modal.
export function GrandPrixRules() {
  return (
    <div className="golf-howto">
      <h3>Goal</h3>
      <p>
        Race your friends — or AI opponents — head-to-head on any Daily Racer track.
        <strong> Host a Grand Prix</strong> to invite up to 3 friends (4 racers total), pick the
        track and lap count, and fill any empty seats with AI. Or skip the lobby entirely and
        <strong> Play Against AI</strong> for an instant solo race.
      </p>

      <h3>Hosting &amp; Joining</h3>
      <ul>
        <li>The host picks the <strong>track</strong>, <strong>lap count (3–10)</strong>, and how
          many <strong>AI opponents</strong> fill any empty seats.</li>
        <li>Share the 6-character room code (or an invite link) with friends — they join, ready
          up, and the host starts the race once everyone's ready.</li>
        <li>If the host disconnects mid-race, another connected racer automatically takes over
          hosting duties — the race keeps going.</li>
      </ul>

      <h3>The Start</h3>
      <p>
        Same F1 light sequence as Daily Racer, but everyone sees it at the <strong>same moment</strong> —
        it's a fair, synchronized start for every racer in the room.
      </p>

      <h3>Bumping &amp; Walls</h3>
      <ul>
        <li>Cars are <strong>solid</strong> — clip another racer and you'll both get knocked off
          your line, losing speed and control for a moment.</li>
        <li>Use it to defend a position on a corner, or to spoil someone else's line — just
          watch out for the wall behind you.</li>
        <li><strong>No crashes in Grand Prix</strong> — unlike Daily Racer, hitting a wall never
          ends your race. A wall hit just scrubs most of your speed and slides you along the
          barrier, so it costs you time and position, never the whole race.</li>
        <li>Finished cars stay on track as obstacles, so the race isn't over just because
          someone crossed the line first.</li>
      </ul>

      <h3>Laps &amp; Finishing</h3>
      <ul>
        <li>Complete both checkpoints and the finish line each lap to have it count — same
          corner-cutting rules as Daily Racer.</li>
        <li>Once the leader finishes all laps, everyone else gets a short grace window to cross
          the line too before final results are locked in.</li>
        <li>Results rank finishers by time, then anyone still racing by laps/progress.</li>
      </ul>
    </div>
  );
}

export default function GrandPrixHowToPlay() {
  const navigate = useNavigate();

  return (
    <div className="golf-container">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>How to Play Racing</h2>
      </div>
      {/* 18px SIDE MARGIN, THE SAME AS .golf-howto's PADDING. These two
          headings and the rule between them sit OUTSIDE the padded how-to
          blocks, so with no side margin they were flush against the screen
          edge while every line under them started 18px in — visible in a
          390px screenshot during the site QA pass, and on nothing else. */}
      <h3 style={{ margin: '4px 18px -6px' }}>Daily Time Trial</h3>
      <DailyRacerRules />
      <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '18px 18px' }} />
      <h3 style={{ margin: '4px 18px -6px' }}>Grand Prix</h3>
      <GrandPrixRules />
    </div>
  );
}
