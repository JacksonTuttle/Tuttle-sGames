import { useState, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import RulesButton from '../../../components/RulesButton';
import CrapsTutorial from './CrapsTutorial';
import { CrapsRules } from './CrapsHowToPlay';
import { listenUserCoins, STARTING_COINS } from '../../../utils/economy/coins';
import { useTableFunds } from '../../../hooks/useTableFunds';
import { settleCrapsRoll } from '../../../utils/casino/craps';
import { logCoins } from '../../../utils/economy/coinLog';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { playCardDrawSound, playBJWinSound, playBJLoseSound } from '../../../utils/sound';
import { announce, announceSequence } from '../../../utils/announcer';
import { getAnnouncerEnabled, setAnnouncerEnabled } from '../../../utils/preferences';
import { BET_DENOMINATIONS } from '../blackjack/utils/gameLogic';
import {
  CHIP_COLORS, CHIP_TEXT_COLORS, chipColorForAmount, chipTextColorForAmount,
} from '../../../utils/casino/chipLooks';
import {
  createInitialState, placeBet, addOdds, removeBet, clearAllBets, totalAtRisk, resolveRoll, rollDice,
  numberCallLine, PLACE_NUMBERS, HARDWAY_NUMBERS, HARDWAY_ODDS,
} from './utils/gameLogic';
import DiceRollOverlay from './components/DiceRollOverlay';
import '../golf/css/Golf.css';
import './css/Craps.css';
import PayoutRefused from '../../../components/PayoutRefused';

import Coin from '../../../components/Coin';
import { coinText } from '../../../utils/coinText';
// Same casino-chip palette as Blackjack, kept local — small and self-contained
// enough that a shared module would be more indirection than it's worth.

const PIP_PATTERNS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function Die({ value }) {
  const active = new Set(PIP_PATTERNS[value] || []);
  return (
    <div className="craps-die">
      {Array.from({ length: 9 }, (_, i) => <span key={i} className={`craps-pip${active.has(i) ? ' on' : ''}`} />)}
    </div>
  );
}

function Chip({ amount }) {
  return (
    <span className="craps-chip" style={{ '--chip-color': chipColorForAmount(amount), color: chipTextColorForAmount(amount) }}>
      {amount}
    </span>
  );
}

function BetSpot({ label, sub, amount, onClick, onRemove, highlight, disabled, className, puck }) {
  return (
    <div className={`craps-spot${highlight ? ' highlight' : ''}${className ? ` ${className}` : ''}`}>
      <button className="craps-spot-main" onClick={onClick} disabled={disabled}>
        <span className="craps-spot-label">{label}</span>
        {sub && <span className="craps-spot-sub">{sub}</span>}
        {amount > 0 && <Chip amount={amount} />}
      </button>
      {puck && <div className="craps-puck on">ON</div>}
      {onRemove && amount > 0 && (
        <button className="craps-spot-remove" onClick={onRemove} disabled={disabled} aria-label={`Remove ${label} bet`} title={`Remove ${label} bet`}>
          ×
        </button>
      )}
    </div>
  );
}

// Place-number row mixes numerals and spelled-out words (SIX/NINE), matching
// the felt-printed style on a real table.
const PLACE_LABELS = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: 'SIX',
  8: '8', 9: 'NINE', 10: '10', 11: '11', 12: '12',
};

function sumArr(arr) { return arr.reduce((s, e) => s + e.amount + (e.odds || 0), 0); }

// Builds the announcer's line-up for one resolved roll, using the phase/point
// captured right before the roll (prevPhase/prevPoint) plus the resolved
// state/events — dealer calls the number first, then whatever it means for
// the line (point set, point made, seven-out, or a natural winner).
function buildResultLines({ d1, d2, prevPhase, prevPoint, nextState, events }) {
  const total = d1 + d2;
  const isHard = d1 === d2;
  const lines = [];

  if (total === 7) {
    if (prevPhase === 'comeOut') {
      lines.push('Seven! Front line winner!');
    } else {
      lines.push('Seven out! Line away!');
      if (events.some(e => (e.type === 'dontPass' || e.type === 'dontCome') && e.result === 'win')) {
        lines.push("Pay the Don'ts!");
      }
      lines.push('Same shooter, coming out!');
    }
  } else if (prevPhase === 'point' && total === prevPoint) {
    lines.push(numberCallLine(total, isHard));
    lines.push('Winner! Front line winner!');
    lines.push('Same shooter, coming out!');
  } else if (prevPhase === 'comeOut' && nextState.phase === 'point') {
    lines.push(numberCallLine(total, isHard));
    lines.push(`Point is ${total}!`);
  } else {
    lines.push(numberCallLine(total, isHard));
  }
  return lines;
}

export default function CrapsGame() {
  const navigate = useNavigate();
  const user = auth.currentUser;
  const myUid = user?.uid;

  const [game, setGame] = useState(createInitialState);
  const [chip, setChip] = useState(BET_DENOMINATIONS[0]);
  const [rolling, setRolling] = useState(false);
  const [diceShown, setDiceShown] = useState([1, 1]);
  const [pendingRoll, setPendingRoll] = useState(null);
  const [flash, setFlash] = useState(null); // { kind: 'win'|'lose', title, sub, id }
  // The moment a settlement was refused, for PayoutRefused below.
  const [refusedAt, setRefusedAt] = useState(null);
  const [coinsData, setCoinsData] = useState({ coins: STARTING_COINS, lastBonusDate: null, bonusStreak: 0 });
  const [voiceOn, setVoiceOn] = useState(getAnnouncerEnabled);

  useEffect(() => {
    if (!flash) return undefined;
    const t = setTimeout(() => setFlash(null), 2600);
    return () => clearTimeout(t);
  }, [flash?.id]);

  useEffect(() => {
    if (!myUid) return undefined;
    return listenUserCoins(myUid, setCoinsData);
  }, [myUid]);

  useEffect(() => {
    if (!myUid) return;
    setActiveGame(myUid, { game: 'craps', status: 'playing' });
    return () => clearActiveGame(myUid);
  }, [myUid]);

  // Opening call, once per visit — same idea as a dealer greeting a fresh table.
  useEffect(() => { announce('Place your bets!'); }, []);

  const toggleVoice = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    setAnnouncerEnabled(next);
    if (!next) window.speechSynthesis?.cancel();
  };

  const atRisk = totalAtRisk(game);
  // NOT coinsData.coins. For a full round trip after a losing roll the
  // listener is still showing the PRE-roll balance, and a player betting
  // against it stakes coins they have already lost — which the rules refuse,
  // silently handing the loss back. See useTableFunds.
  const { spendable, track } = useTableFunds(coinsData.coins);
  const canAfford = (amount) => atRisk + amount <= spendable;

  const handleBet = (betType, key) => {
    if (rolling || !canAfford(chip)) return;
    setGame(g => placeBet(g, betType, chip, key));
  };
  const handleOdds = (betType, key) => {
    if (rolling || !canAfford(chip)) return;
    setGame(g => addOdds(g, betType, chip, key));
  };
  const handleRemove = (betType, key) => {
    if (rolling) return;
    setGame(g => removeBet(g, betType, key));
  };
  const handleClear = () => { if (!rolling) setGame(g => clearAllBets(g)); };

  // The outcome is decided immediately (same fairness as the old tick-based
  // reveal, just applied to state after the animation instead of before it)
  // — DiceRollOverlay is purely the dramatic reveal of an already-resolved roll.
  const handleRoll = useCallback(() => {
    if (rolling || atRisk <= 0) return;
    setRolling(true);
    playCardDrawSound();
    announceSequence(['No more bets!', 'Dice are in the air!']);
    const { d1, d2 } = rollDice();
    const { state: nextState, events, netPayout, staked } = resolveRoll(game, d1, d2);
    setPendingRoll({ rollId: Math.random(), d1, d2, events, netPayout, staked, nextState, prevPhase: game.phase, prevPoint: game.point });
  }, [rolling, atRisk, game]);

  const handleRollDone = useCallback((pr) => {
    if (!pr) { setRolling(false); return; }
    setDiceShown([pr.d1, pr.d2]);
    setGame(pr.nextState);
    if (pr.netPayout > 0) {
      playBJWinSound();
      setFlash({ kind: 'win', title: 'YOU WON', sub: `+${pr.netPayout} 🪙`, id: Date.now() });
    } else if (pr.netPayout < 0) {
      playBJLoseSound();
      setFlash({ kind: 'lose', title: 'YOU LOST', sub: `${pr.netPayout} 🪙`, id: Date.now() });
    }
    // Resolves to whether the coins moved; a refusal is already in the error
    // log with its cause, and this is the half the player sees.
    if (myUid && pr.netPayout !== 0) {
      const answer = settleCrapsRoll(myUid, pr.netPayout);
      answer.then(ok => { if (ok === false) setRefusedAt(Date.now()); });
      // Held against the purse until the coins have actually moved, so the
      // next bets cannot be placed on the strength of a loss still in flight.
      track(pr.netPayout, answer);
    }
    // Logged separately from the settlement, and without its `!== 0` guard: a
    // roll that resolved bets and came out level is a round that happened, and
    // a tracker that quietly drops the pushes reports a losing streak as worse
    // than it was. Rolls where nothing came down stake nothing and log nothing.
    if (myUid) logCoins({ uid: myUid, source: 'craps', stake: pr.staked, amount: pr.netPayout, detail: `${pr.d1}+${pr.d2} = ${pr.d1 + pr.d2}` });
    announceSequence(buildResultLines(pr));
    setRolling(false);
    setPendingRoll(null);
  }, [myUid, track]);

  const comePoints = game.bets.come.filter(e => e.point != null);
  const dontComePoints = game.bets.dontCome.filter(e => e.point != null);

  return (
    <div className="golf-container golf-game-screen craps-scope">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Craps</h2>
        <button
          className="craps-voice-btn"
          onClick={toggleVoice}
          title={voiceOn ? 'Turn off dealer voice' : 'Turn on dealer voice'}
          aria-label={voiceOn ? 'Turn off dealer voice' : 'Turn on dealer voice'}
          style={{ marginLeft: 'auto' }}
        >
          {voiceOn ? '🔊' : '🔇'}
        </button>
        <span style={{ marginRight: 8 }}>
          <RulesButton title="How to Play Craps" tutorial={CrapsTutorial} gameKey="craps"><CrapsRules /></RulesButton>
        </span>
        <div style={{ textAlign: 'right' }}>
          <div className="craps-coins"><Coin /> {coinsData.coins}</div>
        </div>
      </div>

      <div className="craps-body">
        <div className="craps-felt">
          <div className="craps-felt-banner">
            <span className="craps-felt-title">Crapless Craps</span>
            <span className="craps-felt-sub">{game.phase === 'point' ? `Point is ${game.point}` : 'Come-Out Roll'}</span>
            {game.phase !== 'point' && <div className="craps-puck off">OFF</div>}
          </div>

          {/*
            TWO WRAPPERS THAT ARE NOT BOXES ON A PHONE.

            Both carry `display: contents` by default, so on every width this
            game is actually played at they contribute no box of their own and
            their children are laid out by .craps-felt exactly as they were
            before these divs existed. They only become real columns inside the
            1024px media query in Craps.css.

            They exist because a desktop craps table genuinely did not fit:
            measured at 1440x900 the felt is 737px tall inside a 708px
            scroller, so the FIELD bet — a one-tap bet, the most-used on a real
            table — sat below the fold while 680px of window went unused on
            either side. CSS alone could not fix that. Grid auto-placement
            staircases when children are assigned to columns individually, and
            two of these rows (the odds row and the come points) only exist in
            some phases, so nth-child rules and grid-template-areas would both
            have gone wrong as soon as somebody made a come bet.
          */}
          <div className="craps-felt-col craps-col-line">
            <div className="craps-passline-row">
              <BetSpot label="Don't Pass Bar" amount={game.bets.dontPass.amount} disabled={rolling || game.phase === 'point'} onClick={() => handleBet('dontPass')} />
              <BetSpot label="Pass Line" amount={game.bets.passLine.amount} disabled={rolling || game.phase === 'point'} highlight={game.point != null} onClick={() => handleBet('passLine')} />
            </div>

            {game.phase === 'point' && (game.bets.passLine.amount > 0 || game.bets.dontPass.amount > 0) && (
              <div className="craps-odds-row">
                {game.bets.passLine.amount > 0 && (
                  <button className="golf-btn small" disabled={rolling} onClick={() => handleOdds('passLine')}>
                    + Pass Odds {game.bets.passLine.odds > 0 ? `(${game.bets.passLine.odds})` : ''}
                  </button>
                )}
                {game.bets.dontPass.amount > 0 && (
                  <button className="golf-btn small" disabled={rolling} onClick={() => handleOdds('dontPass')}>
                    + Lay Odds {game.bets.dontPass.odds > 0 ? `(${game.bets.dontPass.odds})` : ''}
                  </button>
                )}
              </div>
            )}

            <div className="craps-dice-row">
              <div className="craps-history">
                {game.history.slice(-6).map((h, i) => (
                  <span key={i} className={`craps-history-chip${h.total === 7 ? ' seven' : ''}`}>{h.total}</span>
                ))}
              </div>
              <div className="craps-dice">
                <Die value={diceShown[0]} />
                <Die value={diceShown[1]} />
              </div>
            </div>

            <div className={`craps-place-row${game.phase !== 'point' ? ' off' : ''}`}>
              {PLACE_NUMBERS.map(n => (
                <BetSpot
                  key={n} label={PLACE_LABELS[n]} sub="Place" amount={game.bets.place[n]} disabled={rolling}
                  onClick={() => handleBet('place', n)} onRemove={() => handleRemove('place', n)}
                  puck={game.point === n}
                />
              ))}
            </div>

            <div className="craps-come-row">
              <BetSpot
                label="Come" amount={sumArr(game.bets.come.filter(e => e.point == null))} disabled={rolling}
                onClick={() => handleBet('come')} onRemove={() => handleRemove('come')}
              />
              <BetSpot
                label="Don't Come Bar" amount={sumArr(game.bets.dontCome.filter(e => e.point == null))} disabled={rolling}
                onClick={() => handleBet('dontCome')} onRemove={() => handleRemove('dontCome')}
              />
            </div>

            {(comePoints.length > 0 || dontComePoints.length > 0) && (
              <div className="craps-come-points">
                {comePoints.map(e => (
                  <button key={`c${e.point}`} className="craps-come-point" disabled={rolling} onClick={() => handleOdds('come', e.point)}>
                    <span className="craps-come-point-num">{e.point}</span>
                    <Chip amount={e.amount} />
                    {e.odds > 0 && <span className="craps-odds-tag">+{e.odds} odds</span>}
                  </button>
                ))}
                {dontComePoints.map(e => (
                  <button key={`dc${e.point}`} className="craps-come-point dont" disabled={rolling} onClick={() => handleOdds('dontCome', e.point)}>
                    <span className="craps-come-point-num">{e.point}</span>
                    <Chip amount={e.amount} />
                    {e.odds > 0 && <span className="craps-odds-tag">+{e.odds} lay</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="craps-felt-col craps-col-prop">
            <div className="craps-prop-strip">
              <BetSpot
                label="Seven" sub="4 to 1" amount={game.bets.anySeven} disabled={rolling}
                onClick={() => handleBet('anySeven')} onRemove={() => handleRemove('anySeven')} className="craps-spot-seven"
              />
              <div className="craps-prop-row">
                <BetSpot
                  label="Horn Bet" sub="15 / 30 to 1" amount={game.bets.horn} disabled={rolling}
                  onClick={() => handleBet('horn')} onRemove={() => handleRemove('horn')}
                />
                <BetSpot
                  label="Any Craps" sub="7 to 1" amount={game.bets.anyCraps} disabled={rolling}
                  onClick={() => handleBet('anyCraps')} onRemove={() => handleRemove('anyCraps')}
                />
              </div>
              <div className="craps-hardways-row">
                {HARDWAY_NUMBERS.map(n => (
                  <BetSpot
                    key={n} label={`Hard ${n}`} sub={`${HARDWAY_ODDS[n][0]}:${HARDWAY_ODDS[n][1]}`}
                    amount={game.bets.hardways[n]} disabled={rolling}
                    onClick={() => handleBet('hardways', n)} onRemove={() => handleRemove('hardways', n)}
                  />
                ))}
              </div>
              <div className="craps-ce-row">
                <button className="craps-ce-btn" disabled={rolling} onClick={() => handleBet('anyCraps')}>C</button>
                <span className="craps-ce-hint">Craps / Eleven — quick bets on Any Craps &amp; Seven</span>
                <button className="craps-ce-btn" disabled={rolling} onClick={() => handleBet('anySeven')}>E</button>
              </div>
            </div>

            <div className="craps-field-row">
              <button className="craps-field-main" disabled={rolling} onClick={() => handleBet('field')}>
                <span className="craps-field-nums">
                  <span className="craps-field-circle">2</span> 3 &nbsp; 4 &nbsp; 9 &nbsp; 10 &nbsp; 11 &nbsp; <span className="craps-field-circle">12</span>
                </span>
                <span className="craps-field-label">FIELD</span>
                {game.bets.field > 0 && <Chip amount={game.bets.field} />}
              </button>
              {game.bets.field > 0 && (
                <button className="craps-spot-remove" onClick={() => handleRemove('field')} disabled={rolling} aria-label="Remove Field bet" title="Remove Field bet">
                  ×
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="craps-action-panel">
        <div className="craps-chip-row">
          {BET_DENOMINATIONS.map(d => (
            <button
              key={d} className={`craps-denom-chip${chip === d ? ' selected' : ''}`}
              style={{ '--chip-color': CHIP_COLORS[d], color: CHIP_TEXT_COLORS[d] || '#fff' }}
              onClick={() => setChip(d)}
            >
              {d}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="golf-btn" disabled={rolling || atRisk === 0} onClick={handleClear}>Clear Bets</button>
          <button className="golf-btn primary" style={{ flex: 1 }} disabled={rolling || atRisk === 0} onClick={handleRoll}>
            {rolling ? 'Rolling…' : `Roll (${atRisk} at risk)`}
          </button>
        </div>
      </div>

      <PayoutRefused at={refusedAt} />

      {flash && (
        <div className={`craps-flash ${flash.kind}`} key={flash.id}>
          <div className="craps-flash-title">{flash.title}</div>
          <div className="craps-flash-sub">{coinText(flash.sub)}</div>
        </div>
      )}

      <DiceRollOverlay key={pendingRoll?.rollId ?? 'idle'} roll={pendingRoll} onDone={handleRollDone} />
    </div>
  );
}
