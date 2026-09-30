/**
 * TrialSandbox — play any of the twelve escape minigames, on demand, with
 * nothing at stake.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * The trials are the least reachable code in the game and the most likely to
 * need tuning. Seeing one requires a capture, a capture requires a finished
 * quest and an unlucky roll, and then you get THREE trials drawn from the
 * road's band — so checking whether "Against the current" is too hard means
 * sending a turtle down a grand road, waiting thirty-six hours, being taken,
 * and hoping it comes up. Nobody is going to do that, which is exactly how a
 * minigame ships unplayable.
 *
 * The same argument the admin test panel next door already makes for quests
 * and milestones: the parts most likely to be broken are the parts nobody can
 * reach.
 *
 * ── AND THE ONE RULE IT MUST NEVER BREAK ────────────────────────────────────
 *
 * IT WRITES NOTHING. Not a coin, not an attempt, not a turtle field. Every
 * other admin button on this screen writes a state deliberately; this one
 * cannot, because the thing it renders is the half of the escape that decides
 * a payout. A sandbox that shared any part of the real path would be a way to
 * practise a rescue — or worse, a way to reach resolveEscape without a
 * capture. There is no uid in this file, no import from turtle.js, and no
 * callback out of it: a trial reports its verdict to the tally below and
 * nowhere else. `trialSandbox.test.jsx` holds that line.
 */
import { useState } from 'react';
import { TRIALS } from '../../../../utils/turtle/escapeTrials';
import Trial from '../trials';

/**
 * ONE DIAL FOR TWELVE TRIALS, and the lockpick is why it needs explaining.
 *
 * Ten of them read `hardness` straight. The lockpick does not — its difficulty
 * comes from which LOCK it is (the zone shrinks and the needle quickens) and
 * from the road's lockScale, because it was built before there was a band to
 * read. So the dial maps onto both, and an admin sliding it from 1 to 5 sees
 * every trial get harder including that one.
 *
 * Shell is pinned at 5 rather than the admin's own turtle: the question being
 * asked is "is this trial fair", and a rank-10 Shell would answer it for
 * somebody who has already won the game.
 */
const SHELL_FOR_TESTING = 5;
const ctxFor = (difficulty) => ({
  shell: SHELL_FOR_TESTING,
  equipped: undefined,
  lockIndex: Math.min(2, difficulty - 1),
  lockScale: difficulty >= 5 ? 0.6 : difficulty >= 4 ? 0.8 : 1,
});

/**
 * EVERY BUTTON HERE ALSO CARRIES `tt-sandbox-btn`, and that is not styling.
 * The admin panel's own test counts `.tt-admin-btn` against the three lists of
 * shortcut actions, so that a whole list going missing - the road seeders, the
 * kit grants - fails loudly rather than silently. Seventeen sandbox buttons in
 * that count would have turned a real guarantee into a number nobody could
 * reason about, so they are excluded by class instead.
 */
export default function TrialSandbox() {
  const [playing, setPlaying] = useState(null);   // trial id, or null
  const [difficulty, setDifficulty] = useState(3);
  // Remounts the trial for a replay: every trial lays its puzzle out once, so
  // a second go has to be a new component or it is the first one's board with
  // the clock already run down.
  const [run, setRun] = useState(0);
  // Hits and misses since this trial was opened. The whole point of playing a
  // minigame twenty times is to find out how often it is beatable, and
  // counting in your head is exactly the kind of measurement that turns into
  // "felt about right".
  const [tally, setTally] = useState({ hit: 0, miss: 0 });
  const [last, setLast] = useState(null);

  const open = (id) => {
    setPlaying(id);
    setTally({ hit: 0, miss: 0 });
    setLast(null);
    setRun(r => r + 1);
  };

  const onDone = (hit) => {
    setLast(hit);
    setTally(t => ({ hit: t.hit + (hit ? 1 : 0), miss: t.miss + (hit ? 0 : 1) }));
  };

  const trial = TRIALS.find(t => t.id === playing);

  return (
    <div className="tt-admin-group">
      <div className="tt-admin-label">Minigames</div>
      <div className="tt-note tt-sandbox-note">
        Play any trial with nothing at stake — no coins, no attempt, no writes.
        The dial is the difficulty band a road would deal it at.
      </div>

      <div className="tt-admin-row tt-sandbox-dial">
        {[1, 2, 3, 4, 5].map(d => (
          <button key={d}
            className={`tt-admin-btn tt-sandbox-btn${difficulty === d ? ' on' : ''}`}
            onClick={() => setDifficulty(d)}>
            Band {d}
          </button>
        ))}
      </div>

      <div className="tt-admin-row">
        {TRIALS.map(t => (
          <button key={t.id} className="tt-admin-btn tt-sandbox-btn" onClick={() => open(t.id)}>
            {t.name}
          </button>
        ))}
      </div>

      {trial && (
        <div className="tt-sandbox">
          <div className="tt-escape-meta">
            <span>{trial.name} — band {difficulty}</span>
            <span className="tt-sandbox-tally">
              {tally.hit} hit / {tally.miss} missed
            </span>
          </div>
          <div className="tt-trial-blurb">{trial.blurb}</div>

          {/* Keyed on the run, so "Again" deals a fresh puzzle rather than
              re-showing a finished one. */}
          <Trial
            key={`${trial.id}-${difficulty}-${run}`}
            id={trial.id}
            hardness={difficulty}
            ctx={ctxFor(difficulty)}
            onDone={onDone}
          />

          {last !== null && (
            <div className={`tt-sandbox-verdict ${last ? 'hit' : 'miss'}`}>
              {last ? 'Opened it' : 'Fumbled it'}
            </div>
          )}
          <div className="tt-admin-row">
            <button className="tt-admin-btn tt-sandbox-btn" onClick={() => setRun(r => r + 1)}>Again</button>
            <button className="tt-admin-btn tt-sandbox-btn" onClick={() => setPlaying(null)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
