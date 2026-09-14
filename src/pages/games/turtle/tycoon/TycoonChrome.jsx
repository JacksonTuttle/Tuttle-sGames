/**
 * TycoonChrome — the frame the tycoon screens sit in.
 *
 * The header/back/coins shell, the progress bars, the switch between the two
 * halves of the game, and the tutorial coach. None of it knows anything about
 * a turtle; it is the furniture, and it moved out of TurtleTycoonGame because
 * a fourteen-hundred-line file holding sixteen components is a file you scroll
 * rather than read.
 */
import RulesButton from '../../../../components/RulesButton';
import Turtle from '../../../../components/Turtle';
import TurtleRules from '../TurtleRules';
import { TUT_TOTAL } from '../../../../utils/turtle/turtleTutorial';
import { num as n } from '../../../../utils/format';
import '../../dailyGolf/css/DailyGolf.css';

import Coin from '../../../../components/Coin';
/** The frame every state shares. */
export function Screen({ children, onBack, coins }) {
  return (
    <div className="dg-screen tt-screen">
      <div className="dg-header">
        <button aria-label="Back" className="dg-back-btn" onClick={onBack}>&#8592;</button>
        <h2>Turtle Traveler Tycoon</h2>
        <RulesButton title="Turtle Traveler Tycoon"><TurtleRules /></RulesButton>
      </div>
      {typeof coins === 'number' && <div className="tt-coins"><Coin /> {n(coins)}</div>}
      <div className="dg-scroll tt-scroll">{children}</div>
    </div>
  );
}

export function ProgressBar({ value, tone = 'idle' }) {
  const pct = Math.max(0, Math.min(1, value || 0)) * 100;
  return (
    <div className={`tt-bar tt-bar-${tone}`}>
      <div className="tt-bar-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

/**
 * THE COACH — one instruction at a time, pinned to the top of the screen.
 *
 * A bar rather than a modal, and that is the whole design. Everything in this
 * game is on a real clock: a player who taps the wrong thing first waits two
 * hours to find out, which is exactly when a tutorial earns its place. But a
 * modal that has to be dismissed before you can touch anything teaches the
 * dismissing, not the game. A bar leaves every control live, so the step is
 * read and then DONE rather than read and then remembered.
 *
 * It offers to switch tabs rather than telling you which tab to press, and
 * only when you are not already on the right one — "go to Upgrades" while
 * Upgrades is open is noise, and noise is what makes people close a tutorial.
 */
/**
 * THE TWO HALVES, SIDE BY SIDE AT THE TOP.
 *
 * This is navigation, not a tab strip, and it is deliberately not styled like
 * the row below it. The tabs inside the turtle half switch between panels of
 * one game; this switches between two games that happen to share a document,
 * and the tycoon's whole premise is that they are equals — one converts time
 * into coins and the other converts attention.
 *
 * IT IS SHOWN BEFORE THE TIGER IS AWAKE, which is worth being explicit about
 * because the hunt is otherwise carefully kept out of a new player's way. What
 * sits behind it until the first quest comes home is one line saying something
 * is watching the camp — no upgrades, no numbers, nothing to learn. That is
 * foreshadowing rather than a second system landing on somebody who is still
 * working out the satchel, and losing it would make the tiger arrive from
 * nowhere.
 *
 * LABELLED BY ANIMAL RATHER THAN BY NAME, which is the opposite of what is
 * tempting. "Shelly" and "Rajah" read beautifully to the person who chose them
 * and tell nobody which half of the game a button leads to — least of all the
 * player who named a tiger "Shelby" two months ago. Both names are already the
 * first thing inside their own half; this is a signpost, and a signpost says
 * where the road goes.
 */
export function HalfSwitch({ half, onPick }) {
  const halves = [
    ['turtle', '🐢', 'Turtle'],
    ['tiger', '🐯', 'Tiger'],
  ];
  return (
    <div className="tt-halves" role="tablist" aria-label="Turtle or tiger">
      {halves.map(([id, icon, label]) => (
        <button key={id} role="tab" aria-selected={half === id}
          className={`tt-half ${half === id ? 'on' : ''}`} onClick={() => onPick(id)}>
          <span className="tt-half-icon">{icon}</span>
          <span className="tt-half-name">{label}</span>
        </button>
      ))}
    </div>
  );
}

export function Coach({ step, onGo, onSkip, activeTab }) {
  const elsewhere = step.tab !== activeTab;
  return (
    <div className="tt-coach">
      <div className="tt-coach-head">
        <span className="tt-coach-n">Step {step.n} of {TUT_TOTAL}</span>
        <button className="tt-coach-skip" onClick={onSkip}
          aria-label="Skip the walkthrough">Skip</button>
      </div>
      <div className="tt-coach-title">{step.title}</div>
      <p className="tt-coach-body">{step.body}</p>
      {elsewhere && (
        <button className="tt-coach-go" onClick={onGo}>
          Take me there
        </button>
      )}
    </div>
  );
}
