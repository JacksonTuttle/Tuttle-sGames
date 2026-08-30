import { useState } from 'react';
import TutorialShell from '../../../components/TutorialShell';
import { SCENES, ready, COME_OUT, FACES_FOR } from './utils/crapsTour';
import { createInitialState, placeBet, resolveRoll, rollDice } from './utils/gameLogic';
import './css/Craps.css';

/**
 * CrapsTutorial — one bet, three rules, then a real Pass Line to see through.
 *
 * ── CRAPS IS THE GAME MOST LIKELY TO BE PLAYED BLIND ────────────────────────
 *
 * The felt has a Field, Place bets, Hardways, Come, Don't Come, Any Seven, Any
 * Craps, a Horn and odds behind most of them. All of it real, all of it on
 * screen at once, and no way for somebody arriving cold to tell which part is
 * the game and which parts are decoration. So they tap something, money moves
 * for reasons they cannot follow, and they file it under "slot machine with
 * dice".
 *
 * SO THE TUTORIAL TEACHES EXACTLY ONE BET. The Pass Line IS craps; everything
 * else sits on top of it, and somebody who understands it can sit down and play
 * properly for an hour without touching the rest. Teaching all of it would be
 * teaching none of it.
 *
 * ── AND THE REAL TABLE DECIDES WHAT HAPPENS ─────────────────────────────────
 *
 * The practice bet runs through the live createInitialState, placeBet and
 * resolveRoll with real dice. Simulating the outcome by hand would be easy and
 * would risk teaching the one thing this tutorial exists to correct — what a 7
 * does before and after a point — with total confidence and no way to notice.
 *
 * No coins, no stats, no Firestore.
 */
export default function CrapsTutorial({ onClose }) {
  const [outcome, setOutcome] = useState(null);

  return (
    <TutorialShell
      scenes={SCENES}
      onClose={onClose}
      ready={(scene) => ready(scene, { resolved: !!outcome })}
      renderArt={(scene) => <Art scene={scene} />}
      afterBody={(scene) => (scene.id === 'done' && outcome ? (
        <div className="tut-note">{outcome.line}</div>
      ) : null)}
      takeover={(scene, { next }) => (scene.id === 'play' ? (
        <SandboxPass
          onDone={(r) => { setOutcome(r); next(); }}
          onSkip={() => { setOutcome({ line: 'Skipped the roll.' }); next(); }}
        />
      ) : null)}
    />
  );
}

const PIP_PATTERNS = {
  1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
};

/** One die, using the live table's own pip markup so it looks like the game. */
function Die({ value }) {
  const on = new Set(PIP_PATTERNS[value] || []);
  return (
    <div className="craps-die">
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className={`craps-pip${on.has(i) ? ' on' : ''}`} />
      ))}
    </div>
  );
}

function Dice({ total }) {
  const [a, b] = FACES_FOR[total] || [1, 1];
  return (
    <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }}>
      <Die value={a} /><Die value={b} />
    </div>
  );
}

const TONE = { win: '#4ade80', lose: '#f87171', point: '#fbbf24' };

function Art({ scene }) {
  if (scene.art === 'comeout') {
    /**
     * All three outcomes of the first roll on one screen, because the rule is
     * only confusing in comparison — 7 wins here and loses later, and seeing
     * the three groups together is what makes the second half land.
     */
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {COME_OUT.map(({ totals, label, tone }) => (
          <div key={label} style={{ textAlign: 'center' }}>
            <div style={{ fontWeight: 900, color: TONE[tone], fontSize: '0.9rem' }}>
              {totals.join(', ')}
            </div>
            <div style={{ fontSize: '0.74rem', opacity: 0.8 }}>{label}</div>
          </div>
        ))}
      </div>
    );
  }

  if (scene.art === 'point') {
    return (
      <div style={{ textAlign: 'center' }}>
        <Dice total={6} />
        <div style={{ marginTop: 8, fontWeight: 900, color: TONE.point }}>
          Six is now the point
        </div>
        <div style={{ fontSize: '0.74rem', opacity: 0.8, marginTop: 2 }}>
          Roll another six before a seven
        </div>
      </div>
    );
  }

  if (scene.art === 'seven') {
    return (
      <div className="tut-choices" style={{ alignItems: 'flex-start' }}>
        <div style={{ textAlign: 'center' }}>
          <Dice total={7} />
          <div style={{ marginTop: 8, fontWeight: 900, color: TONE.win }}>First roll</div>
          <div style={{ fontSize: '0.74rem', opacity: 0.8 }}>Seven wins</div>
        </div>
        <div style={{ textAlign: 'center' }}>
          <Dice total={7} />
          <div style={{ marginTop: 8, fontWeight: 900, color: TONE.lose }}>After a point</div>
          <div style={{ fontSize: '0.74rem', opacity: 0.8 }}>The same seven loses</div>
        </div>
      </div>
    );
  }

  // table / done
  return (
    <div style={{ textAlign: 'center' }}>
      <Dice total={7} />
      <div style={{ marginTop: 10, fontWeight: 900, color: TONE.win }}>The Pass Line</div>
      <div style={{ fontSize: '0.78rem', opacity: 0.8, marginTop: 4 }}>
        One bet, and the best odds on the table
      </div>
    </div>
  );
}

/**
 * ── A REAL PASS LINE BET, SEEN THROUGH TO THE END ───────────────────────────
 *
 * Deliberately NOT CrapsGame. That screen is the whole felt with every bet on
 * it, coin stakes and a settlement path, and the point here is one bet followed
 * from the come-out to the moment it resolves.
 *
 * IT GATES ON RESOLUTION, NOT ON A ROLL. A point can take a dozen rolls to
 * settle, and letting somebody move on mid-point would skip precisely the half
 * this scene exists for: the waiting, and what a seven does to it.
 */
function SandboxPass({ onDone, onSkip }) {
  const [state, setState] = useState(() => placeBet(createInitialState(), 'passLine', 10));
  const [log, setLog] = useState([]);
  const [done, setDone] = useState(false);

  const roll = () => {
    if (done) return;
    const { d1, d2 } = rollDice();
    const total = d1 + d2;
    const before = state;
    /**
     * resolveRoll returns { state, events, netPayout, staked } — NOT the next
     * state. Treating its return value as the state directly would have left
     * `phase` undefined for ever, so the table would have sat on the come-out
     * roll indefinitely and the point half of this tutorial — the half it
     * exists for — would never have been reachable.
     */
    const { state: next, events } = resolveRoll(before, d1, d2);

    // What the table did, in the words this tutorial has been using.
    const wonEvent = events?.find(e => e.type === 'passLine' && e.result === 'win');
    const lostEvent = events?.find(e => e.type === 'passLine' && e.result === 'lose');
    let note;
    if (wonEvent) {
      note = before.phase === 'comeOut'
        ? `Seven on the first roll — that wins straight away.`
        : `${total} again, before a seven. That wins.`;
    } else if (lostEvent) {
      // On a crapless table the come-out cannot lose, so this is always the
      // seven after a point. See the note at the top of crapsTour.js.
      note = 'Seven, after the point. That loses.';
    } else if (before.phase === 'comeOut' && next.phase === 'point') {
      note = `${total} is the point now. Roll it again before a seven.`;
    } else {
      note = `${total} — nothing happens, roll again.`;
    }

    setLog(l => [...l, { total, note, d1, d2 }]);
    setState(next);

    if (wonEvent || lostEvent) {
      setDone(true);
      onDone({
        line: wonEvent
          ? 'Your Pass Line bet won — that is the whole game.'
          : 'That one lost. The Pass Line still has the best odds on the table.',
      });
    }
  };

  const last = log[log.length - 1];

  return (
    <div className="tut-wrap">
      <div className="tut">
        <div className="tut-head">
          <span className="tut-n">
            {state.phase === 'comeOut' ? 'Come-out roll' : `Point is ${state.point}`}
          </span>
          <button className="tut-skip" onClick={onSkip}>Skip the roll</button>
        </div>

        {last ? <Dice total={last.total} /> : <Dice total={7} />}

        <div className="tut-body" style={{ minHeight: '3em' }}>
          {last ? last.note : 'Your bet is on the Pass Line. Roll the dice.'}
        </div>

        {log.length > 1 && (
          <div style={{ textAlign: 'center', fontSize: '0.72rem', opacity: 0.6 }}>
            Rolled so far: {log.map(l => l.total).join(' · ')}
          </div>
        )}

        {!done && (
          <button className="golf-btn primary tut-go" onClick={roll}>
            {log.length ? 'Roll again' : 'Roll the dice'}
          </button>
        )}
      </div>
    </div>
  );
}
