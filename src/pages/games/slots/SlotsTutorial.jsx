import { useState } from 'react';
import TutorialShell from '../../../components/TutorialShell';
import {
  SCENES, ready, SHOWN_LINES, DEMO_PAYS, DEMO_NO_PAY,
} from './utils/slotsTour';
import {
  SYMBOLS, PAYLINES, PAYTABLE, NUM_REELS, spinReels, evaluateSpin,
} from './utils/gameLogic';
import './css/Slots.css';
import Coin from '../../../components/Coin';
import LifeRing from '../../../components/LifeRing';

/** The bet the practice spin uses — divisible by nine, so the maths is clean. */
const PRACTICE_BET = 45;

/**
 * SlotsTutorial — why the money moved, which is the only thing anybody asks.
 *
 * ── A SLOT NEEDS NO INSTRUCTIONS AND EVERY EXPLANATION ──────────────────────
 *
 * Nobody needs telling how to play it; you press the button. The confusion is
 * entirely about WHY a spin paid or did not, and it comes from three things
 * that are invisible while they happen: wins run left to right from the first
 * reel, there are nine lines rather than one, and the stake is split across
 * them before the paytable multiplies anything.
 *
 * The first of those explains almost every "but I had three!" a slot machine
 * ever produces. Three matching symbols scattered on screen is the most common
 * thing people believe they have, and it is worth nothing.
 *
 * ── THE EXAMPLES ARE JUDGED BY THE REAL EVALUATOR ───────────────────────────
 *
 * DEMO_PAYS and DEMO_NO_PAY go through the live evaluateSpin, so the scene that
 * teaches "this pays, this does not" cannot drift from what the machine would
 * actually do. Both are asserted in the tests for the same reason the Golf
 * tutorial's pairing scene is: an example that quietly stops demonstrating its
 * own rule looks completely convincing.
 *
 * No coins, no stats, no Firestore.
 */
export default function SlotsTutorial({ onClose }) {
  const [spun, setSpun] = useState(null);

  return (
    <TutorialShell
      scenes={SCENES}
      onClose={onClose}
      ready={(scene) => ready(scene, { spun: !!spun })}
      renderArt={(scene) => <Art scene={scene} />}
      afterBody={(scene) => (scene.id === 'done' && spun ? (
        <div className="tut-note">{spun.line}</div>
      ) : null)}
      takeover={(scene, { next }) => (scene.id === 'play' ? (
        <SandboxSpin
          onDone={(r) => { setSpun(r); next(); }}
          onSkip={() => { setSpun({ line: 'Skipped the spin.' }); next(); }}
        />
      ) : null)}
    />
  );
}

/** One symbol, drawn the way the cabinet draws it. */
function Sym({ id, dim }) {
  const s = SYMBOLS[id];
  if (!s) return <span style={{ opacity: 0.3 }}>·</span>;
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: 30, height: 30, fontSize: s.kind === 'emoji' ? '1.1rem' : '0.95rem',
      fontWeight: 900, color: s.color || 'inherit',
      opacity: dim ? 0.25 : 1,
    }}>
      {id === 'coin' ? <Coin title="Coin" /> : id === 'ring' ? <LifeRing /> : s.display}
    </span>
  );
}

/**
 * A 5x3 grid, optionally with some cells highlighted.
 *
 * `grid` is [reel][row], which is the shape the game uses — so the columns on
 * screen are the reels, and a payline is one row index per reel.
 */
function Grid({ grid, highlight }) {
  const lit = new Set(highlight || []);
  return (
    <div style={{ display: 'flex', gap: 3, justifyContent: 'center' }}>
      {grid.map((reel, r) => (
        <div key={r} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          {reel.map((sym, row) => (
            <div key={row} style={{
              borderRadius: 6,
              background: lit.has(`${r},${row}`) ? 'rgba(74,222,128,0.28)' : 'rgba(0,0,0,0.28)',
              border: lit.has(`${r},${row}`)
                ? '1px solid rgba(74,222,128,0.6)' : '1px solid rgba(255,255,255,0.08)',
            }}>
              <Sym id={sym} dim={highlight && !lit.has(`${r},${row}`)} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** The cells a payline covers, as "reel,row" keys. */
const lineCells = (lineIdx) =>
  PAYLINES[lineIdx].map((row, reel) => `${reel},${row}`);

function Art({ scene }) {
  if (scene.art === 'lines') {
    // Three of the nine, stacked. All nine at once is a scribble, and a
    // scribble teaches that the lines are arbitrary — the opposite of the point.
    const blank = Array.from({ length: NUM_REELS }, () => ['A', 'K', 'Q']);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {SHOWN_LINES.map(i => (
          <Grid key={i} grid={blank} highlight={lineCells(i)} />
        ))}
        <div style={{ textAlign: 'center', fontSize: '0.72rem', opacity: 0.7 }}>
          three of the nine
        </div>
      </div>
    );
  }

  if (scene.art === 'leftright') {
    /**
     * The rule that explains almost every complaint a slot produces, shown as
     * two grids with the SAME symbols on them. Both have three turtles; only
     * one of them is a win, and the difference is entirely where they sit.
     */
    const paysWin = evaluateSpin(DEMO_PAYS, PRACTICE_BET).lineWins[0];
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ textAlign: 'center' }}>
          <Grid grid={DEMO_PAYS} highlight={paysWin ? lineCells(paysWin.line) : null} />
          <div style={{ marginTop: 4, fontWeight: 800, fontSize: '0.74rem', color: '#4ade80' }}>
            Three from the first reel — pays
          </div>
        </div>
        <div style={{ textAlign: 'center' }}>
          <Grid grid={DEMO_NO_PAY} />
          <div style={{ marginTop: 4, fontWeight: 800, fontSize: '0.74rem', color: '#f87171' }}>
            Same three turtles, scattered — nothing
          </div>
        </div>
      </div>
    );
  }

  if (scene.art === 'paytable') {
    // Straight off the live PAYTABLE, so it cannot drift from the machine.
    const rows = ['turtle', 'chest', 'A'].filter(k => PAYTABLE[k]);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
        {rows.map(k => (
          <div key={k} style={{
            display: 'flex', alignItems: 'center', gap: 10,
            padding: '8px 12px', borderRadius: 10, background: 'rgba(255,255,255,0.06)',
          }}>
            <Sym id={k} />
            <span style={{ flex: 1, fontSize: '0.8rem' }}>{SYMBOLS[k].name}</span>
            <span style={{ fontSize: '0.74rem', opacity: 0.75 }}>3 → {PAYTABLE[k][0]}×</span>
            <span style={{ fontWeight: 900, color: '#fbbf24' }}>5 → {PAYTABLE[k][2]}×</span>
          </div>
        ))}
        <div style={{ textAlign: 'center', fontSize: '0.7rem', opacity: 0.7 }}>
          × the LINE bet, which is your stake ÷ 9
        </div>
      </div>
    );
  }

  // done
  return <Grid grid={DEMO_PAYS} highlight={lineCells(1)} />;
}

/**
 * ── A REAL SPIN ON THE REAL REELS ───────────────────────────────────────────
 *
 * Deliberately NOT SlotsGame. That screen has the animation, the jackpot, the
 * bonus round, bet selection and coin settlement. What this shares is the part
 * that decides the outcome: spinReels and evaluateSpin.
 *
 * IT SHOWS THE WINNING LINE. The live cabinet does too, but only for a moment
 * and in the middle of a celebration — here it stays on screen, because "which
 * line was that?" is the question the whole tutorial is answering.
 */
function SandboxSpin({ onDone, onSkip }) {
  const [grid, setGrid] = useState(null);
  const [win, setWin] = useState(null);
  const [spins, setSpins] = useState(0);

  const spin = () => {
    const { grid: g } = spinReels(PRACTICE_BET);
    const result = evaluateSpin(g, PRACTICE_BET);
    const best = result.lineWins[0] || null;
    setGrid(g);
    setWin(best);
    setSpins(n => n + 1);
    onDone({
      /**
       * `totalWin`, NOT `total`. evaluateSpin returns lineWins, the counts and
       * `totalWin` — there is no `total` on it, so the first version of this
       * line rendered "Your last spin paid undefined". Nothing threw; the only
       * way to see it was to read the return shape.
       */
      line: best
        ? `Your last spin paid ${result.totalWin} — ${best.count} ${SYMBOLS[best.symbol]?.name || best.symbol}s on one line.`
        : 'Most spins pay nothing. That is the machine working normally.',
    });
  };

  return (
    <div className="tut-wrap">
      <div className="tut">
        <div className="tut-head">
          <span className="tut-n">Practice spin · stake {PRACTICE_BET}</span>
          <button className="tut-skip" onClick={onSkip}>
            {spins ? 'Done' : 'Skip the spin'}
          </button>
        </div>

        <div style={{ minHeight: 116, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {grid
            ? <Grid grid={grid} highlight={win ? lineCells(win.line) : null} />
            : <span style={{ opacity: 0.5, fontSize: '0.85rem' }}>Press spin</span>}
        </div>

        <div className="tut-body" style={{ minHeight: '3em' }}>
          {!grid ? `Your ${PRACTICE_BET} is split across nine lines — 5 a line.`
            : win
              ? `${win.count} ${SYMBOLS[win.symbol]?.name || win.symbol}s from the first reel, on the highlighted line. Paid ${win.amount}.`
              : 'Nothing on any of the nine lines. Most spins look like this — spin again.'}
        </div>

        <button className="golf-btn primary tut-go" onClick={spin}>
          {spins ? 'Spin again' : 'Spin'}
        </button>
      </div>
    </div>
  );
}
