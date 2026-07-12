import { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import RulesButton from '../../../components/RulesButton';
import { CrapsRules } from './CrapsHowToPlay';
import { listenUserCoins, claimDailyBonus, canClaimDailyBonus, DAILY_BONUS_AMOUNT, STARTING_COINS } from '../../../utils/coins';
import { settleCrapsRoll } from '../../../utils/craps';
import { setActiveGame, clearActiveGame } from '../../../utils/friends';
import { playCardDrawSound, playBJWinSound, playBJLoseSound } from '../../../utils/sound';
import { BET_DENOMINATIONS } from '../blackjack/utils/gameLogic';
import {
  createInitialState, placeBet, addOdds, clearAllBets, totalAtRisk, resolveRoll, rollDice,
  PLACE_NUMBERS, HARDWAY_NUMBERS, HARDWAY_ODDS, MAX_TOTAL_BET,
} from './utils/gameLogic';
import '../golf/css/Golf.css';
import './css/Craps.css';

// Same casino-chip palette as Blackjack, kept local — small and self-contained
// enough that a shared module would be more indirection than it's worth.
const CHIP_COLORS = {
  1: '#e5e7eb', 5: '#dc2626', 10: '#2563eb', 25: '#16a34a',
  50: '#ea580c', 100: '#1f2937', 500: '#7c3aed', 1000: '#d4af6a',
};
const CHIP_TEXT_COLORS = { 1: '#1f2937' };
function largestChipDenomination(amount) {
  let chosen = BET_DENOMINATIONS[0];
  for (const d of BET_DENOMINATIONS) if (d <= amount) chosen = d;
  return chosen;
}
function chipColorForAmount(amount) { return CHIP_COLORS[largestChipDenomination(amount)]; }
function chipTextColorForAmount(amount) { return CHIP_TEXT_COLORS[largestChipDenomination(amount)] || '#fff'; }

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

function BetSpot({ label, sub, amount, onClick, highlight, disabled }) {
  return (
    <button className={`craps-spot${highlight ? ' highlight' : ''}`} onClick={onClick} disabled={disabled}>
      <span className="craps-spot-label">{label}</span>
      {sub && <span className="craps-spot-sub">{sub}</span>}
      {amount > 0 && <Chip amount={amount} />}
    </button>
  );
}

function sumArr(arr) { return arr.reduce((s, e) => s + e.amount + (e.odds || 0), 0); }

const EVENT_LABELS = {
  passLine: 'Pass Line', 'passLine-odds': 'Pass Line Odds',
  dontPass: "Don't Pass", 'dontPass-odds': "Don't Pass Odds",
  come: 'Come', 'come-odds': 'Come Odds',
  dontCome: "Don't Come", 'dontCome-odds': "Don't Come Odds",
  field: 'Field', place: 'Place', hardway: 'Hard',
};
function describeEvent(e) {
  if (e.type === 'pointEstablished') return `Point is now ${e.key}`;
  if (e.type === 'sevenOut') return '💥 Seven out — table clears';
  const label = EVENT_LABELS[e.type] || e.type;
  const numTag = e.key != null ? ` ${e.key}` : '';
  return e.result === 'win' ? `${label}${numTag} wins +${e.amount}` : `${label}${numTag} loses ${e.amount}`;
}

export default function CrapsGame() {
  const navigate = useNavigate();
  const user = auth.currentUser;
  const myUid = user?.uid;

  const [game, setGame] = useState(createInitialState);
  const [chip, setChip] = useState(BET_DENOMINATIONS[0]);
  const [rolling, setRolling] = useState(false);
  const [diceShown, setDiceShown] = useState([1, 1]);
  const [log, setLog] = useState([]);
  const [coinsData, setCoinsData] = useState({ coins: STARTING_COINS, lastBonusDate: null });
  const animRef = useRef(null);

  useEffect(() => {
    if (!myUid) return undefined;
    return listenUserCoins(myUid, setCoinsData);
  }, [myUid]);

  useEffect(() => {
    if (!myUid) return;
    setActiveGame(myUid, { game: 'craps', status: 'playing' });
    return () => clearActiveGame(myUid);
  }, [myUid]);

  useEffect(() => () => { if (animRef.current) clearInterval(animRef.current); }, []);

  const atRisk = totalAtRisk(game);
  const canAfford = (amount) => atRisk + amount <= coinsData.coins && atRisk + amount <= MAX_TOTAL_BET;

  const handleBet = (betType, key) => {
    if (rolling || !canAfford(chip)) return;
    setGame(g => placeBet(g, betType, chip, key));
  };
  const handleOdds = (betType, key) => {
    if (rolling || !canAfford(chip)) return;
    setGame(g => addOdds(g, betType, chip, key));
  };
  const handleClear = () => { if (!rolling) setGame(g => clearAllBets(g)); };

  const handleClaimBonus = useCallback(async () => {
    if (!myUid) return;
    await claimDailyBonus(myUid).catch(() => {}); // listener reflects the result; errors just leave the button available
  }, [myUid]);

  const handleRoll = useCallback(() => {
    if (rolling || atRisk <= 0) return;
    setRolling(true);
    playCardDrawSound();
    const { d1, d2 } = rollDice();
    let ticks = 0;
    animRef.current = setInterval(() => {
      setDiceShown([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]);
      ticks++;
      if (ticks < 7) return;
      clearInterval(animRef.current);
      animRef.current = null;
      setDiceShown([d1, d2]);
      setGame(prev => {
        const { state, events, netPayout } = resolveRoll(prev, d1, d2);
        setLog(l => [...events.map(e => ({ ...e, id: Math.random() })).reverse(), ...l].slice(0, 30));
        if (netPayout > 0) playBJWinSound();
        else if (netPayout < 0) playBJLoseSound();
        if (myUid && netPayout !== 0) settleCrapsRoll(myUid, netPayout);
        return state;
      });
      setRolling(false);
    }, 80);
  }, [rolling, atRisk, myUid]);

  const claimable = canClaimDailyBonus(coinsData.lastBonusDate);
  const comePoints = game.bets.come.filter(e => e.point != null);
  const dontComePoints = game.bets.dontCome.filter(e => e.point != null);

  return (
    <div className="golf-container craps-scope">
      <div className="golf-header">
        <button className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Craps</h2>
        <span style={{ marginLeft: 'auto', marginRight: 8 }}>
          <RulesButton title="How to Play Craps"><CrapsRules /></RulesButton>
        </span>
        <div style={{ textAlign: 'right' }}>
          <div className="craps-coins">🪙 {coinsData.coins}</div>
          {claimable && (
            <button className="golf-btn small primary" onClick={handleClaimBonus}>Claim +{DAILY_BONUS_AMOUNT}</button>
          )}
        </div>
      </div>

      <div className="craps-body">
        <div className="craps-felt">
          <div className="craps-felt-banner">
            <span className="craps-felt-title">Crapless Craps</span>
            <span className="craps-felt-sub">{game.phase === 'point' ? `Point is ${game.point}` : 'Come-Out Roll'}</span>
          </div>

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

          <div className="craps-hardways-row">
            {HARDWAY_NUMBERS.map(n => (
              <BetSpot
                key={n} label={`Hard ${n}`} sub={`${HARDWAY_ODDS[n][0]}:${HARDWAY_ODDS[n][1]}`}
                amount={game.bets.hardways[n]} disabled={rolling}
                onClick={() => handleBet('hardways', n)}
              />
            ))}
          </div>

          <div className="craps-place-row">
            {PLACE_NUMBERS.map(n => (
              <BetSpot
                key={n} label={n} sub="Place" amount={game.bets.place[n]} disabled={rolling}
                onClick={() => handleBet('place', n)}
              />
            ))}
          </div>

          <button className="craps-field-row" disabled={rolling} onClick={() => handleBet('field')}>
            <span className="craps-field-nums">2 &nbsp; 3 &nbsp; 4 &nbsp; 9 &nbsp; 10 &nbsp; 11 &nbsp; 12</span>
            <span className="craps-field-label">FIELD</span>
            {game.bets.field > 0 && <Chip amount={game.bets.field} />}
          </button>

          <div className="craps-come-row">
            <BetSpot label="Come" amount={sumArr(game.bets.come.filter(e => e.point == null))} disabled={rolling} onClick={() => handleBet('come')} />
            <BetSpot label="Don't Come" amount={sumArr(game.bets.dontCome.filter(e => e.point == null))} disabled={rolling} onClick={() => handleBet('dontCome')} />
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

          <div className="craps-passline-row">
            <BetSpot label="Don't Pass" amount={game.bets.dontPass.amount} disabled={rolling} onClick={() => handleBet('dontPass')} />
            <BetSpot label="Pass Line" amount={game.bets.passLine.amount} disabled={rolling} highlight={game.point != null} onClick={() => handleBet('passLine')} />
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
        {log.length > 0 && (
          <div className="craps-log">
            {log.slice(0, 8).map(e => (
              <div key={e.id} className={`craps-log-row ${e.result || 'info'}`}>{describeEvent(e)}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
