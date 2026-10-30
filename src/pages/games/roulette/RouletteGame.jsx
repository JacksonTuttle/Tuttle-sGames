import { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import RulesButton from '../../../components/RulesButton';
import RouletteTutorial from './RouletteTutorial';
import { RouletteRules } from './RouletteHowToPlay';
import { listenUserCoins, STARTING_COINS } from '../../../utils/economy/coins';
import { useTableFunds } from '../../../hooks/useTableFunds';
import { settleRouletteRoll } from '../../../utils/casino/roulette';
import { logCoins } from '../../../utils/economy/coinLog';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { playCardDrawSound, playBJWinSound, playBJLoseSound } from '../../../utils/sound';
import { noteEggStep } from '../../../utils/easterEgg';
import EggStepToast from '../../../components/EggStepToast';
import { announce, announceSequence } from '../../../utils/announcer';
import { getAnnouncerEnabled, setAnnouncerEnabled } from '../../../utils/preferences';
import { BET_DENOMINATIONS } from '../blackjack/utils/gameLogic';
import {
  CHIP_COLORS, CHIP_TEXT_COLORS, chipColorForAmount, chipTextColorForAmount,
} from '../../../utils/casino/chipLooks';
import {
  createInitialState, placeBet, removeBet, clearAllBets, totalAtRisk, rebet, betsTotal,
  spinWheel, resolveSpin, straightZone, outsideZone, generateCornerZones,
  numberColor, OUTSIDE_LABELS, pocketCallLine,
} from './utils/gameLogic';
import WheelSpinOverlay from './components/WheelSpinOverlay';
import '../golf/css/Golf.css';
import './css/Roulette.css';
import PayoutRefused from '../../../components/PayoutRefused';

import Coin from '../../../components/Coin';
import { coinText } from '../../../utils/coinText';
// Same casino-chip palette as Craps/Blackjack, kept local.

function Chip({ amount }) {
  return (
    <span className="roulette-chip" style={{ '--chip-color': chipColorForAmount(amount), color: chipTextColorForAmount(amount) }}>
      {amount}
    </span>
  );
}

const CELL_W = 42;
const CELL_H = 38;
const ZERO_COL_W = 42;

// The 22 corner zones, positioned at grid intersections. Computed once.
const CORNER_ZONES = generateCornerZones().map(zone => {
  const a = Number(zone.numbers[0]);
  const s = Math.floor((a - 1) / 3);   // left street (felt column)
  const r = (a - 1) % 3;               // bottom row-in-street of the corner
  return {
    ...zone,
    x: ZERO_COL_W + (s + 1) * CELL_W,  // boundary between streets s and s+1
    y: (2 - r) * CELL_H,               // boundary between the two screen rows
  };
});

// Maps a number 1-36 to its felt grid position: col 0-11 (which street),
// row 0-2 (0 = top of the felt, 2 = bottom) — mirrors the real board's
// 3-row-per-street layout.
function numberCoord(n) {
  const num = Number(n);
  const streetIndex = Math.floor((num - 1) / 3);
  const rowInStreet = (num - 1) % 3; // 0 = bottom, 2 = top
  return { col: streetIndex, row: 2 - rowInStreet };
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
  // The moment a settlement was refused, for PayoutRefused below.
  const [refusedAt, setRefusedAt] = useState(null);
  const [coinsData, setCoinsData] = useState({ coins: STARTING_COINS, lastBonusDate: null, bonusStreak: 0 });
  const [voiceOn, setVoiceOn] = useState(getAnnouncerEnabled);
  const [showScrollHint, setShowScrollHint] = useState(true);
  // The last set of bets that actually went to the wheel, kept so it can be
  // put back with one tap. Captured at SPIN time, because by the time the
  // spin resolves the board has already been swept.
  const [lastBets, setLastBets] = useState([]);
  const boardScrollRef = useRef(null);

  useEffect(() => {
    if (!flash) return undefined;
    const t = setTimeout(() => setFlash(null), 2600);
    return () => clearTimeout(t);
  }, [flash?.id]);

  // The board is wider than a phone screen — nudge it right and back once on
  // open to physically demonstrate it scrolls, and show a text hint for a
  // few seconds in case that's missed. Hidden on desktop (Roulette.css),
  // where the whole board already fits without scrolling.
  useEffect(() => {
    const el = boardScrollRef.current;
    if (!el) return undefined;
    const nudgeTimer = setTimeout(() => {
      el.scrollTo({ left: 56, behavior: 'smooth' });
      setTimeout(() => el.scrollTo({ left: 0, behavior: 'smooth' }), 550);
    }, 700);
    const hintTimer = setTimeout(() => setShowScrollHint(false), 4500);
    return () => { clearTimeout(nudgeTimer); clearTimeout(hintTimer); };
  }, []);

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
    // Step one of the easter egg — five taps of this button. See
    // src/utils/easterEgg.js. It never throws and the dealer voice does not
    // care what it returns.
    noteEggStep('sound');
  };

  const atRisk = totalAtRisk(game);
  const lastTotal = betsTotal(lastBets);
  // NOT coinsData.coins, which for a full round trip after a losing spin is
  // still the PRE-spin balance: a bet placed against it stakes coins that are
  // already gone, and the rules refuse it and hand the loss back. Reported on
  // the Craps table; Same Bet is the worse door into it here, being one tap
  // and the whole of the last stake. See useTableFunds.
  const { spendable, track } = useTableFunds(coinsData.coins);
  // Offered only on an EMPTY board: that is the moment it is wanted, and it
  // means the button can never quietly wipe chips somebody just placed by hand.
  // Also gated on affordability — the last round may have been what emptied
  // the purse, and a button that cannot be honoured should not be offered.
  const canRebet = !spinning && atRisk === 0 && lastBets.length > 0
    && lastTotal > 0 && lastTotal <= spendable;
  const canAfford = (amount) => atRisk + amount <= spendable;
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
  const handleRebet = () => { if (!spinning) setGame(g => rebet(g, lastBets)); };

  // The outcome is decided immediately (same fairness/architecture as
  // Craps' DiceRollOverlay) — WheelSpinOverlay is purely the dramatic
  // reveal of an already-resolved spin.
  const handleSpin = useCallback(() => {
    if (spinning || atRisk <= 0) return;
    setSpinning(true);
    playCardDrawSound();
    announceSequence(['No more bets!']);
    setLastBets(game.bets.map(b => ({ ...b })));
    const pocket = spinWheel();
    const { state: nextState, events, netPayout, staked } = resolveSpin(game, pocket);
    setPendingRoll({ rollId: Math.random(), pocket, events, netPayout, staked, nextState });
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
    // Resolves to whether the coins moved; a refusal is already in the error
    // log with its cause, and this is the half the player sees.
    if (myUid && pr.netPayout !== 0) {
      const answer = settleRouletteRoll(myUid, pr.netPayout);
      answer.then(ok => { if (ok === false) setRefusedAt(Date.now()); });
      // Held against the purse until the coins have actually moved, so the
      // next bets cannot be placed on the strength of a loss still in flight.
      track(pr.netPayout, answer);
    }
    // Unconditional, unlike the settlement — see the note in CrapsGame.
    if (myUid) logCoins({ uid: myUid, source: 'roulette', stake: pr.staked, amount: pr.netPayout, detail: `Pocket ${pr.pocket}` });
    announce(pocketCallLine(pr.pocket));
    setSpinning(false);
    setPendingRoll(null);
  }, [myUid, track]);

  return (
    <div className="golf-container golf-game-screen roulette-scope">
      {/* Step one of the easter egg ends on this screen. The toast is fixed
          and takes no taps, so it cannot touch the table underneath it. */}
      <EggStepToast />
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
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
          <RulesButton title="How to Play Roulette" tutorial={RouletteTutorial} gameKey="roulette"><RouletteRules /></RulesButton>
        </span>
        <div style={{ textAlign: 'right' }}>
          <div className="roulette-coins"><Coin /> {coinsData.coins}</div>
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

          {showScrollHint && (
            <div className="roulette-scroll-hint">⟺ Swipe to see all the numbers</div>
          )}

          <div className="roulette-board-scroll" ref={boardScrollRef}>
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

              {/* Corner bets — small markers at the 4-number intersections */}
              {CORNER_ZONES.map(zone => {
                const amt = betAmountFor(zone.id);
                return (
                  <div key={zone.id} className="roulette-corner" style={{ position: 'absolute', left: zone.x, top: zone.y }}>
                    <button
                      className={`roulette-corner-spot${amt > 0 ? ' active' : ''}`}
                      disabled={spinning}
                      onClick={() => handleBetZone(zone)}
                      aria-label={`Corner bet ${zone.numbers.join(', ')}`}
                    >
                      {amt > 0 ? <Chip amount={amt} /> : <span className="roulette-corner-dot" />}
                    </button>
                    {amt > 0 && (
                      <button
                        className="roulette-cell-remove"
                        disabled={spinning}
                        onClick={() => handleRemove(zone.id)}
                        aria-label={`Remove corner bet ${zone.numbers.join(', ')}`}
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              })}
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
          {/*
            One slot, two buttons, because only ever one of them is any use:
            Clear Bets does nothing on an empty board and Same Bet does nothing
            on a full one. Swapping them keeps the row two buttons wide, which
            matters on a phone where the layout already scrolls sideways.
          */}
          {canRebet ? (
            <button className="golf-btn" onClick={handleRebet}>
              Same Bet ({lastTotal})
            </button>
          ) : (
            <button className="golf-btn" disabled={spinning || atRisk === 0} onClick={handleClear}>Clear Bets</button>
          )}
          <button className="golf-btn primary" style={{ flex: 1 }} disabled={spinning || atRisk === 0} onClick={handleSpin}>
            {spinning ? 'Spinning…' : `Spin (${atRisk} at risk)`}
          </button>
        </div>
      </div>

      <PayoutRefused at={refusedAt} />

      {flash && (
        <div className={`roulette-flash ${flash.kind}`} key={flash.id}>
          <div className="roulette-flash-title">{flash.title}</div>
          <div className="roulette-flash-sub">{coinText(flash.sub)}</div>
        </div>
      )}

      <WheelSpinOverlay key={pendingRoll?.rollId ?? 'idle'} roll={pendingRoll} onDone={handleSpinDone} />
    </div>
  );
}
