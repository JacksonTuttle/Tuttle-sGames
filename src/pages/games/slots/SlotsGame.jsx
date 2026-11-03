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
import SlotsTutorial from './SlotsTutorial';
import { SlotsRules } from './SlotsHowToPlay';
import { listenUserCoins, STARTING_COINS } from '../../../utils/economy/coins';
import { settleSlotsSpin, placeSlotsBet } from '../../../utils/casino/slots';
import { logCoins } from '../../../utils/economy/coinLog';
import { listenSlotsJackpot, growSlotsJackpotIfNeeded, rollSlotsJackpot, settleSlotsJackpotWin, JACKPOT_BASE } from '../../../utils/casino/slotsJackpot';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { playCardDrawSound, playBJWinSound, playBJLoseSound, playWinSound, playTurnChime } from '../../../utils/sound';
import {
  SYMBOLS, PAYTABLE, PAYLINES, BET_OPTIONS, NUM_REELS, MAX_WIN_MULT,
  BONUS_BUY_MULT, BOOST_COST_MULT, COIN_BUY_MULT, FREE_SPINS_COUNT,
  spinReelsLive, withGrandDiamonds, gridForStops, evaluateSpin, evaluateFreeSpin, rollBonusPrizes, clampBonusWin,
  spinReelsBoosted, spinReelsForcedBonus, spinReelsForcedCoins, resolveJackpotTier,
  spinReelsForcedJackpot, FREE_SPIN_JACKPOT_MULT, FREE_SPIN_WIN_WORD, FREE_SPIN_WIN_MULT, JACKPOT_TIER_DIAMONDS,
} from './utils/gameLogic';
import { isAdmin } from '../../../utils/social/admin';
import BonusPickOverlay from './components/BonusPickOverlay';
import FreeSpinsSplash from './components/FreeSpinsSplash';
import { SPLASH_MS } from './utils/freeSpinsTiming';
import { useCountUp } from '../../../hooks/useCountUp';
import { saveBonus, loadBonus, clearBonus, sessionSnapshot } from './utils/bonusResume';
import SymbolGlyph from './components/SymbolGlyph';
import EggStepThreeHint from './components/EggStepThreeHint';
import PayoutRefused from '../../../components/PayoutRefused';
import '../golf/css/Golf.css';
import './css/Slots.css';

import Coin from '../../../components/Coin';
import { coinText } from '../../../utils/coinText';
// Reel-stop choreography: all reels blur-spin, then stop left → right
// with a readable beat between each landing. The moment 2 turtles are
// showing while reels are still spinning, the remaining stops shift into
// dramatic slow motion (the classic slot "tease").
const FIRST_STOP_MS = 800;
const STOP_STAGGER_MS = 450;
const TEASE_STAGGER_MS = 1500;

// The blurred strip shown while a reel is spinning — content is cosmetic.
const BLUR_SYMBOLS = ['turtle', 'Q', 'chest', 'J', 'anchor', '10', 'ring', 'K', 'A'];

// The coin and the life ring are drawn rather than typed - see SymbolGlyph.
const Sym = SymbolGlyph;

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

const JACKPOT_TIER_LABEL = { mini: 'MINI JACKPOT!', minor: 'MINOR JACKPOT!', major: 'MAJOR JACKPOT!', jackpot: 'JACKPOT!!!' };

/** The modal's figure, rolled up rather than printed. */
/** What the panel shows of a session. `carried` is what the triggering
 *  spin paid before the round opened (its line win and coin bonus, when
 *  both landed on one spin): settled already, shown here because it was
 *  won in this bonus - see handleBonusDone. */
function panelOf(session) {
  return {
    played: session.played, total: session.total, accrued: session.accrued,
    jackpotWon: session.jackpotWon, carried: session.carried || 0, lastSpin: session.lastSpin,
  };
}

function JackpotAmount({ amount }) {
  const shown = useCountUp(amount, 1400);
  return <div className="slots-jackpot-amount">+{shown.toLocaleString()} <Coin /></div>;
}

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
  const [pendingBonus, setPendingBonus] = useState(null); // { bonusId, prizes, lineWin, bet, cost }
  // The moment a settlement was refused, for PayoutRefused. See settleOrWarn.
  const [refusedAt, setRefusedAt] = useState(null);
  const [freeSpins, setFreeSpins] = useState(null); // { played, total, accrued } while the free-spins bonus runs
  // The free-spins theatre: the full-screen "FREE SPINS" card at the start,
  // "+N" on a retrigger, and the total at the end. See FreeSpinsSplash.
  const [freeSplash, setFreeSplash] = useState(null); // { kind, spins, total, id }
  // The running free-spins session, reachable from the pick-em's onDone so
  // a coin bonus that lands mid-round can hand its coins back to the round.
  const freeSessionRef = useRef(null);
  const [autoPlay, setAutoPlay] = useState(false);
  const [boostOn, setBoostOn] = useState(false);
  const [teasing, setTeasing] = useState(false); // 2 turtles down, slow-motion stops
  const [showPayouts, setShowPayouts] = useState(false);
  const [flash, setFlash] = useState(null); // { kind, title, sub, id }
  const [coinsData, setCoinsData] = useState({ coins: STARTING_COINS, lastBonusDate: null, bonusStreak: 0 });
  const [jackpotPot, setJackpotPot] = useState(JACKPOT_BASE); // live shared progressive pot
  const [jackpotWin, setJackpotWin] = useState(null); // { tier, amount, id } while the win overlay shows
  const [jackpotShareToast, setJackpotShareToast] = useState(false);

  const timersRef = useRef([]);
  useEffect(() => () => timersRef.current.forEach(clearTimeout), []);
  // The server's jackpot answer can arrive after the player has left the
  // screen; a state update then is a React warning and a lost celebration
  // either way, so it is dropped (the coins landed regardless).
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);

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

  // Live progressive jackpot pot — whoever opens Slots first each day
  // lazily catches up its daily growth (see growSlotsJackpotIfNeeded).
  useEffect(() => {
    growSlotsJackpotIfNeeded();
    return listenSlotsJackpot(setJackpotPot);
  }, []);

  // Per-spin cost: Turtle Boost makes every spin pricier in exchange for
  // big turtle odds; Buy Bonus is a one-off spin at a premium with the
  // bonus guaranteed. Line wins/bonus prizes always scale off the plain
  // bet — the premium only buys the trigger odds.
  const spinCost = boostOn ? bet * BOOST_COST_MULT : bet;
  const buyCost = bet * BONUS_BUY_MULT;
  const buyCoinsCost = bet * COIN_BUY_MULT;
  const canSpin = !spinning && spinCost <= coinsData.coins;

  /** Shows `nextGrid` behind a staggered left→right reel-stop animation,
   *  then calls onDone. If two turtles are showing while reels are still
   *  spinning, the remaining stops slow way down, the reels glow and a
   *  chime plays — the anticipation is honest theater, since the outcome is
   *  already decided. The chime is the whole tease; there is deliberately no
   *  spoken callout. Timers live in timersRef. */
  const animateReels = useCallback((nextGrid, onDone) => {
    setWinCells(new Set());
    setReelStopped([false, false, false, false, false]);
    setTeasing(false);
    setGrid(nextGrid);
    playCardDrawSound();
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];

    // Build the stop schedule, switching to slow motion the moment the
    // 2nd turtle lands with at least one reel still to go.
    const delays = [];
    let t = FIRST_STOP_MS;
    let turtles = 0;
    let teaseAt = null;
    for (let i = 0; i < NUM_REELS; i++) {
      delays.push(t);
      turtles += nextGrid[i].filter(s => s === 'turtle').length;
      if (teaseAt === null && turtles >= 2 && i < NUM_REELS - 1) teaseAt = t;
      t += teaseAt !== null ? TEASE_STAGGER_MS : STOP_STAGGER_MS;
    }

    for (let i = 0; i < NUM_REELS; i++) {
      timersRef.current.push(setTimeout(() => {
        setReelStopped(prev => prev.map((s, r) => (r === i ? true : s)));
      }, delays[i]));
    }
    if (teaseAt !== null) {
      timersRef.current.push(setTimeout(() => {
        setTeasing(true);
        playTurnChime();
      }, teaseAt + 50));
    }
    timersRef.current.push(setTimeout(() => { setTeasing(false); onDone(); },
      delays[NUM_REELS - 1] + 250));
  }, []);

  const winCellsFor = (lineWins) => {
    const cells = new Set();
    for (const w of lineWins) {
      for (let r = 0; r < w.count; r++) cells.add(`${r}-${PAYLINES[w.line][r]}`);
    }
    return cells;
  };

  /**
   * Settle a spin and SAY SO IF IT DID NOT LAND.
   *
   * settleSlotsSpin resolves to whether the coins actually moved — false is a
   * refusal that gamblingLedger.js has already reported with its cause. Four
   * places on this screen settle (a plain spin, a jackpot spin, the free-spins
   * session, the pick-em), and every one of them used to fire the write and
   * look away: a refused payout showed +400 on the reels and nothing on the
   * balance, with nothing to say why. One helper so a fifth cannot forget.
   */
  /** Resolves to false when the database refused the settlement, which
   *  the free-spins runner uses to decide whether its round is over. The
   *  `.then` is kept in the exact shape payoutRefused.test.jsx scans for. */
  const settleOrWarn = useCallback((net, staked = false) => {
    const answer = settleSlotsSpin(myUid, net, { staked });
    answer.then(ok => { if (ok === false) setRefusedAt(Date.now()); });
    return answer;
  }, [myUid]);

  /**
   * THE SERVER SAID THE POT IS WON.
   *
   * The grand tier is drawn by the rollSlotsJackpot Cloud Function, not by
   * these reels — see slotsJackpot.js for the hole that closed. By the time
   * this runs the coins are already on the player's document, so everything
   * here is presentation: five diamonds on the reels (painted onto whatever is
   * showing, mid-spin or stopped — the reels only render the grid once they
   * land), the celebration overlay, and auto play switched off for the same
   * reason it is on every other tier.
   */
  const showGrand = useCallback((hit) => {
    if (!mountedRef.current) return;
    setGrid(g => withGrandDiamonds(g));
    setLastWin(w => w + hit.amount);
    playBJWinSound();
    setJackpotWin({ ...hit, id: Date.now() });
    setAutoPlay(false);
  }, []);

  /**
   * Runs a free-spins session from wherever `played` stands.
   *
   * `opening` is the card shown first: 'start' for a fresh round, 'resume'
   * for one picked up from bonusResume.js after the player left the screen.
   * `pendingPickEm` reopens a coin bonus that was on screen when they left,
   * with the prizes it had. The session is snapshotted to the device when
   * the round opens, after every spin that lands, and around a pick-em, and
   * the snapshot is cleared when the round settles - so a round can only be
   * resumed, never repeated.
   *
   * `session` is a plain object owned by this closure chain - timers run
   * once, so there is no StrictMode double-invoke concern here.
   */
  const runFreeSession = useCallback((session, opening, pendingPickEm = null) => {
    setFreeSpins(panelOf(session));
    freeSessionRef.current = session;
    const persist = (pending = null) => {
      if (myUid) saveBonus(myUid, { kind: 'freeSpins', session: sessionSnapshot(session), pending });
    };

    const finish = () => {
      const payout = Math.min(session.accrued, MAX_WIN_MULT * session.bet);
      setLastWin(payout);
      // Settled FIRST, then celebrated: the coins are the player's whether or
      // not they watch the card, and a phone that leaves mid-card loses nothing.
      // The snapshot is cleared only once the write is known to have landed:
      // a refused settlement keeps the round on the device to be finished
      // again on the next visit (see bonusResume.js).
      if (myUid) {
        settleOrWarn(payout - session.owed, session.staked).then(ok => { if (ok !== false) clearBonus(myUid); });
        logCoins({ uid: myUid, source: 'slots', stake: session.stake, amount: payout - session.stake, detail: `Free spins x${session.total}` });
      }
      playBJWinSound();
      setFreeSplash({ kind: 'end', total: payout + session.jackpotWon + (session.carried || 0), spins: session.total, id: Date.now() });
      timersRef.current.push(setTimeout(() => {
        setFreeSplash(null);
        setFreeSpins(null);
        freeSessionRef.current = null;
        setSpinning(false);
      }, SPLASH_MS.end));
    };

    /**
     * A DIAMOND TIER LANDING DURING THE BONUS.
     *
     * Paid on the spot and through its own path, not folded into the session.
     * Two reasons, and both would be bugs the other way round: the session
     * total is clamped at MAX_WIN_MULT × bet, so a pot dropped into it could be
     * silently truncated to a fraction of itself; and jackpot coins are
     * credited by slotsJackpot.js's own batch under its own ledger source, so
     * routing them through the spin settlement would make every winner look
     * like a ledger discrepancy.
     *
     * The round CARRIES ON afterwards. It was paid for, the spins are owed, and
     * stopping it to celebrate would cost the player the rest of them.
     */
    const awardBonusJackpot = (level) => {
      // The grand tier cannot land here: spinReelsLive never shows five
      // diamonds, because the pot is the server's to draw and it draws only
      // for PAID spins. A free spin has no stake, so it has no draw.
      const resolved = level === 'jackpot' ? null : resolveJackpotTier(level, null, session.bet);
      if (!resolved) return 0;
      if (myUid) settleSlotsJackpotWin(myUid, resolved.tier, resolved.amount);
      session.jackpotWon += resolved.amount;
      // Same rule inside the bonus. The free spins themselves carry on — they
      // were paid for and are owed — but nothing new is queued once they end.
      setAutoPlay(false);
      playBJWinSound();
      // The card, not a corner flash: the round pauses for it (see runOne).
      setFreeSplash({ kind: 'jackpot', tier: resolved.tier, total: resolved.amount, id: Date.now() });
      timersRef.current.push(setTimeout(() => setFreeSplash(null), SPLASH_MS.jackpot));
      return resolved.amount;
    };

    const scheduleNext = (hold) => timersRef.current.push(setTimeout(
      session.played < session.total ? runOne : finish,
      session.played < session.total ? hold : 900,
    ));

    // THE COIN BONUS, MID-ROUND. The pick-em opens over the reels, the round
    // waits, and handleBonusDone hands the coins back through session.resume.
    // See evaluateFreeSpin for why coins count in here.
    const openPickEm = (prizes, hold) => {
      session.resume = () => scheduleNext(hold);
      setPendingBonus({ bonusId: Math.random(), prizes, lineWin: 0, bet: session.bet, inFreeSpins: true });
    };

    function runOne() {
      // Free spins inherit the triggering bet, so they keep its jackpot odds —
      // and diamonds land at twice the rate in here. See FREE_SPIN_JACKPOT_MULT.
      const { grid: g } = spinReelsLive(session.bet, FREE_SPIN_JACKPOT_MULT);
      const fr = evaluateFreeSpin(g, session.bet);
      animateReels(g, () => {
        setWinCells(winCellsFor(fr.lineWins));
        session.accrued += fr.totalWin;
        session.lastSpin = { win: fr.totalWin, base: fr.baseWin };
        session.played += 1;
        let hold = 650;
        if (fr.extraSpins > 0) {
          session.total += fr.extraSpins;
          playWinSound(); // retrigger!
          // The card says how many were added, and the round waits for it.
          setFreeSplash({ kind: 'retrigger', spins: fr.extraSpins, id: Date.now() });
          timersRef.current.push(setTimeout(() => setFreeSplash(null), SPLASH_MS.retrigger));
          hold = SPLASH_MS.retrigger + 200;
        }
        if (fr.jackpotLevel && awardBonusJackpot(fr.jackpotLevel) > 0) {
          hold = Math.max(hold, SPLASH_MS.jackpot + 200);
        }
        setFreeSpins(panelOf(session));
        setLastWin(session.accrued);
        if (fr.pickEmTriggered) {
          playWinSound();
          const prizes = rollBonusPrizes(session.bet);
          // The prizes are in the snapshot: a player who leaves with the
          // pick-em open gets the same board back, not a fresh roll.
          persist({ prizes });
          openPickEm(prizes, hold);
          return;
        }
        persist();
        scheduleNext(hold);
      });
    }

    persist(pendingPickEm ? { prizes: pendingPickEm.prizes } : null);
    // A round that had already played out - its settlement was refused last
    // time - has nothing to show but its end.
    if (!pendingPickEm && session.played >= session.total) { finish(); return; }
    // The card first, the reels after: "make it more like a true slot
    // machine of how it displays/feels like winning the free spins".
    setFreeSplash({
      kind: opening, id: Date.now(),
      spins: opening === 'resume' ? Math.max(0, session.total - session.played) : session.total,
    });
    timersRef.current.push(setTimeout(() => {
      setFreeSplash(null);
      if (pendingPickEm) openPickEm(pendingPickEm.prizes, 650);
      else if (session.played < session.total) runOne();
      else finish();
    }, SPLASH_MS.start));
  }, [animateReels, myUid, settleOrWarn]);

  /** The turtle bonus: 10 free spins at the triggering bet, line wins
   *  doubled, and 2+ turtles on a free spin retrigger for more spins on a
   *  sliding scale (see RETRIGGER_TABLE). The whole session accrues into
   *  one payout, settled in a single write at the end.
   *
   *  `owed` is what the settlement still has to take for the triggering spin:
   *  its cost if the stake was not placed up front, zero if it was (see
   *  placeSlotsBet). `stake` is what the spin really cost, for the log line,
   *  and `staked` says the round was already counted. `carried` is what the
   *  triggering spin already paid on its own (see panelOf). */
  const startFreeSpins = useCallback((triggerResult, betAtTrigger, owed, stake = owed, staked = false, carried = 0) => {
    runFreeSession({
      bet: betAtTrigger, owed, stake, staked,
      accrued: triggerResult.totalWin,
      // Diamond tiers won inside the round. Paid on the spot through their own
      // path (see awardBonusJackpot) and NOT part of `accrued`, which is what
      // the round settles - but they are part of what the player won in the
      // round, and the panel and the closing card say so. "If you hit the
      // mini/minor/major during it, it doesn't add it to the total won."
      jackpotWon: 0,
      carried,
      // The last free spin's line win, doubled, with the undoubled figure
      // beside it - so the panel can SHOW the doubling. See the panel.
      lastSpin: null,
      played: 0, total: FREE_SPINS_COUNT,
    }, 'start');
  }, [runFreeSession]);

  // ── A BONUS LEFT MID-WAY IS PICKED UP HERE ──────────────────────────────
  // See bonusResume.js. Deferred by a tick because it is a mount-time restore
  // and every setState in it would otherwise be a cascade in an effect body.
  // The timer is deliberately NOT in timersRef: StrictMode runs this effect,
  // its cleanup and then the effect again, and a tick cancelled by the
  // cleanup would leave the ref saying "restored" with nothing restored.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (!myUid || restoredRef.current) return;
    restoredRef.current = true;
    const snap = loadBonus(myUid);
    if (!snap) return;
    setTimeout(() => {
      if (!mountedRef.current) return;
      setSpinning(true);
      if (snap.kind === 'pickEm') {
        setBet(snap.pending.bet);
        setPendingBonus({ bonusId: Math.random(), ...snap.pending });
        return;
      }
      setBet(snap.session.bet);
      runFreeSession({ ...snap.session, lastSpin: null }, 'resume', snap.pending);
    }, 0);
  }, [myUid, runFreeSession]);

  const runSpin = useCallback(async (kind) => {
    const cost = kind === 'buy' ? bet * BONUS_BUY_MULT
      : kind === 'buyCoins' ? bet * COIN_BUY_MULT
      : boostOn ? bet * BOOST_COST_MULT : bet;
    if (spinning || cost > coinsData.coins) return;
    setSpinning(true);
    setLastWin(0);

    // The admin's 5-diamond button: the server is asked to force the pot, and
    // the diamonds are painted when it answers, like a real hit.
    const forceGrand = typeof kind === 'object' && kind?.forceJackpot >= 5;
    // An ordinary paid spin is the only kind with a draw at the pot. Bought
    // features carry no diamonds by design (see spinReelsForcedBonus), and a
    // forced 3/4 is an admin preview of a tier this phone pays itself.
    const rollsGrand = kind === 'normal';

    // Whole spin resolved right now — everything after is reveal. The grand
    // tier is the one exception: spinReelsLive never shows five diamonds,
    // because that decision is the server's (see rollSlotsJackpot).
    const { grid: nextGrid } = forceGrand ? spinReelsLive(bet)
      : typeof kind === 'object' && kind?.forceJackpot
      ? spinReelsForcedJackpot(kind.forceJackpot)
      : kind === 'buy' ? spinReelsForcedBonus()
      : kind === 'buyCoins' ? spinReelsForcedCoins()
      : boostOn ? spinReelsBoosted(bet) : spinReelsLive(bet);
    const result = evaluateSpin(nextGrid, bet);
    const bonusPrizes = result.pickEmTriggered ? rollBonusPrizes(bet) : null;
    const jackpotResolved = result.jackpotLevel && result.jackpotLevel !== 'jackpot'
      ? resolveJackpotTier(result.jackpotLevel, null, bet)
      : null;

    // ── THE STAKE, THEN THE SERVER'S DRAW, BOTH UNDER THE TURNING REELS ────
    //
    // placeSlotsBet takes the cost in a write the rules validate as a stake;
    // the Cloud Function will not roll without one newer than its last roll,
    // which is what stops a script rolling at the pot for free. Neither is
    // awaited here — the reels start at once and the answer lands whenever it
    // lands (usually well before they stop, a cold function some seconds
    // after). If the stake is refused the spin still plays: it is settled the
    // old way, net at the end, and simply has no draw at the pot this time.
    const staked = rollsGrand && myUid ? placeSlotsBet(myUid, bet, cost) : Promise.resolve(false);
    const grandRoll = forceGrand && myUid
      ? rollSlotsJackpot({ force: true })
      : staked.then(paid => (paid ? rollSlotsJackpot() : null));
    grandRoll.then(hit => { if (hit) showGrand(hit); });

    animateReels(nextGrid, async () => {
      // Reels are all showing — reveal wins, then feature or settle.
      setWinCells(winCellsFor(result.lineWins));
      setLastWin(w => w + result.totalWin + (jackpotResolved?.amount ?? 0));

      // What the settlement still owes for this spin: nothing if the stake
      // already left, the whole cost if it did not.
      const paid = await staked;
      const owed = paid ? 0 : cost;

      if (jackpotResolved) {
        if (myUid) {
          settleOrWarn(result.totalWin - owed, paid);
          settleSlotsJackpotWin(myUid, jackpotResolved.tier, jackpotResolved.amount);
          // Two lines, because the coins take two paths: the spin's own win
          // goes through the daily ledger, and the jackpot is credited by
          // slotsJackpot.js's own batch. Merging them would make every
          // jackpot winner look like a ledger discrepancy — hence the
          // explicit opt-out, which is the one case the game name alone
          // cannot decide.
          logCoins({ uid: myUid, source: 'slots', stake: cost, amount: result.totalWin - cost });
          // The jackpot half is logged by settleSlotsJackpotWin under its own
          // source, so there is nothing to record here.
        }
        playBJWinSound();
        setJackpotWin({ ...jackpotResolved, id: Date.now() });
        // AUTO PLAY STOPS ON A JACKPOT. Otherwise the next spin is queued 700ms
        // later and runs UNDERNEATH the celebration — the reels move behind the
        // overlay, the win you were reading scrolls away, and the machine keeps
        // spending your coins while you are looking at the thing it just paid
        // you. A tier is the one outcome that is worth interrupting for.
        setAutoPlay(false);
        setSpinning(false);
        return;
      }

      // THE PICK-EM GOES FIRST, and hands off to the free spins afterwards if
      // both landed. They used to cancel each other — three turtles beat three
      // coins and the coin bonus was silently dropped — so the best spin in the
      // base game paid less than a worse one.
      if (result.pickEmTriggered) {
        // Hold settlement until the pick-em resolves — one write per spin.
        playWinSound();
        const pending = {
          prizes: bonusPrizes, lineWin: result.totalWin, bet, cost, owed, staked: paid,
          thenFreeSpins: result.freeSpinsTriggered,
        };
        // On the device until it resolves: a player who leaves with the
        // pick-em open finds it open when they come back (bonusResume.js).
        if (myUid) saveBonus(myUid, { kind: 'pickEm', pending });
        setPendingBonus({ bonusId: Math.random(), ...pending });
        return;
      }

      if (result.freeSpinsTriggered) {
        playWinSound();
        startFreeSpins(result, bet, owed, cost, paid);
        return;
      }

      if (myUid) settleOrWarn(result.totalWin - owed, paid);
      if (myUid) logCoins({ uid: myUid, source: 'slots', stake: cost, amount: result.totalWin - cost });
      if (result.totalWin > 0) {
        playBJWinSound();
        setFlash({
          kind: 'win',
          title: result.totalWin >= bet * 50 ? 'BIG WIN!' : 'YOU WON',
          sub: `+${result.totalWin} 🪙`,
          id: Date.now(),
        });
      } else {
        playBJLoseSound();
      }
      setSpinning(false);
    });
  }, [spinning, bet, boostOn, coinsData.coins, myUid, animateReels, startFreeSpins, settleOrWarn, showGrand]);

  const handleSpin = useCallback(() => runSpin('normal'), [runSpin]);
  const handleBuyBonus = useCallback(() => runSpin('buy'), [runSpin]);
  const handleBuyCoins = useCallback(() => runSpin('buyCoins'), [runSpin]);

  // Admin-only: force a specific jackpot tier so each one can be tested
  // without waiting out its (deliberately astronomical) natural odds.
  const amAdmin = isAdmin(user);
  const handleTestJackpot = useCallback((diamonds) => runSpin({ forceJackpot: diamonds }), [runSpin]);

  const handleShareJackpot = useCallback(() => {
    if (!jackpotWin) return;
    const text = `🎰 I just hit the ${JACKPOT_TIER_LABEL[jackpotWin.tier]} on Tuttle Slot Time — ${jackpotWin.amount.toLocaleString()} coins! 💎\ntuttlesgames.com`;
    if (navigator.share) {
      navigator.share({ title: '🎰 Tuttle Slot Time', text }).catch(() => {});
    } else {
      navigator.clipboard?.writeText(text).then(() => {
        setJackpotShareToast(true);
        setTimeout(() => setJackpotShareToast(false), 2200);
      });
    }
  }, [jackpotWin]);

  // Bonus pick-em finished — the raw coin total across every round comes
  // back as an argument, and the pending bonus is read through a ref, so
  // no side effects ever live inside a state-updater function (the
  // StrictMode double-invoke trap caught and fixed in Craps' dice overlay).
  const pendingBonusRef = useRef(null);
  useEffect(() => { pendingBonusRef.current = pendingBonus; }, [pendingBonus]);
  const handleBonusDone = useCallback((rawBonusCoins) => {
    const pb = pendingBonusRef.current;
    if (!pb) return;
    // A pick-em that landed INSIDE the free spins: its coins join the
    // round's total (settled once, at the end, with everything else) and
    // the round resumes where it paused.
    if (pb.inFreeSpins) {
      const session = freeSessionRef.current;
      setPendingBonus(null);
      if (!session) return;
      const bonusWin = clampBonusWin(rawBonusCoins, pb.bet, 0);
      session.accrued += bonusWin;
      setFreeSpins(panelOf(session));
      setLastWin(session.accrued);
      // The pick-em is closed and its coins are in the round: the snapshot
      // says so, in case the player leaves before the next spin lands.
      if (myUid) saveBonus(myUid, { kind: 'freeSpins', session: sessionSnapshot(session), pending: null });
      playBJWinSound();
      setFlash({ kind: 'win', title: 'COIN BONUS!', sub: `+${bonusWin} 🪙`, id: Date.now() });
      session.resume?.();
      return;
    }
    const bonusWin = clampBonusWin(rawBonusCoins, pb.bet, pb.lineWin);
    const totalWin = pb.lineWin + bonusWin;
    setLastWin(totalWin);
    if (myUid) settleOrWarn(totalWin - pb.owed, pb.staked);
    if (myUid) logCoins({ uid: myUid, source: 'slots', stake: pb.cost, amount: totalWin - pb.cost, detail: 'Pick-em bonus' });
    playBJWinSound();
    setFlash({ kind: 'win', title: 'BONUS WIN!', sub: `+${totalWin} 🪙`, id: Date.now() });
    setPendingBonus(null);
    clearBonus(myUid);

    // Both features on one spin: the free spins run straight after the pick-em.
    // They start from ZERO accrued and ZERO cost, because the line win and the
    // stake have both just been settled above — carrying either across would
    // pay the line twice or charge the spin twice. The round is already
    // counted, hence `staked`. What the spin DID pay rides along as `carried`
    // - shown in WON SO FAR and on the closing card, never settled again -
    // because from the player's side it is one bonus: "if you get the coin
    // bonus during free spins it doesn't get added to Won so far".
    if (pb.thenFreeSpins) {
      startFreeSpins({ totalWin: 0 }, pb.bet, 0, 0, true, totalWin);
      return;
    }
    setSpinning(false);
  }, [myUid, startFreeSpins, settleOrWarn]);

  // Auto play: queue the next spin whenever the machine goes idle.
  const handleSpinRef = useRef(handleSpin);
  useEffect(() => { handleSpinRef.current = handleSpin; }, [handleSpin]);
  useEffect(() => {
    // `jackpotWin` is in here as well as being switched off at the two places a
    // tier is awarded. Belt and braces on purpose: the win is credited inside
    // an animation callback, and a queued spin that fires between the award and
    // the state landing would still spend a stake under the overlay.
    if (!autoPlay || spinning || pendingBonus || jackpotWin) return undefined;
    if (coinsData.coins < spinCost) { setAutoPlay(false); return undefined; }
    const t = setTimeout(() => handleSpinRef.current?.(), 700);
    return () => clearTimeout(t);
  }, [autoPlay, spinning, pendingBonus, jackpotWin, coinsData.coins, spinCost]);

  const stepBet = (dir) => {
    if (spinning) return;
    const idx = BET_OPTIONS.indexOf(bet);
    const next = BET_OPTIONS[idx + dir];
    if (next !== undefined && (dir < 0 || next <= coinsData.coins)) setBet(next);
  };

  return (
    <div className={`golf-container golf-game-screen slots-scope${freeSpins ? ' free-spins-mode' : ''}`}>
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Tuttle Slot Time</h2>
        <span style={{ marginLeft: 'auto', marginRight: 8 }}>
          <RulesButton title="How to Play Tuttle Slot Time" tutorial={SlotsTutorial} gameKey="slots"><SlotsRules /></RulesButton>
        </span>
        <div style={{ textAlign: 'right' }}>
          <div className="slots-coins"><Coin /> {coinsData.coins}</div>
        </div>
      </div>

      <div className="slots-body">
        {/* ── SIGN ── */}
        <div className="slots-sign">
          <div className="slots-sign-top">TUTTLE</div>
          <div className="slots-sign-bottom">SLOT TIME</div>
        </div>
        <div className="slots-tagline">
          3+ 🐢 = <strong>{FREE_SPINS_COUNT} FREE SPINS</strong> (line wins {FREE_SPIN_WIN_WORD}!) · 3+ <Coin /> = <strong>COIN BONUS</strong>
        </div>
        <div className="slots-tagline">
          💎 anywhere on screen = <strong>MINI/MINOR/MAJOR/JACKPOT</strong> prizes
        </div>

        <div className="slots-jackpot-pot">
          💎 JACKPOT <strong><Coin /> {jackpotPot.toLocaleString()}</strong>
        </div>

        {amAdmin && (
          <div className="slots-admin-row">
            <span className="slots-admin-label">ADMIN — force a jackpot:</span>
            <button disabled={spinning} onClick={() => handleTestJackpot(2)}>2💎 Mini</button>
            <button disabled={spinning} onClick={() => handleTestJackpot(3)}>3💎 Minor</button>
            <button disabled={spinning} onClick={() => handleTestJackpot(4)}>4💎 Major</button>
            <button disabled={spinning} onClick={() => handleTestJackpot(5)}>5💎 JACKPOT</button>
          </div>
        )}

        {/* The round's own readout: the cabinet changes its colours (see
            .free-spins-mode) and this panel replaces the small pill that was
            here, so being inside the bonus is a place, not a caption. */}
        {freeSpins && (
          <div className="slots-freespins-panel" role="status">
            <div className="slots-fs-label">⭐ FREE SPINS ⭐</div>
            <div className="slots-fs-row">
              <div className="slots-fs-stat">
                <div className="slots-fs-num">{Math.max(0, freeSpins.total - freeSpins.played)}</div>
                <div className="slots-fs-cap">LEFT</div>
              </div>
              <div className="slots-fs-stat">
                <div className="slots-fs-num gold"><Coin /> {(freeSpins.accrued + (freeSpins.jackpotWon || 0) + (freeSpins.carried || 0)).toLocaleString()}</div>
                {/* "WON · WINS DOUBLED" read as a claim about the number
                    beside it, and the number is a running total that also
                    holds undoubled coin-bonus prizes - "kinda misleading to
                    say Wins Doubled when it doesn't pay double". */}
                <div className="slots-fs-cap">WON SO FAR</div>
              </div>
              {/* THE DOUBLING, SHOWN. "I am confused with the wording saying
                  all wins doubled": nothing on screen ever showed a figure
                  being doubled - the reels paid the doubled amount and the
                  total absorbed it - so the claim had nothing to point at.
                  This stat is the last spin's line win with the paytable
                  figure it was doubled from, "+120 · 60 x 2", and it goes
                  quiet on a spin that won nothing. A win the clamp cut short
                  is not a clean double, so the caption then says only LAST
                  SPIN rather than a sum that does not add up. */}
              <div className="slots-fs-stat">
                <div className="slots-fs-num">{freeSpins.lastSpin?.win ? `+${freeSpins.lastSpin.win.toLocaleString()}` : '—'}</div>
                <div className="slots-fs-cap">
                  {freeSpins.lastSpin?.win && freeSpins.lastSpin.win === freeSpins.lastSpin.base * FREE_SPIN_WIN_MULT
                    ? `${freeSpins.lastSpin.base.toLocaleString()} × ${FREE_SPIN_WIN_MULT}`
                    : 'LAST SPIN'}
                </div>
              </div>
            </div>
          </div>
        )}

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
            {/* Nothing for anybody who is not mid-easter-egg. See the component. */}
            <EggStepThreeHint />
          </div>
        )}

        {/* ── REELS ── */}
        <div className="slots-cabinet">
          <div className="slots-reels">
            {grid.map((reel, r) => (
              <div key={r} className={`slots-reel${spinning && !reelStopped[r] ? ' spinning' : ''}${teasing && spinning && !reelStopped[r] ? ' teasing' : ''}`}>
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
        <div className="slots-buy-col">
          <button
            className="slots-buy-btn"
            disabled={spinning || buyCost > coinsData.coins}
            onClick={handleBuyBonus}
            title={`Instantly trigger the Bonus Game for ${buyCost} coins`}
          >
            🐢 BUY BONUS <span className="slots-buy-cost">{buyCost}</span>
          </button>
          <button
            className="slots-buy-btn"
            disabled={spinning || buyCoinsCost > coinsData.coins}
            onClick={handleBuyCoins}
            title={`Instantly trigger the Coin Bonus for ${buyCoinsCost} coins`}
          >
            <Coin /> BUY COINS <span className="slots-buy-cost">{buyCoinsCost}</span>
          </button>
          <button
            className={`slots-boost-btn${boostOn ? ' active' : ''}`}
            disabled={spinning}
            onClick={() => setBoostOn(b => !b)}
            title={`Boosted turtle odds — spins cost ${bet * BOOST_COST_MULT} coins while on`}
          >
            ⚡ BOOST <span className="slots-buy-cost">{bet * BOOST_COST_MULT}/spin</span>
          </button>
        </div>
        <div className="slots-bet">
          <span className="slots-readout-label">Bet</span>
          <div className="slots-bet-stepper">
            <button aria-label="Decrease" onClick={() => stepBet(-1)} disabled={spinning || BET_OPTIONS.indexOf(bet) === 0}>−</button>
            <span className="slots-bet-value">{bet}</span>
            <button aria-label="Increase"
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

      <PayoutRefused at={refusedAt} />

      {flash && (
        <div className={`slots-flash ${flash.kind}`} key={flash.id}>
          <div className="slots-flash-title">{flash.title}</div>
          <div className="slots-flash-sub">{coinText(flash.sub)}</div>
        </div>
      )}

      {freeSplash && (
        <FreeSpinsSplash
          key={freeSplash.id}
          kind={freeSplash.kind}
          spins={freeSplash.spins}
          total={freeSplash.total}
          tier={freeSplash.tier}
        />
      )}

      {pendingBonus && (
        <BonusPickOverlay
          key={pendingBonus.bonusId}
          prizes={pendingBonus.prizes}
          bet={pendingBonus.bet}
          onDone={handleBonusDone}
        />
      )}

      {jackpotWin && (
        <div className={`slots-jackpot-overlay tier-${jackpotWin.tier}`} key={jackpotWin.id}>
          {/* The same rays and roll-up as the free-spins cards - "more of
              like grand when you hit them" - and the tier's OWN diamonds,
              where it always showed three whatever had landed. */}
          <div className="slots-fs-rays" aria-hidden="true" />
          <div className="slots-jackpot-modal">
            <div className="slots-jackpot-diamonds">{'💎'.repeat(JACKPOT_TIER_DIAMONDS[jackpotWin.tier] || 3)}</div>
            <div className="slots-jackpot-title">{JACKPOT_TIER_LABEL[jackpotWin.tier]}</div>
            <JackpotAmount amount={jackpotWin.amount} />
            <div className="slots-jackpot-actions">
              <button className="slots-jackpot-share-btn" onClick={handleShareJackpot}>📤 Share</button>
              <button className="slots-jackpot-close-btn" onClick={() => setJackpotWin(null)}>Awesome!</button>
            </div>
            {jackpotShareToast && <div className="slots-jackpot-share-toast">Copied to clipboard!</div>}
          </div>
        </div>
      )}
    </div>
  );
}
