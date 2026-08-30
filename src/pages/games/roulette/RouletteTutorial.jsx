import { useState } from 'react';
import TutorialShell from '../../../components/TutorialShell';
import {
  SCENES, ready, PRACTICE_BETS, POCKET_COUNT, RED_POCKETS,
} from './utils/rouletteTour';
import {
  createInitialState, placeBet, resolveSpin, spinWheel,
  straightZone, outsideZone, numberColor, PAYOUTS,
} from './utils/gameLogic';
import './css/Roulette.css';

/**
 * RouletteTutorial — the board is two games, and which one you tapped.
 *
 * ── WHAT ROULETTE ACTUALLY NEEDS EXPLAINED ──────────────────────────────────
 *
 * Not the wheel. Everybody understands the wheel. What nobody arrives knowing
 * is that the layout is TWO DIFFERENT GAMES printed in the same style, side by
 * side, with no hint that one of them is eighteen times less likely than the
 * other — and that choosing between them is the only real decision roulette
 * offers.
 *
 * Then the green zero, which is the entire house edge in one fact: red is NOT
 * half the wheel, and 0 or 00 beats every outside bet at once.
 *
 * ── EVERY NUMBER ON SCREEN COMES FROM THE REAL PAYOUT TABLE ─────────────────
 *
 * PAYOUTS and numberColor are the live ones, and the practice spin goes through
 * the real placeBet, spinWheel and resolveSpin. Writing "35 to 1" as a string
 * would be right until somebody tuned the table, and then the tutorial would
 * teach the old number with complete confidence.
 *
 * No coins, no stats, no Firestore.
 */
export default function RouletteTutorial({ onClose }) {
  const [result, setResult] = useState(null);

  return (
    <TutorialShell
      scenes={SCENES}
      onClose={onClose}
      ready={(scene) => ready(scene, { spun: !!result })}
      renderArt={(scene) => <Art scene={scene} />}
      afterBody={(scene) => (scene.id === 'done' && result ? (
        <div className="tut-note">{result.line}</div>
      ) : null)}
      takeover={(scene, { next }) => (scene.id === 'play' ? (
        <SandboxSpin
          onDone={(r) => { setResult(r); next(); }}
          onSkip={() => { setResult({ line: 'Skipped the spin.' }); next(); }}
        />
      ) : null)}
    />
  );
}

/** A pocket drawn the way the live board draws one. */
function Pocket({ pocket, big }) {
  const colour = numberColor(pocket);
  const bg = colour === 'red' ? '#b3252b' : colour === 'green' ? '#1a7a4c' : '#1c1f27';
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: big ? 64 : 36, height: big ? 64 : 36, borderRadius: '50%',
      background: bg, color: '#fff', fontWeight: 900,
      fontSize: big ? '1.4rem' : '0.85rem',
      border: '1px solid rgba(255,255,255,0.25)',
    }}>
      {pocket}
    </span>
  );
}

function Art({ scene }) {
  if (scene.art === 'odds') {
    /**
     * The comparison as two numbers rather than two sentences. The payouts come
     * from the live PAYOUTS table and the chances from the pocket count, so the
     * arithmetic on screen is the arithmetic of the game.
     */
    const rows = [
      { what: 'Red or black', wins: `${RED_POCKETS} of ${POCKET_COUNT}`, pays: `${PAYOUTS.outside.red} to 1`, tone: '#4ade80' },
      { what: 'One number', wins: `1 of ${POCKET_COUNT}`, pays: `${PAYOUTS.straight} to 1`, tone: '#fbbf24' },
    ];
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}>
        {rows.map(r => (
          <div key={r.what} style={{
            display: 'flex', alignItems: 'center', gap: 10,
            padding: '10px 12px', borderRadius: 10, background: 'rgba(255,255,255,0.06)',
          }}>
            <span style={{ flex: 1, fontWeight: 800, fontSize: '0.85rem' }}>{r.what}</span>
            <span style={{ fontSize: '0.78rem', opacity: 0.85 }}>wins {r.wins}</span>
            <span style={{ fontWeight: 900, color: r.tone }}>{r.pays}</span>
          </div>
        ))}
      </div>
    );
  }

  if (scene.art === 'zero') {
    return (
      <div style={{ textAlign: 'center' }}>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
          <Pocket pocket="0" big /><Pocket pocket="00" big />
        </div>
        <div style={{ marginTop: 10, fontWeight: 900, color: '#f87171' }}>
          Every outside bet loses
        </div>
      </div>
    );
  }

  // two / done
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
        {['1', '2', '3', '4', '5', '6'].map(p => <Pocket key={p} pocket={p} />)}
      </div>
      <div style={{ marginTop: 10, fontSize: '0.78rem', opacity: 0.8 }}>
        Inside: one number. Outside: half the board at once.
      </div>
    </div>
  );
}

/**
 * ── A REAL SPIN, WITH THE CHOICE NARROWED TO THREE ──────────────────────────
 *
 * Deliberately NOT RouletteGame. That screen is the full layout with every
 * split, street and corner on it, plus coin stakes — and offering all of that
 * here would reproduce the exact problem this tutorial exists to solve.
 *
 * Three bets: red, black, and one single number. That is enough to feel the
 * difference the tutorial has just described, and small enough to choose from
 * without reading a board.
 */
function SandboxSpin({ onDone, onSkip }) {
  const [pick, setPick] = useState(null);
  const [spun, setSpun] = useState(null);

  const spin = () => {
    if (!pick || spun) return;
    const bet = PRACTICE_BETS.find(b => b.id === pick);
    const zone = bet.kind === 'outside' ? outsideZone(bet.key) : straightZone(bet.key);
    const state = placeBet(createInitialState(), zone, 10);
    const pocket = spinWheel();
    const { events } = resolveSpin(state, pocket);
    const won = events.some(e => e.result === 'win');
    const paid = events.find(e => e.result === 'win')?.amount || 0;

    setSpun({ pocket, won, paid });
    onDone({
      line: won
        ? `${pocket} — ${bet.label} won, and paid ${paid} for a stake of 10.`
        : numberColor(pocket) === 'green'
          ? `${pocket}. Green beats every outside bet — that is the house edge.`
          : `${pocket}. ${bet.label} lost that one.`,
    });
  };

  return (
    <div className="tut-wrap">
      <div className="tut">
        <div className="tut-head">
          <span className="tut-n">Practice spin</span>
          <button className="tut-skip" onClick={onSkip}>Skip the spin</button>
        </div>

        <div style={{ textAlign: 'center', minHeight: 76 }}>
          {spun
            ? <Pocket pocket={spun.pocket} big />
            : <div style={{ opacity: 0.5, fontSize: '0.85rem', paddingTop: 24 }}>
                The wheel is waiting
              </div>}
        </div>

        <div className="tut-body">
          {spun
            ? (spun.won ? `It paid ${spun.paid}.` : 'Not that time.')
            : 'Put it on a colour, or on the single 7.'}
        </div>

        <div className="tut-choices">
          {PRACTICE_BETS.map(b => (
            <button
              key={b.id}
              className={`tut-choice${pick === b.id ? ' on' : ''}`}
              disabled={!!spun}
              onClick={() => setPick(b.id)}
            >
              {b.label}
              <div style={{ fontSize: '0.68rem', opacity: 0.7, fontWeight: 600 }}>{b.blurb}</div>
            </button>
          ))}
        </div>

        {!spun && (
          <button
            className="golf-btn primary tut-go"
            disabled={!pick}
            onClick={spin}
          >
            {pick ? 'Spin' : 'Pick one first'}
          </button>
        )}
      </div>
    </div>
  );
}
