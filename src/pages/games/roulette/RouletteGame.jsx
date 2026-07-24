import { useState, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import RulesButton from '../../../components/RulesButton';
import { RouletteRules } from './RouletteHowToPlay';
import { listenUserCoins, STARTING_COINS } from '../../../utils/coins';
import { settleRouletteRoll } from '../../../utils/roulette';
import { setActiveGame, clearActiveGame } from '../../../utils/friends';
import { playCardDrawSound, playBJWinSound, playBJLoseSound } from '../../../utils/sound';
import { announce, announceSequence } from '../../../utils/announcer';
import { getAnnouncerEnabled, setAnnouncerEnabled } from '../../../utils/preferences';
import { BET_DENOMINATIONS } from '../blackjack/utils/gameLogic';
import {
  createInitialState, placeBet, removeBet, clearAllBets, totalAtRisk,
  spinWheel, resolveSpin, generateInsideZones, straightZone, outsideZone,
  numberColor, OUTSIDE_LABELS, pocketCallLine,
} from './utils/gameLogic';
import WheelSpinOverlay from './components/WheelSpinOverlay';
import '../golf/css/Golf.css';
import './css/Roulette.css';

// Same casino-chip palette as Craps/Blackjack, kept local.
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

function Chip({ amount }) {
  return (
    <span className="roulette-chip" style={{ '--chip-color': chipColorForAmount(amount), color: chipTextColorForAmount(amount) }}>
      {amount}
    </span>
  );
}

// Computed once — the full inside-bet catalog never changes at runtime.
const INSIDE_ZONES = generateInsideZones();

const CELL_W = 34;
const CELL_H = 30;
const ZERO_COL_W = 34;

// Maps a number 1-36 to its felt grid position: col 0-11 (which street),
// row 0-2 (0 = top of the felt, 2 = bottom) — mirrors the real board's
// 3-row-per-street layout.
function numberCoord(n) {
  const num = Number(n);
  const streetIndex = Math.floor((num - 1) / 3);
  const rowInStreet = (num - 1) % 3; // 0 = bottom, 2 = top
  return { col: streetIndex, row: 2 - rowInStreet };
}

// Pixel-free grid-cell coordinates (fractional = a border/corner) for an
// inside zone's tap target — multiplied by CELL_W/CELL_H at render time.
function hotspotCoord(zone) {
  if (zone.type === 'street') {
    const { col } = numberCoord(zone.numbers[0]);
    return { x: col + 0.5, y: 3 };
  }
  if (zone.type === 'split') {
    if (zone.numbers.includes('0') && zone.numbers.includes('00')) return { x: -0.5, y: 1.5 };
    const [a, b] = zone.numbers.map(Number).sort((x, y) => x - y);
    if (b - a === 1) {
      const ca = numberCoord(a), cb = numberCoord(b);
      return { x: ca.col + 0.5, y: Math.max(ca.row, cb.row) };
    }
    const ca = numberCoord(a);
    return { x: ca.col + 1, y: ca.row + 0.5 };
  }
  if (zone.type === 'corner') {
    const coords = zone.numbers.map(numberCoord);
    return { x: Math.min(...coords.map(c => c.col)) + 1, y: Math.min(...coords.map(c => c.row)) + 1 };
  }
  if (zone.type === 'sixline') {
    const coords = zone.numbers.map(numberCoord);
    return { x: Math.min(...coords.map(c => c.col)) + 1, y: 3 };
  }
  // Zero-area specials — parked in/around the zero column, spread out
  // vertically so their tap targets don't overlap each other.
  if (zone.id === 'split-0-00') return { x: -0.5, y: 1.5 };
  if (zone.id === 'topline-0-00-1-2-3') return { x: -0.85, y: 0.3 };
  if (zone.id === 'trio-0-1-2') return { x: 0.15, y: 0.9 };
  if (zone.id === 'trio-0-00-2') return { x: -0.15, y: 1.5 };
  return { x: 0.15, y: 2.1 }; // trio-00-2-3
}

function OutsideSpot({ zoneKey, amount, disabled, onBet, onRemove }) {
  const colorClass = zoneKey === 'red' ? 'red' : zoneKey === 'black' ? 'black' : '';
  return (
    <div className={`roulette-spot ${colorClass}`}>
      <button className="roulette-spot-main" disabled={disabled} onClick={onBet}>
        <span className="roulette-spot-label">{OUTSIDE_LABELS[zoneKey]}</span>
        {amount > 0 && <Chip amount={amount} />}
      </button>
      {onRemove && amount > 0 && (
        <button className="roulette-spot-remove" onClick={onRemove} disabled={disabled} aria-label={`Remove ${OUTSIDE_LABELS[zoneKey]} bet`}>
          ×
        </button>
      )}
    </div>
  );
}

export default function RouletteGame() {
  const navigate = useNavigate();
  const user = auth.currentUser;
  const myUid = user?.uid;

  const [game, setGame] = useState(createInitialState);
  const [chip, setChip] = useState(BET_DENOMINATIONS[0]);
  const [spinning, setSpinning] = useState(false);
  const [pendingRoll, setPendingRoll] = useState(null);
  const [flash, setFlash] = useState(null); // { kind: 'win'|'lose', title, sub, id }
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
    setActiveGame(myUid, { game: 'roulette', status: 'playing' });
    return () => clearActiveGame(myUid);
  }, [myUid]);

  // Opening call, once per visit.
  useEffect(() => { announce('Place your bets!'); }, []);

  const toggleVoice = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    setAnnouncerEnabled(next);
    if (!next) window.speechSynthesis?.cancel();
  };

  const atRisk = totalAtRisk(game);
  const canAfford = (amount) => atRisk + amount <= coinsData.coins;
  const betAmountFor = (id) => game.bets.find(b => b.id === id)?.amount || 0;

  const handleBetZone = (zone) => {
    if (spinning || !canAfford(chip)) return;
    setGame(g => placeBet(g, zone, chip));
  };
  const handleRemove = (id) => {
    if (spinning) return;
    setGame(g => removeBet(g, id));
  };
  const handleClear = () => { if (!spinning) setGame(g => clearAllBets(g)); };

  // The outcome is decided immediately (same fairness/architecture as
  // Craps' DiceRollOverlay) — WheelSpinOverlay is purely the dramatic
  // reveal of an already-resolved spin.
  const handleSpin = useCallback(() => {
    if (spinning || atRisk <= 0) return;
    setSpinning(true);
    playCardDrawSound();
    announceSequence(['No more bets!']);
    const pocket = spinWheel();
    const { state: nextState, events, netPayout } = resolveSpin(game, pocket);
    setPendingRoll({ rollId: Math.random(), pocket, events, netPayout, nextState });
  }, [spinning, atRisk, game]);

  const handleSpinDone = useCallback((pr) => {
    if (!pr) { setSpinning(false); return; }
    setGame(pr.nextState);
    if (pr.netPayout > 0) {
      playBJWinSound();
      setFlash({ kind: 'win', title: 'YOU WON', sub: `+${pr.netPayout} 🪙`, id: Date.now() });
    } else if (pr.netPayout < 0) {
      playBJLoseSound();
      setFlash({ kind: 'lose', title: 'YOU LOST', sub: `${pr.netPayout} 🪙`, id: Date.now() });
    }
    if (myUid && pr.netPayout !== 0) settleRouletteRoll(myUid, pr.netPayout);
    announce(pocketCallLine(pr.pocket));
    setSpinning(false);
    setPendingRoll(null);
  }, [myUid]);

  return (
    <div className="golf-container roulette-scope">
      <div className="golf-header">
        <button className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Roulette</h2>
        <button
          className="roulette-voice-btn"
          onClick={toggleVoice}
          title={voiceOn ? 'Turn off dealer voice' : 'Turn on dealer voice'}
          aria-label={voiceOn ? 'Turn off dealer voice' : 'Turn on dealer voice'}
          style={{ marginLeft: 'auto' }}
        >
          {voiceOn ? '🔊' : '🔇'}
        </button>
        <span style={{ marginRight: 8 }}>
          <RulesButton title="How to Play Roulette"><RouletteRules /></RulesButton>
        </span>
        <div style={{ textAlign: 'right' }}>
          <div className="roulette-coins">🪙 {coinsData.coins}</div>
        </div>
      </div>

      <div className="roulette-body">
        <div className="roulette-felt">
          <div className="roulette-felt-banner">
            <span className="roulette-felt-title">American Roulette</span>
          </div>

          <div className="roulette-history">
            {game.history.slice(-8).map((h, i) => (
              <span key={i} className={`roulette-history-chip ${h.color}`}>{h.pocket}</span>
            ))}
          </div>

          <div className="roulette-board-scroll">
            <div className="roulette-board" style={{ position: 'relative', height: CELL_H * 3, minWidth: ZERO_COL_W + CELL_W * 12 }}>
              <div className="roulette-zero-col" style={{ position: 'absolute', left: 0, top: 0 }}>
                <button className="roulette-zero-cell" disabled={spinning} onClick={() => handleBetZone(straightZone('00'))}>
                  00
                  {betAmountFor('straight-00') > 0 && <Chip amount={betAmountFor('straight-00')} />}
                </button>
                <button className="roulette-zero-cell" disabled={spinning} onClick={() => handleBetZone(straightZone('0'))}>
                  0
                  {betAmountFor('straight-0') > 0 && <Chip amount={betAmountFor('straight-0')} />}
                </button>
              </div>

              {Array.from({ length: 36 }, (_, i) => i + 1).map(n => {
                const { col, row } = numberCoord(n);
                const amt = betAmountFor(`straight-${n}`);
                return (
                  <button
                    key={n}
                    className={`roulette-num-cell ${numberColor(String(n))}`}
                    disabled={spinning}
                    style={{ position: 'absolute', left: ZERO_COL_W + col * CELL_W, top: row * CELL_H, width: CELL_W, height: CELL_H }}
                    onClick={() => handleBetZone(straightZone(String(n)))}
                  >
                    {n}
                    {amt > 0 && <Chip amount={amt} />}
                  </button>
                );
              })}

              <div className="roulette-hotspot-layer">
                {INSIDE_ZONES.map(zone => {
                  const { x, y } = hotspotCoord(zone);
                  const amt = betAmountFor(zone.id);
                  return (
                    <div key={zone.id} style={{ position: 'absolute', left: ZERO_COL_W + x * CELL_W, top: y * CELL_H }}>
                      <button
                        className="roulette-hotspot" disabled={spinning} title={`${zone.type} bet`}
                        onClick={() => handleBetZone(zone)}
                      />
                      {amt > 0 && (
                        <>
                          <span className="roulette-bet-dot">{amt}</span>
                          <button className="roulette-cell-remove" disabled={spinning} onClick={() => handleRemove(zone.id)} aria-label={`Remove ${zone.type} bet`}>
                            ×
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="roulette-outside-row dozens">
            {['dozen1', 'dozen2', 'dozen3'].map(key => (
              <OutsideSpot
                key={key} zoneKey={key} amount={betAmountFor(`outside-${key}`)} disabled={spinning}
                onBet={() => handleBetZone(outsideZone(key))} onRemove={() => handleRemove(`outside-${key}`)}
              />
            ))}
          </div>
          <div className="roulette-outside-row columns">
            {['col1', 'col2', 'col3'].map(key => (
              <OutsideSpot
                key={key} zoneKey={key} amount={betAmountFor(`outside-${key}`)} disabled={spinning}
                onBet={() => handleBetZone(outsideZone(key))} onRemove={() => handleRemove(`outside-${key}`)}
              />
            ))}
          </div>
          <div className="roulette-outside-row sixpack">
            {['low', 'even', 'red', 'black', 'odd', 'high'].map(key => (
              <OutsideSpot
                key={key} zoneKey={key} amount={betAmountFor(`outside-${key}`)} disabled={spinning}
                onBet={() => handleBetZone(outsideZone(key))} onRemove={() => handleRemove(`outside-${key}`)}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="roulette-action-panel">
        <div className="roulette-chip-row">
          {BET_DENOMINATIONS.map(d => (
            <button
              key={d} className={`roulette-denom-chip${chip === d ? ' selected' : ''}`}
              style={{ '--chip-color': CHIP_COLORS[d], color: CHIP_TEXT_COLORS[d] || '#fff' }}
              onClick={() => setChip(d)}
            >
              {d}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="golf-btn" disabled={spinning || atRisk === 0} onClick={handleClear}>Clear Bets</button>
          <button className="golf-btn primary" style={{ flex: 1 }} disabled={spinning || atRisk === 0} onClick={handleSpin}>
            {spinning ? 'Spinning…' : `Spin (${atRisk} at risk)`}
          </button>
        </div>
      </div>

      {flash && (
        <div className={`roulette-flash ${flash.kind}`} key={flash.id}>
          <div className="roulette-flash-title">{flash.title}</div>
          <div className="roulette-flash-sub">{flash.sub}</div>
        </div>
      )}

      <WheelSpinOverlay key={pendingRoll?.rollId ?? 'idle'} roll={pendingRoll} onDone={handleSpinDone} />
    </div>
  );
}
