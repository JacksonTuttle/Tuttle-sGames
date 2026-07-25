/**
 * SlotsGame — Tuttle Slot Time. 5 reels × 3 rows, 9 always-on paylines,
 * turtle bonus pick-em. The whole outcome (stops, line wins, bonus
 * prizes) is resolved the instant Spin is tapped; the staggered reel
 * stop animation and the bonus pick-em are pure reveal theater — same
 * fairness architecture as Craps' dice and Roulette's wheel.
 */
import { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import RulesButton from '../../../components/RulesButton';
import { SlotsRules } from './SlotsHowToPlay';
import { listenUserCoins, STARTING_COINS } from '../../../utils/coins';
import { settleSlotsSpin } from '../../../utils/slots';
import { setActiveGame, clearActiveGame } from '../../../utils/friends';
import { playCardDrawSound, playBJWinSound, playBJLoseSound, playWinSound } from '../../../utils/sound';
import {
  SYMBOLS, PAYTABLE, PAYLINES, BET_OPTIONS, NUM_REELS,
  spinReels, gridForStops, evaluateSpin, rollBonusPrizes, bonusTotal,
} from './utils/gameLogic';
import BonusPickOverlay from './components/BonusPickOverlay';
import '../golf/css/Golf.css';
import './css/Slots.css';

// Reel-stop choreography: all reels blur-spin, then stop left → right.
const FIRST_STOP_MS = 800;
const STOP_STAGGER_MS = 200;

// The blurred strip shown while a reel is spinning — content is cosmetic.
const BLUR_SYMBOLS = ['turtle', 'Q', 'chest', 'J', 'anchor', '10', 'ring', 'K', 'A'];

function Sym({ id }) {
  const s = SYMBOLS[id];
  if (s.kind === 'rank') {
    return <span className="slots-sym rank" style={{ color: s.color }}>{s.display}</span>;
  }
  return <span className="slots-sym">{s.display}</span>;
}

// Rows shown in the payouts drawer — A/K and Q/J/10 share tiers, so they
// collapse into combined rows exactly like the cabinet art.
const PAYTABLE_ROWS = [
  { syms: ['turtle'], tiers: PAYTABLE.turtle },
  { syms: ['chest'], tiers: PAYTABLE.chest },
  { syms: ['anchor'], tiers: PAYTABLE.anchor },
  { syms: ['ring'], tiers: PAYTABLE.ring },
  { syms: ['A', 'K'], tiers: PAYTABLE.A },
  { syms: ['Q', 'J', '10'], tiers: PAYTABLE.Q },
];

const INITIAL_STOPS = [0, 8, 16, 24, 32];

export default function SlotsGame() {
  const navigate = useNavigate();
  const user = auth.currentUser;
  const myUid = user?.uid;

  const [grid, setGrid] = useState(() => gridForStops(INITIAL_STOPS));
  const [bet, setBet] = useState(BET_OPTIONS[0]);
  const [spinning, setSpinning] = useState(false);
  const [reelStopped, setReelStopped] = useState([true, true, true, true, true]);
  const [lastWin, setLastWin] = useState(0);
  const [winCells, setWinCells] = useState(() => new Set()); // 'reel-row' keys
  const [pendingBonus, setPendingBonus] = useState(null); // { bonusId, prizes, lineWin, bet }
  const [autoPlay, setAutoPlay] = useState(false);
  const [showPayouts, setShowPayouts] = useState(false);
  const [flash, setFlash] = useState(null); // { kind, title, sub, id }
  const [coinsData, setCoinsData] = useState({ coins: STARTING_COINS, lastBonusDate: null, bonusStreak: 0 });

  const timersRef = useRef([]);
  useEffect(() => () => timersRef.current.forEach(clearTimeout), []);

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
    setActiveGame(myUid, { game: 'slots', status: 'playing' });
    return () => clearActiveGame(myUid);
  }, [myUid]);

  const canSpin = !spinning && bet <= coinsData.coins;

  const handleSpin = useCallback(() => {
    if (spinning || bet > coinsData.coins) return;
    setSpinning(true);
    setLastWin(0);
    setWinCells(new Set());
    setReelStopped([false, false, false, false, false]);
    playCardDrawSound();

    // Whole spin resolved right now — everything after is reveal.
    const { grid: nextGrid } = spinReels();
    const result = evaluateSpin(nextGrid, bet);
    const bonusPrizes = result.bonusTriggered ? rollBonusPrizes(bet) : null;
    setGrid(nextGrid);

    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    for (let i = 0; i < NUM_REELS; i++) {
      timersRef.current.push(setTimeout(() => {
        setReelStopped(prev => prev.map((s, r) => (r === i ? true : s)));
      }, FIRST_STOP_MS + i * STOP_STAGGER_MS));
    }
    timersRef.current.push(setTimeout(() => {
      // Reels are all showing — reveal wins and settle.
      const cells = new Set();
      for (const w of result.lineWins) {
        for (let r = 0; r < w.count; r++) cells.add(`${r}-${PAYLINES[w.line][r]}`);
      }
      setWinCells(cells);
      setLastWin(result.totalWin);

      if (result.bonusTriggered) {
        // Hold settlement until the pick-em resolves — one write per spin.
        playWinSound();
        setPendingBonus({ bonusId: Math.random(), prizes: bonusPrizes, lineWin: result.totalWin, bet });
        return;
      }

      const net = result.totalWin - bet;
      if (myUid) settleSlotsSpin(myUid, net);
      if (result.totalWin >= bet * 5) {
        playBJWinSound();
        setFlash({
          kind: 'win',
          title: result.totalWin >= bet * 50 ? 'BIG WIN!' : 'YOU WON',
          sub: `+${result.totalWin} 🪙`,
          id: Date.now(),
        });
      } else if (result.totalWin > 0) {
        playBJWinSound();
      } else {
        playBJLoseSound();
      }
      setSpinning(false);
    }, FIRST_STOP_MS + (NUM_REELS - 1) * STOP_STAGGER_MS + 250));
  }, [spinning, bet, coinsData.coins, myUid]);

  // Bonus pick-em finished — picks come back as an argument, and the
  // pending bonus is read through a ref, so no side effects ever live
  // inside a state-updater function (the StrictMode double-invoke trap
  // caught and fixed in Craps' dice overlay).
  const pendingBonusRef = useRef(null);
  useEffect(() => { pendingBonusRef.current = pendingBonus; }, [pendingBonus]);
  const handleBonusDone = useCallback((picks) => {
    const pb = pendingBonusRef.current;
    if (!pb) return;
    const bonusWin = bonusTotal(pb.prizes, picks, pb.bet, pb.lineWin);
    const totalWin = pb.lineWin + bonusWin;
    setLastWin(totalWin);
    if (myUid) settleSlotsSpin(myUid, totalWin - pb.bet);
    playBJWinSound();
    setFlash({ kind: 'win', title: 'BONUS WIN!', sub: `+${totalWin} 🪙`, id: Date.now() });
    setPendingBonus(null);
    setSpinning(false);
  }, [myUid]);

  // Auto play: queue the next spin whenever the machine goes idle.
  const handleSpinRef = useRef(handleSpin);
  useEffect(() => { handleSpinRef.current = handleSpin; }, [handleSpin]);
  useEffect(() => {
    if (!autoPlay || spinning || pendingBonus) return undefined;
    if (coinsData.coins < bet) { setAutoPlay(false); return undefined; }
    const t = setTimeout(() => handleSpinRef.current?.(), 700);
    return () => clearTimeout(t);
  }, [autoPlay, spinning, pendingBonus, coinsData.coins, bet]);

  const stepBet = (dir) => {
    if (spinning) return;
    const idx = BET_OPTIONS.indexOf(bet);
    const next = BET_OPTIONS[idx + dir];
    if (next !== undefined && (dir < 0 || next <= coinsData.coins)) setBet(next);
  };

  return (
    <div className="golf-container golf-game-screen slots-scope">
      <div className="golf-header">
        <button className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Tuttle Slot Time</h2>
        <span style={{ marginLeft: 'auto', marginRight: 8 }}>
          <RulesButton title="How to Play Tuttle Slot Time"><SlotsRules /></RulesButton>
        </span>
        <div style={{ textAlign: 'right' }}>
          <div className="slots-coins">🪙 {coinsData.coins}</div>
        </div>
      </div>

      <div className="slots-body">
        {/* ── SIGN ── */}
        <div className="slots-sign">
          <div className="slots-sign-top">TUTTLE</div>
          <div className="slots-sign-bottom">SLOT TIME</div>
        </div>
        <div className="slots-tagline">Get 3 or more 🐢 to trigger the <strong>BONUS GAME!</strong></div>

        {/* ── PAYOUTS DRAWER ── */}
        <button className="slots-payouts-toggle" onClick={() => setShowPayouts(o => !o)}>
          PAYOUTS {showPayouts ? '▴' : '▾'}
        </button>
        {showPayouts && (
          <div className="slots-paytable">
            {PAYTABLE_ROWS.map(row => (
              <div className="slots-paytable-row" key={row.syms.join('-')}>
                <span className="slots-paytable-syms">
                  {row.syms.map(s => <Sym key={s} id={s} />)}
                </span>
                <span className="slots-paytable-tiers">
                  <span>5× <strong>{row.tiers[5]}</strong></span>
                  <span>4× <strong>{row.tiers[4]}</strong></span>
                  <span>3× <strong>{row.tiers[3]}</strong></span>
                </span>
              </div>
            ))}
            <div className="slots-paytable-note">
              Payouts are multiples of your line bet (total bet ÷ 9 lines), left to right.
            </div>
          </div>
        )}

        {/* ── REELS ── */}
        <div className="slots-cabinet">
          <div className="slots-reels">
            {grid.map((reel, r) => (
              <div key={r} className={`slots-reel${spinning && !reelStopped[r] ? ' spinning' : ''}`}>
                {reel.map((sym, row) => (
                  <div key={row} className={`slots-cell${winCells.has(`${r}-${row}`) ? ' win' : ''}`}>
                    <Sym id={sym} />
                  </div>
                ))}
                <div className="slots-reel-blur" aria-hidden="true">
                  {[...BLUR_SYMBOLS, ...BLUR_SYMBOLS].map((s, i) => (
                    <div key={i} className="slots-cell"><Sym id={s} /></div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── CONTROL BAR ── */}
      <div className="slots-control-bar">
        <div className="slots-readout">
          <span className="slots-readout-label">Balance</span>
          <span className="slots-readout-value">{coinsData.coins}</span>
        </div>
        <div className="slots-bet">
          <span className="slots-readout-label">Bet</span>
          <div className="slots-bet-stepper">
            <button onClick={() => stepBet(-1)} disabled={spinning || BET_OPTIONS.indexOf(bet) === 0}>−</button>
            <span className="slots-bet-value">{bet}</span>
            <button
              onClick={() => stepBet(1)}
              disabled={spinning || BET_OPTIONS.indexOf(bet) === BET_OPTIONS.length - 1
                || (BET_OPTIONS[BET_OPTIONS.indexOf(bet) + 1] ?? Infinity) > coinsData.coins}
            >
              +
            </button>
          </div>
        </div>
        <button className="slots-spin-btn" disabled={!canSpin} onClick={handleSpin}>
          {spinning ? '···' : 'SPIN'}
        </button>
        <div className="slots-readout">
          <span className="slots-readout-label">Win</span>
          <span className="slots-readout-value win">{lastWin}</span>
        </div>
        <button
          className={`slots-auto-btn${autoPlay ? ' active' : ''}`}
          onClick={() => setAutoPlay(a => !a)}
        >
          AUTO<br />PLAY
        </button>
      </div>

      {flash && (
        <div className={`slots-flash ${flash.kind}`} key={flash.id}>
          <div className="slots-flash-title">{flash.title}</div>
          <div className="slots-flash-sub">{flash.sub}</div>
        </div>
      )}

      {pendingBonus && (
        <BonusPickOverlay
          key={pendingBonus.bonusId}
          prizes={pendingBonus.prizes}
          onDone={handleBonusDone}
        />
      )}
    </div>
  );
}
