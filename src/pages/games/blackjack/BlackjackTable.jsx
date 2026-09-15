import { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, onSnapshot, runTransaction, updateDoc } from 'firebase/firestore';
import { db, auth } from '../../../firebase';
import PlayingCard from '../../../components/PlayingCard';
import PlayerAvatar from '../../../components/PlayerAvatar';
import LoadingDots from '../../../components/LoadingDots';
import ConfirmModal from '../../../components/ConfirmModal';
import RoomChat from '../../../components/RoomChat';
import RulesButton from '../../../components/RulesButton';
import BlackjackTutorial from './BlackjackTutorial';
import { BlackjackRules } from './BlackjackHowToPlay';
import { shortName } from '../../../utils/format';
import { listenUserCoins, STARTING_COINS } from '../../../utils/economy/coins';
import { useMyPhotoURL } from '../../../hooks/useMyPhotoURL';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { playTurnChime, playBJWinSound, playBJLoseSound, playCardDrawSound } from '../../../utils/sound';
import { logCoins } from '../../../utils/economy/coinLog';
import { settleRoundPayouts, finishPayoutRound, settleBustedHand } from './utils/settle';
import { FRESH_BETS, betsForRound, editBets, stackTotal, stakeLimitFor, chipFits } from './utils/roundBets';
import {
  createInitialTable, dealRound, applyPlayerAction, advanceAfterAction,
  runDealerTurn, startBettingPhase, sitDown, standUp, placeBet, handValue,
  placeInsurance, insuranceStake, resolveInsurancePhase, joinQueue, leaveQueue, sweepStaleSeats,
  bustLossForSeat, stakeForSeat, canAfford, chipPiles, BET_DENOMINATIONS, NUM_SEATS,
} from './utils/gameLogic';
import '../golf/css/Golf.css';
import './css/Blackjack.css';
import Coin from '../../../components/Coin';
import { coinText } from '../../../utils/coinText';
import {
  CHIP_COLORS, CHIP_TEXT_COLORS, chipColorForAmount, chipTextColorForAmount,
} from '../../../utils/casino/chipLooks';

const TABLE_REF = doc(db, 'blackjackTables', 'main');

// The three places a clicked chip can land — like the Main/PP/21+3 betting
// spots painted on a real blackjack felt.
const BET_TARGETS = [
  { key: 'pp', label: 'Perfect Pairs' },
  { key: 'main', label: 'Main Bet' },
  { key: 'tp', label: '21+3' },
];

// Going around the oval table: outer-left -> mid-left -> inner-left
// (closest to the viewer) -> inner-right -> mid-right -> outer-right -> ...
const POSITIONS_CYCLE = ['outerLeft', 'midLeft', 'innerLeft', 'innerRight', 'midRight', 'outerRight'];
const MY_SEAT_POSITION_INDEX = POSITIONS_CYCLE.indexOf('innerLeft');

/** Rotates the seating order so "my" seat always appears in the front-row
 *  (inner) position closest to the action panel — like sitting at the table. */
// Seats are shown in PLAY ORDER — seat 1 acts first, seat 6 last, reading
// top-left → bottom-right — so it's always obvious whose turn comes next.
function buildSeatRows() {
  return [
    { indices: [0, 1], className: 'bj-row-outer' },
    { indices: [2, 3], className: 'bj-row-mid' },
    { indices: [4, 5], className: 'bj-row-inner' },
  ];
}

export default function BlackjackTable() {
  const navigate = useNavigate();
  const [table, setTable] = useState(null);
  const [loading, setLoading] = useState(true);
  // Lazy: the bare form reads the clock on every render — see useAFKCountdown.
  const [now, setNow] = useState(() => Date.now());
  // ── THE CHIPS BELONG TO ONE ROUND, AND SAY SO ─────────────────────────────
  //
  // These used to be four separate states wiped by an effect keyed on
  // roundNumber, which left a frame where "Place Bet" was enabled and reading
  // LAST round's total. See utils/roundBets.js for the whole story — the logic
  // lives there so it can be tested as arithmetic rather than as a race.
  const roundNumber = table?.roundNumber ?? null;
  const [bets, setBets] = useState(FRESH_BETS);
  const active = betsForRound(bets, roundNumber);
  const chipStack = active.main;
  const ppChips = active.pp;
  const tpChips = active.tp;
  const betTarget = active.target;
  const betAmount = stackTotal(chipStack);
  const ppBet = stackTotal(ppChips);
  const tpBet = stackTotal(tpChips);

  const edit = (change) => setBets(b => editBets(b, roundNumber, change));

  const STACKS = { main: chipStack, pp: ppChips, tp: tpChips };
  const setBetTarget = (target) => edit(() => ({ target }));
  const clearStack = (target) => edit(() => ({ [target]: [] }));
  const addChip = (target, d) => edit(b => ({ [target]: [...b[target], d] }));
  // Piles are per denomination, so removing takes one chip off that pile
  // rather than a specific click out of the middle of the stack.
  const removeChip = (target, d) => edit(b => {
    const i = b[target].lastIndexOf(d);
    return i === -1 ? {} : { [target]: b[target].filter((_, j) => j !== i) };
  });

  const user = auth.currentUser;
  const myUid = user?.uid;
  const myName = user?.displayName || user?.email?.split('@')[0] || 'Player';
  const [myPhotoURL] = useMyPhotoURL(myUid);

  const [coinsData, setCoinsData] = useState({ coins: STARTING_COINS, lastBonusDate: null });
  useEffect(() => {
    if (!myUid) return undefined;
    return listenUserCoins(myUid, setCoinsData);
  }, [myUid]);

  // Friends see "Playing Blackjack" when seated, "Watching Blackjack" otherwise
  const seatedNow = !!table?.seats?.some(s => s.uid === myUid);
  useEffect(() => {
    if (!myUid) return;
    setActiveGame(myUid, { game: 'blackjack', status: seatedNow ? 'playing' : 'watching' });
    return () => { clearActiveGame(myUid); };
  }, [myUid, seatedNow]);

  // ── TABLE LISTENER (creates the table if it doesn't exist yet) ──────────────
  useEffect(() => {
    const unsub = onSnapshot(TABLE_REF, async snap => {
      if (!snap.exists()) {
        try {
          await runTransaction(db, async tx => {
            const s = await tx.get(TABLE_REF);
            if (!s.exists()) tx.set(TABLE_REF, createInitialTable());
          });
        } catch {
          // another client created it first — fine
        }
        return;
      }
      setTable(snap.data());
      setLoading(false);
    });
    return unsub;
  }, []);

  // ── 1s CLOCK (drives countdown displays) ─────────────────────────────────────
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // ── PRESENCE HEARTBEAT (while seated) ────────────────────────────────────
  // Lets any client's tick notice a seat whose player closed the tab (or lost
  // connection) and free it — see sweepStaleSeats. Only written while
  // actually seated; spectators/queued players don't hold up anything. The
  // effect re-arms on the seated transition so the FIRST ping lands the
  // moment you sit down — an interval-only ping left a freshly seated player
  // heartbeat-less for up to 8s while the stale sweep runs every 1s.
  const isSeated = !!table?.seats?.some(s => s.uid === myUid);
  useEffect(() => {
    if (!myUid || !isSeated) return;
    const ping = () => updateDoc(TABLE_REF, { [`presence.${myUid}`]: Date.now() }).catch(() => {});
    ping();
    const id = setInterval(ping, 8000);
    return () => clearInterval(id);
  }, [myUid, isSeated]);

  // ── PHASE TRANSITION TICK (any client can drive the table forward) ──────────
  // The last round this client sent settlements for — see the payout branch.
  const settledRoundRef = useRef(0);
  const tick = useCallback(async () => {
    // The round whose payouts still have to be written, if this tick is the one
    // that closes a round. Reset inside the callback rather than outside it
    // because Firestore RE-RUNS the callback on contention — a value left over
    // from an attempt that lost the race would settle a round this client did
    // not actually close.
    let toSettle = null;
    let advanceDue = false;
    try {
      await runTransaction(db, async tx => {
        toSettle = null;
        advanceDue = false;
        const snap = await tx.get(TABLE_REF);
        if (!snap.exists()) return;
        const t = snap.data();
        const time = Date.now();

        // Free any seat whose player went stale (closed the tab, lost
        // connection) before doing anything phase-specific this tick — a
        // seat nobody will ever act on can otherwise block the table (and
        // anyone queued behind it) forever. See sweepStaleSeats.
        const swept = sweepStaleSeats(t, time);
        if (swept !== t) {
          tx.set(TABLE_REF, swept);
          return; // let the next tick handle whatever phase transition follows
        }

        if (t.phase === 'betting') {
          if (time >= t.bettingEndsAt) tx.set(TABLE_REF, dealRound(t));
          return;
        }

        if (t.phase === 'insurance') {
          if (time >= t.insuranceEndsAt) tx.set(TABLE_REF, resolveInsurancePhase(t));
          return;
        }

        if (t.phase === 'playerTurns') {
          if (t.activeSeat === null || time < t.turnDeadline) return;
          // Ran out of time — auto-stand, whether they're still there or not.
          tx.set(TABLE_REF, advanceAfterAction(applyPlayerAction(t, t.activeSeat, 'stand')));
          return;
        }

        if (t.phase === 'dealerTurn') {
          if (time >= t.turnDeadline) tx.set(TABLE_REF, runDealerTurn(t));
          return;
        }

        if (t.phase === 'payout') {
          // THE PAYOUTS DELIBERATELY DO NOT HAPPEN IN HERE, and neither does
          // the advance. Both used to, in this transaction, and each way round
          // broke the game differently — one refusal wedging the table for
          // everybody, then every payout in the game being refused silently.
          // settle.js owns that ordering and the two failures behind it.
          //
          // AND IT NO LONGER WAITS FOR payoutEndsAt. It used to `return` until
          // the hold expired and settle after, so the wait for coins was the
          // display window PLUS the settlement, and the balance changed on the
          // same frame as the next deal. The hold is time to look at the hand,
          // not time for anything to happen — so the round is settled from the
          // first payout tick and only the advance waits on the clock.
          toSettle = t;
          advanceDue = time >= t.payoutEndsAt;
        }
      });

      if (toSettle) {
        // Settle, THEN advance — see finishPayoutRound, which owns that order
        // and the reason it matters.
        const round = toSettle.roundNumber;
        await finishPayoutRound({
          table: toSettle,
          myUid,
          // ONCE PER ROUND PER CLIENT. This is entered on every tick of the
          // payout phase now, not just the last. settleRoundPayouts is
          // idempotent — settlementFor declines a seat already paid for this
          // round — but it finds that out by re-reading every seat's document,
          // so unguarded this would multiply the reads on the busiest path in
          // the game by the length of the hold, on every client at the table,
          // for writes that are then all declined.
          settle: settledRoundRef.current === round
            ? async () => {}
            : settleRoundPayouts,
          // True while the finished hand is still on screen. The round is paid;
          // it is the next deal that is waiting.
          hold: !advanceDue,
          // ── THE ADVANCE RE-CHECKS WHAT IT READ ──────────────────────────
          //
          // Its own transaction, and it only writes if the table is still in
          // 'payout' at the round we settled. Two clients can reach here at
          // once, and without that guard the second advances a round the first
          // already advanced — dealing one round and skipping the next.
          //
          // If this client dies between the settlement and here, the table
          // stays in 'payout' and the next tick from anybody picks it up:
          // seats already settled return null from settlementFor, so nobody is
          // paid twice. Strictly better than the old arrangement, where a
          // client dying at the same moment left a round paid by nobody.
          advance: async (roundNumber) => {
            try {
              await runTransaction(db, async tx => {
                const snap = await tx.get(TABLE_REF);
                if (!snap.exists()) return;
                const t = snap.data();
                if (t.phase !== 'payout' || t.roundNumber !== roundNumber) return;
                tx.set(TABLE_REF, startBettingPhase(t));
              });
            } catch { /* contention — the next tick advances it */ }
          },
        });
        // After the attempt, not after a success: nothing in settleRoundPayouts
        // throws (it catches per seat and reports), and the code this replaced
        // got exactly one attempt per round anyway.
        settledRoundRef.current = round;
      }
    } catch {
      // contention with another client — ignore, will retry next tick
    }
  }, [myUid]);

  useEffect(() => {
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [tick]);

  // ── ACTIONS ───────────────────────────────────────────────────────────────
  const handleSit = useCallback(async (seatIndex) => {
    try {
      await runTransaction(db, async tx => {
        const snap = await tx.get(TABLE_REF);
        if (!snap.exists()) return;
        const tbl = snap.data();
        // Mid-round the seat can't change hands — reserve it via the queue and
        // the auto-seater places you the moment the round ends.
        tx.set(TABLE_REF, tbl.phase === 'betting'
          ? sitDown(tbl, seatIndex, myUid, myName, myPhotoURL)
          : joinQueue(tbl, myUid, myName, myPhotoURL));
      });
    } catch { /* ignore */ }
  }, [myUid, myName, myPhotoURL]);

  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);

  // Stand up (if seated) and head back to the Games page in one motion
  const handleLeaveTable = useCallback(async () => {
    setShowLeaveConfirm(false);
    try {
      await runTransaction(db, async tx => {
        const snap = await tx.get(TABLE_REF);
        if (!snap.exists()) return;
        const t = snap.data();
        const seatIndex = t.seats.findIndex(s => s.uid === myUid);
        if (seatIndex !== -1) tx.set(TABLE_REF, standUp(t, seatIndex, myUid));
      });
    } catch { /* ignore */ }
    navigate('/home');
  }, [myUid, navigate]);

  const handleStand = useCallback(async (seatIndex) => {
    if (!myUid) return;
    try {
      await runTransaction(db, async tx => {
        const snap = await tx.get(TABLE_REF);
        if (!snap.exists()) return;
        tx.set(TABLE_REF, standUp(snap.data(), seatIndex, myUid));
      });
    } catch { /* ignore */ }
  }, [myUid]);

  /**
   * "Take a Seat" — drop straight into the first free chair instead of
   * queueing for one. Only the queue path used to exist, so a player would
   * be told they were in line even with three empty seats in front of them,
   * and had to wait for the next round tick to be auto-seated.
   *
   * The seat is chosen INSIDE the transaction from freshly-read state, not
   * from the render's snapshot, so two people tapping at the same moment
   * can't both aim at seat 0 — the loser re-reads and takes the next one.
   * Mid-round there's nothing to take (seats can't change hands until the
   * round ends), so that still falls back to the queue, as does a full table.
   */
  const handleJoinQueue = useCallback(async () => {
    try {
      await runTransaction(db, async tx => {
        const snap = await tx.get(TABLE_REF);
        if (!snap.exists()) return;
        const tbl = snap.data();
        const freeSeat = tbl.phase === 'betting'
          ? tbl.seats.findIndex(s => !s.occupied || !s.uid)
          : -1;
        tx.set(TABLE_REF, freeSeat !== -1
          ? sitDown(tbl, freeSeat, myUid, myName, myPhotoURL)
          : joinQueue(tbl, myUid, myName, myPhotoURL));
      });
    } catch { /* ignore */ }
  }, [myUid, myName, myPhotoURL]);

  const handleLeaveQueue = useCallback(async () => {
    try {
      await runTransaction(db, async tx => {
        const snap = await tx.get(TABLE_REF);
        if (!snap.exists()) return;
        tx.set(TABLE_REF, leaveQueue(snap.data(), myUid));
      });
    } catch { /* ignore */ }
  }, [myUid]);

  const handlePlaceBet = useCallback(async () => {
    if (!myUid || betAmount <= 0) return;
    const userRef = doc(db, 'users', myUid);
    try {
      await runTransaction(db, async tx => {
        const snap = await tx.get(TABLE_REF);
        const userSnap = await tx.get(userRef);
        if (!snap.exists()) return;
        const t = snap.data();
        if (t.phase !== 'betting') return;
        const seatIndex = t.seats.findIndex(s => s.uid === myUid);
        if (seatIndex === -1) return;
        const coins = userSnap.exists() && typeof userSnap.data().coins === 'number' ? userSnap.data().coins : STARTING_COINS;
        const total = betAmount + ppBet + tpBet;
        if (total > coins) return;
        tx.set(TABLE_REF, placeBet(t, seatIndex, betAmount, {
          perfectPairs: ppBet,
          twentyOnePlusThree: tpBet,
        }));
      });
    } catch { /* ignore */ }
  }, [myUid, betAmount, ppBet, tpBet]);

  // One tap re-places exactly last hand's bet (main + side bets)
  const handleRebet = useCallback(async () => {
    const lb = table?.seats?.find(s => s.uid === myUid)?.lastBet;
    if (!myUid || !lb?.main) return;
    const userRef = doc(db, 'users', myUid);
    try {
      await runTransaction(db, async tx => {
        const snap = await tx.get(TABLE_REF);
        const userSnap = await tx.get(userRef);
        if (!snap.exists()) return;
        const t = snap.data();
        if (t.phase !== 'betting') return;
        const seatIndex = t.seats.findIndex(s => s.uid === myUid);
        if (seatIndex === -1) return;
        const coins = userSnap.exists() && typeof userSnap.data().coins === 'number' ? userSnap.data().coins : STARTING_COINS;
        const total = lb.main + (lb.pp || 0) + (lb.tp || 0);
        if (total > coins) return;
        tx.set(TABLE_REF, placeBet(t, seatIndex, lb.main, {
          perfectPairs: lb.pp || 0,
          twentyOnePlusThree: lb.tp || 0,
        }));
      });
    } catch { /* ignore */ }
  }, [myUid, table]);

  const handleInsurance = useCallback(async (takeInsurance) => {
    if (!myUid) return;
    const userRef = doc(db, 'users', myUid);
    try {
      await runTransaction(db, async tx => {
        const snap = await tx.get(TABLE_REF);
        if (!snap.exists()) return;
        const t = snap.data();
        if (t.phase !== 'insurance') return;
        const seatIndex = t.seats.findIndex(s => s.uid === myUid);
        if (seatIndex === -1) return;
        if (takeInsurance) {
          const userSnap = await tx.get(userRef);
          const coins = userSnap.exists() && typeof userSnap.data().coins === 'number' ? userSnap.data().coins : STARTING_COINS;
          const cost = insuranceStake(t.seats[seatIndex].bet);
          if (!canAfford(t.seats[seatIndex], coins, cost)) return;
        }
        tx.set(TABLE_REF, placeInsurance(t, seatIndex, takeInsurance));
      });
    } catch { /* ignore */ }
  }, [myUid]);

  const handleAction = useCallback(async (action) => {
    if (!myUid) return;
    const userRef = doc(db, 'users', myUid);
    try {
      await runTransaction(db, async tx => {
        const snap = await tx.get(TABLE_REF);
        if (!snap.exists()) return;
        const t = snap.data();
        if (t.phase !== 'playerTurns') return;
        const seatIndex = t.seats.findIndex(s => s.uid === myUid);
        if (seatIndex === -1 || t.activeSeat !== seatIndex) return;

        if (action === 'double' || action === 'split') {
          const userSnap = await tx.get(userRef);
          const coins = userSnap.exists() && typeof userSnap.data().coins === 'number' ? userSnap.data().coins : STARTING_COINS;
          const hand = t.seats[seatIndex].hands[t.activeHand];
          // Against everything at risk, not this hand alone — see outstandingStake.
          if (!canAfford(t.seats[seatIndex], coins, hand.bet)) return;
        }

        tx.set(TABLE_REF, applyPlayerAction(t, seatIndex, action, myUid));
      });
    } catch { /* ignore */ }
  }, [myUid]);

  // ── BIG PERSONAL MOMENTS: 21! / BUST / YOU WIN / PUSH ─────────────────────
  const [flash, setFlash] = useState(null); // { kind, title, sub, cards, id }
  const flashedHandRef = useRef(new Set());
  const payoutFlashRef = useRef(0);
  const turnChimeRef = useRef('');

  // Ding when it becomes YOUR turn
  useEffect(() => {
    if (table?.phase !== 'playerTurns' || table.activeSeat == null) return;
    const seat = table.seats[table.activeSeat];
    if (seat?.uid !== myUid) return;
    const key = `${table.roundNumber}-${table.activeSeat}-${table.activeHand}`;
    if (turnChimeRef.current === key) return;
    turnChimeRef.current = key;
    playTurnChime();
  }, [table?.phase, table?.activeSeat, table?.activeHand, table?.roundNumber, myUid]);

  const mySeatLive = table?.seats?.find(s => s.uid === myUid);
  const myHandsKey = mySeatLive?.hands?.map(h => h.cards?.length || 0).join(',') || '';

  // Fires the INSTANT one of my hands busts, hits 21, doubles, or is a dealt
  // BLACKJACK — even if the turn already advanced in the same table update.
  // That's not just theoretical: when you're the LAST seat left to act (the
  // only human at the table, or simply the last one still playing),
  // applyPlayerAction's advanceAfterAction finds no next hand and calls
  // revealDealerHole in that SAME write — so the very first snapshot the
  // client ever sees already has phase 'dealerTurn' (or, if the dealer
  // resolves instantly, 'payout'). Restricting this to 'playerTurns' only
  // meant that exact case — hitting into 21/a bust, or doubling — never
  // flashed at all. Hand cards themselves are untouched by dealerTurn/
  // payout (only dealer cards and result/payout fields change), so it's
  // safe to still catch them here; the flashedHandRef key (below) already
  // prevents any double-fire once the round moves on.
  useEffect(() => {
    const inPlay = table?.phase === 'playerTurns' || table?.phase === 'insurance'
      || table?.phase === 'dealerTurn' || table?.phase === 'payout';
    if (!inPlay || !mySeatLive?.hands?.length) return;
    mySeatLive.hands.forEach((h, hi) => {
      const len = h.cards?.length || 0;
      const key = `${table.roundNumber}-${hi}-${len}`;
      if (len < 2 || flashedHandRef.current.has(key)) return;
      const { value } = handValue(h.cards);
      const cards = [...h.cards];

      // Natural 21 on the deal — celebrate immediately, not at payout
      if (len === 2 && value === 21 && !h.fromSplit) {
        flashedHandRef.current.add(key);
        setFlash({ kind: 'win', title: 'BLACKJACK!', sub: 'Pays 3 to 2', cards, id: Date.now() });
        playBJWinSound();
        return;
      }
      if (len < 3) return;

      flashedHandRef.current.add(key);
      if (value > 21) {
        setFlash({ kind: 'bust', title: 'BUSTED!', sub: `${value} — over 21`, cards, id: Date.now() });
        playBJLoseSound();
        settleBustedHand(myUid, table.roundNumber, bustLossForSeat(mySeatLive));
      } else if (value === 21) {
        setFlash({ kind: 'twentyone', title: '21!', sub: 'Right on the number', cards, id: Date.now() });
        playBJWinSound();
      } else if (h.doubled && len === 3) {
        // Show what the double-down drew — bet is locked, one card, done
        setFlash({ kind: 'info', title: `${value}`, sub: `Doubled down — bet is now ${h.bet} 🪙`, cards, id: Date.now() });
      }
    });
  }, [myHandsKey, table?.phase]);

  // Card-dealing sounds — any new card on the felt (mine, others', dealer's)
  const totalCards = table
    ? (table.dealer?.cards?.length || 0)
      + table.seats.reduce((n, s) => n + (s.hands || []).reduce((m, h) => m + (h.cards?.length || 0), 0), 0)
    : 0;
  const prevCardsRef = useRef(null);
  useEffect(() => {
    const prev = prevCardsRef.current;
    prevCardsRef.current = totalCards;
    if (prev === null) return;                 // first snapshot after load
    if (totalCards > prev) {
      playCardDrawSound();
      if (totalCards - prev > 1) setTimeout(() => playCardDrawSound(), 150);
    }
  }, [totalCards]);

  useEffect(() => {
    if (table?.phase !== 'payout' || payoutFlashRef.current === table.roundNumber) return;
    payoutFlashRef.current = table.roundNumber;
    const seat = table.seats.find(s => s.uid === myUid);
    if (!seat || typeof seat.lastNetChange !== 'number') return;
    const net = seat.lastNetChange;
    const natural = seat.hands?.length === 1 && seat.hands[0]?.cards?.length === 2
      && handValue(seat.hands[0].cards).value === 21;
    if (net > 0) {
      setFlash({ kind: 'win', title: natural ? 'BLACKJACK PAYS' : 'YOU WIN', sub: `+${net} 🪙`, id: Date.now() });
      playBJWinSound();
    } else if (net < 0) {
      // If every hand busted, the instant BUSTED! flash already told the
      // story — don't repeat it at payout.
      const allBusted = (seat.hands?.length || 0) > 0
        && seat.hands.every(h => handValue(h.cards).value > 21);
      if (!allBusted) {
        setFlash({ kind: 'lose', title: 'DEALER WINS', sub: `${net} 🪙`, id: Date.now() });
        playBJLoseSound();
      }
    } else if ((seat.hands?.length || 0) > 0) {
      setFlash({ kind: 'push', title: 'PUSH', sub: 'Bet returned', id: Date.now() });
    }
    // The casino tracker's line for this round.
    //
    // It IS counted against the daily gambling ledger now. It used to be the
    // one casino game that was not, and that is exactly why it was the one
    // that could be compounded into billions — the per-write bound scales with
    // the balance, so each win raises the next allowed win. settleRoundPayouts
    // and settleBustedHand both write `gambDay`/`gambNet` now; casinoLog.js
    // decides that from the game name, so LEDGER_GAMES has to agree.
    //
    // Logged from the PLAYER'S own
    // client rather than from tick()'s payout transaction, because that
    // transaction is run by whichever client gets there first — it settles
    // every seat, and a rule that only lets you write your own bets would
    // refuse it. This effect is already guarded to run once per round per
    // client (payoutFlashRef), and each client only ever describes its own
    // seat, so every round produces exactly one line per player.
    logCoins({
      uid: myUid, source: 'blackjack', stake: stakeForSeat(seat), amount: net,
      detail: `Round ${table.roundNumber}`,
    });
  }, [table?.phase, table?.roundNumber]);

  useEffect(() => {
    if (!flash) return;
    // 21/BUST linger longer so you actually see the cards that did it
    const ms = flash.kind === 'bust' || flash.kind === 'twentyone' ? 3400 : 2600;
    const t = setTimeout(() => setFlash(null), ms);
    return () => clearTimeout(t);
  }, [flash?.id]);

  // ── AUTO-REBET: quietly repeat last hand's bet every round ────────────────
  // Session-only, never persisted — always starts off on a fresh visit, so
  // it can't show "Stop auto-bet" from a toggle left on in an earlier visit.
  const [autoRebet, setAutoRebet] = useState(false);
  const toggleAutoRebet = (on) => setAutoRebet(on);

  useEffect(() => {
    if (!autoRebet || table?.phase !== 'betting') return;
    const seat = table.seats.find(s => s.uid === myUid);
    if (!seat || seat.bet > 0 || !seat.lastBet?.main) return;
    const total = seat.lastBet.main + (seat.lastBet.pp || 0) + (seat.lastBet.tp || 0);
    if (coinsData.coins < total) return;
    const timer = setTimeout(() => handleRebet(), 900);
    return () => clearTimeout(timer);
  }, [autoRebet, table?.phase, table?.roundNumber, coinsData.coins, myUid]);

  // ── LOADING GUARD ─────────────────────────────────────────────────────────
  if (loading || !table) {
    return (
      <div className="golf-container golf-game-screen bj-scope">
        <div className="golf-header">
          <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2><LoadingDots label="Loading table" /></h2>
        </div>
      </div>
    );
  }

  const mySeatIndex = table.seats.findIndex(s => s.uid === myUid);
  const mySeat = mySeatIndex !== -1 ? table.seats[mySeatIndex] : null;
  const isMyTurn = table.phase === 'playerTurns' && table.activeSeat === mySeatIndex && mySeatIndex !== -1;
  const myHand = isMyTurn ? mySeat.hands[table.activeHand] : null;
  const canDouble = !!myHand && myHand.cards.length === 2 && !myHand.fromSplit;
  const canSplit = !!myHand && myHand.cards.length === 2 && !myHand.fromSplit
    && mySeat.hands.length === 1 && myHand.cards[0].value === myHand.cards[1].value;
  const canAffordExtra = !!mySeat && !!myHand && canAfford(mySeat, coinsData.coins, myHand.bet);

  const dealerValue = table.dealer.cards.every(c => c.faceUp) ? handValue(table.dealer.cards).value : null;

  const secondsLeft = (deadline) => Math.max(0, Math.ceil(((deadline || 0) - now) / 1000));

  const seatRows = buildSeatRows();

  // Who acts after the current seat — for the "NEXT" tag
  const nextSeatIndex = table.phase === 'playerTurns' && table.activeSeat != null
    ? table.seats.findIndex((s, i) => i > table.activeSeat && s.occupied && (s.hands?.length || 0) > 0)
    : -1;

  const myQueuePosition = (table.queue || []).findIndex(q => q.uid === myUid);
  // A seat tagged occupied with no uid is leftover data from the old
  // bot-filled table (every real seat always carries a uid) — treat it as
  // open, same as gameLogic.js's isSeatFree.
  const hasOpenSeat = table.seats.some(s => !s.occupied || !s.uid);
  // Seats only change hands between rounds, so an open chair mid-round still
  // means queueing — the button says so rather than promising a seat.
  const canSitNow = hasOpenSeat && table.phase === 'betting';

  const insuranceCost = mySeat ? insuranceStake(mySeat.bet) : 0;
  const showInsurancePrompt = table.phase === 'insurance' && mySeat
    && mySeat.hands.length > 0 && !mySeat.sideBets.insuranceDecided;

  return (
    <div className="golf-container golf-game-screen bj-scope">
      <div className="golf-header">
        <button aria-label="Back"
          className="golf-back-btn"
          onClick={() => (mySeatIndex !== -1 ? setShowLeaveConfirm(true) : navigate('/home'))}
        >
          &#8592;
        </button>
        <h2>Blackjack</h2>
        {autoRebet && mySeatIndex !== -1 && (
          <button className="bj-autobet-pill" onClick={() => toggleAutoRebet(false)}>
            🔁 Stop auto-bet
          </button>
        )}
        <span style={{ marginLeft: 'auto', marginRight: 8 }}>
          <RulesButton title="How to Play Blackjack" tutorial={BlackjackTutorial} gameKey="blackjack"><BlackjackRules /></RulesButton>
        </span>
        <div style={{ textAlign: 'right' }}>
          <div className="bj-coins"><Coin /> {coinsData.coins}</div>
        </div>
      </div>
      {/* The rooms' chat, on the one shared table: the first chat with no
          room code in front of it. Blocks and the report sheet apply. */}
      <RoomChat roomCollection="blackjackTables" roomId="main" />

      {showLeaveConfirm && (
        <ConfirmModal
          title="Leave the Table?"
          message={table?.phase !== 'betting' && (table?.seats?.[mySeatIndex]?.hands?.length || 0) > 0
            ? "A hand is in progress — you'll be auto-stood on any remaining decisions, then your seat opens up."
            : "You'll give up your seat (your coins are safe)."}
          actions={[
            { label: 'Stand Up & Leave', className: 'golf-btn danger', onClick: handleLeaveTable },
            { label: 'Keep Playing', className: 'golf-btn', onClick: () => setShowLeaveConfirm(false) },
          ]}
        />
      )}

      {flash && (
        <div className={`bj-flash ${flash.kind}${flash.cards ? ' with-cards' : ''}`} key={flash.id}>
          <div className="bj-flash-title">{flash.title}</div>
          {flash.cards && (
            <div className="bj-flash-cards">
              {flash.cards.map((c, i) => <PlayingCard key={i} card={c} />)}
            </div>
          )}
          {flash.sub && <div className="bj-flash-sub">{coinText(flash.sub)}</div>}
        </div>
      )}

      <div className="bj-table-body">
        <div className="bj-felt">
          <div className="bj-felt-banner">
            <span className="bj-felt-title">Blackjack Pays 3 to 2</span>
            <span className="bj-felt-sub">Dealer Must Stand on All 17s</span>
          </div>

          {/* ── DEALER ── */}
          <div className="bj-dealer">
            <div className="bj-dealer-label">
              Dealer {dealerValue !== null && <span className="bj-hand-value">{dealerValue}</span>}
            </div>
            <div className="bj-card-row">
              {table.dealer.cards.map((c, i) => <PlayingCard key={i} card={c} />)}
            </div>
          </div>

          {table.phase === 'insurance' && <div className="bj-insurance-line">Insurance Pays 2 to 1</div>}

          <div className="bj-phase-msg">{phaseMessage(table, mySeatIndex)}</div>

          {/* ── SEATS ── */}
          <div className="bj-seats">
            {seatRows.map(({ indices, className }) => (
              <div key={className} className={`bj-seat-row ${className}`}>
                {indices.map(i => (
                  <div key={i} className="bj-seat-wrap">
                    <SeatView
                      seat={table.seats[i]}
                      seatIndex={i}
                      isMe={i === mySeatIndex}
                      isNext={i === nextSeatIndex}
                      isActive={table.phase === 'playerTurns' && table.activeSeat === i}
                      activeHand={table.activeHand}
                      phase={table.phase}
                      canSit={false}
                      canStand={i === mySeatIndex}
                      onSit={() => handleSit(i)}
                      onStand={() => handleStand(i)}
                      pendingChips={i === mySeatIndex && table.phase === 'betting' && table.seats[i].bet === 0 ? chipStack : null}
                      pendingPP={i === mySeatIndex && table.phase === 'betting' && table.seats[i].bet === 0 ? ppChips : null}
                      pendingTP={i === mySeatIndex && table.phase === 'betting' && table.seats[i].bet === 0 ? tpChips : null}
                    />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── SPECTATOR / QUEUE PANEL ── */}
      {mySeatIndex === -1 && (
        <div className="bj-action-panel">
          {myQueuePosition !== -1 ? (
            <>
              <div className="bj-info">
                You're <strong>#{myQueuePosition + 1} in line</strong> — you'll be seated automatically
                as soon as a chair opens up.
              </div>
              <button className="golf-btn" onClick={handleLeaveQueue} style={{ width: '100%' }}>Leave Queue</button>
            </>
          ) : (
            <>
              <div className="bj-info">
                {canSitNow
                  ? "There's an open chair — sit down and get your bet in."
                  : hasOpenSeat
                    ? "A chair is open, but this round is already underway — you'll be seated the moment it finishes."
                    : 'Every chair is taken — get in line and the next open chair is yours.'}
              </div>
              <button className="golf-btn primary" onClick={handleJoinQueue} style={{ width: '100%' }}>
                {canSitNow ? 'Take a Seat' : 'Get in Line'}
              </button>
            </>
          )}
        </div>
      )}

      {/* ── BETTING PANEL ── */}
      {table.phase === 'betting' && mySeat && (
        <div className="bj-action-panel">
          <div className="bj-countdown">Betting closes in {secondsLeft(table.bettingEndsAt)}s</div>
          {mySeat.bet > 0 ? (
            <div className="bj-info">
              Bet placed: <strong>{mySeat.bet + (mySeat.sideBets?.perfectPairs || 0) + (mySeat.sideBets?.twentyOnePlusThree || 0)}</strong> coins
              {(mySeat.sideBets?.perfectPairs > 0 || mySeat.sideBets?.twentyOnePlusThree > 0) && (
                <span style={{ opacity: 0.7 }}>
                  {' '}({mySeat.bet} main
                  {mySeat.sideBets?.perfectPairs > 0 && `, ${mySeat.sideBets.perfectPairs} PP`}
                  {mySeat.sideBets?.twentyOnePlusThree > 0 && `, ${mySeat.sideBets.twentyOnePlusThree} 21+3`})
                </span>
              )}. Waiting for the deal...
            </div>
          ) : (
            <>
              {mySeat.lastBet?.main > 0 && (
                <button className="golf-btn primary" style={{ width: '100%' }} onClick={handleRebet}>
                  Rebet {mySeat.lastBet.main + (mySeat.lastBet.pp || 0) + (mySeat.lastBet.tp || 0)} <Coin /> — same as last hand
                </button>
              )}
              {mySeat.lastBet?.main > 0 && (
                <label className="bj-autorebet">
                  <input
                    type="checkbox"
                    checked={autoRebet}
                    onChange={e => toggleAutoRebet(e.target.checked)}
                  />
                  Auto-rebet every round
                </label>
              )}
              <div className="bj-bet-targets">
                {BET_TARGETS.map(t => (
                  <button key={t.key}
                    className={`bj-bet-target${betTarget === t.key ? ' selected' : ''}`}
                    onClick={() => setBetTarget(t.key)}>
                    <span className="bj-bet-target-label">{t.label}</span>
                    <span className="bj-bet-target-amount">{{ main: betAmount, pp: ppBet, tp: tpBet }[t.key]}</span>
                  </button>
                ))}
              </div>

              <div className="bj-chip-stack-row">
                {STACKS[betTarget].length === 0 ? (
                  <span className="bj-chip-stack-hint">Tap a chip to place it on {BET_TARGETS.find(t => t.key === betTarget).label}</span>
                ) : (
                  chipPiles(STACKS[betTarget]).map(({ denomination, count }) => (
                    <button key={denomination} className="bj-stack-chip"
                      style={{ '--chip-color': CHIP_COLORS[denomination], color: CHIP_TEXT_COLORS[denomination] || '#fff' }}
                      title={`${count} × ${denomination} — tap to take one back`}
                      onClick={() => removeChip(betTarget, denomination)}>
                      {denomination}
                      {count > 1 && <span className="bj-stack-chip-count">×{count}</span>}
                    </button>
                  ))
                )}
              </div>
              {STACKS[betTarget].length > 0 && (
                <div className="bj-bet-row">
                  <button className="golf-btn small" onClick={() => clearStack(betTarget)}>Clear {BET_TARGETS.find(t => t.key === betTarget).label}</button>
                </div>
              )}
              <div className="bj-chip-row">
                {BET_DENOMINATIONS.map(d => (
                  <button key={d} className="bj-denom-chip"
                    style={{ '--chip-color': CHIP_COLORS[d], color: CHIP_TEXT_COLORS[d] || '#fff' }}
                    // Two refusals, and only one is about money — see chipFits.
                    // The hint below names the limit because both grey the chip.
                    disabled={betAmount + ppBet + tpBet + d > coinsData.coins || !chipFits(STACKS, betTarget, d)}
                    onClick={() => addChip(betTarget, d)}>
                    {d}
                  </button>
                ))}
              </div>
              <div className="bj-chip-stack-hint">Table limit: {stakeLimitFor(betTarget).toLocaleString()} on {BET_TARGETS.find(t => t.key === betTarget).label}</div>

              <button className="golf-btn primary" disabled={betAmount <= 0} onClick={handlePlaceBet} style={{ width: '100%' }}>
                Place Bet ({betAmount + ppBet + tpBet})
              </button>
            </>
          )}
        </div>
      )}

      {/* ── INSURANCE PROMPT (only when the dealer shows an Ace) ── */}
      {showInsurancePrompt && (
        <div className="bj-action-panel">
          <div className="bj-countdown">Insurance closes in {secondsLeft(table.insuranceEndsAt)}s</div>
          <div className="bj-info">Dealer shows an Ace. Insurance costs {insuranceCost} and pays 2:1 if the dealer has Blackjack.</div>
          <div className="bj-action-row">
            <button className="golf-btn primary" onClick={() => handleInsurance(true)} disabled={!mySeat || !canAfford(mySeat, coinsData.coins, insuranceCost)}>
              Take Insurance ({insuranceCost})
            </button>
            <button className="golf-btn" onClick={() => handleInsurance(false)}>No Insurance</button>
          </div>
        </div>
      )}

      {/* ── TURN ACTIONS ── */}
      {isMyTurn && (
        <div className="bj-action-panel">
          <div className="bj-countdown">Time left: {secondsLeft(table.turnDeadline)}s</div>
          <div className="bj-myhand-panel">
            {mySeat.hands.map((hand, hi) => {
              const { value, soft } = handValue(hand.cards);
              return (
                <div key={hi} className={`bj-myhand${table.activeHand === hi ? ' active' : ''}`}>
                  <div className="bj-card-row big">
                    {hand.cards.map((c, ci) => <PlayingCard key={ci} card={c} />)}
                  </div>
                  <div className="bj-hand-info">
                    <span className="bj-hand-value">{value}{soft ? ' (soft)' : ''}</span>
                    {hand.status === 'bust' && <span className="bj-tag lose">Bust</span>}
                    {hand.status === 'blackjack' && <span className="bj-tag win">Blackjack!</span>}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="bj-decision-label">Make Your Decision</div>
          <div className="bj-decision-row">
            {canDouble && canAffordExtra && (
              <button className="bj-decision-btn double" onClick={() => handleAction('double')}>
                <span className="bj-decision-icon">×2</span>
                <span className="bj-decision-text">Double</span>
              </button>
            )}
            <button className="bj-decision-btn hit" onClick={() => handleAction('hit')}>
              <span className="bj-decision-icon">+</span>
              <span className="bj-decision-text">Hit</span>
            </button>
            <button className="bj-decision-btn stand" onClick={() => handleAction('stand')}>
              <span className="bj-decision-icon">✋</span>
              <span className="bj-decision-text">Stand</span>
            </button>
            {canSplit && canAffordExtra && (
              <button className="bj-decision-btn split" onClick={() => handleAction('split')}>
                <span className="bj-decision-icon">⑂</span>
                <span className="bj-decision-text">Split</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** The line under the dealer. Returns a node, not a string — the waiting
 *  phases render animated dots so a long settle never looks frozen. */
function phaseMessage(table, mySeatIndex) {
  switch (table.phase) {
    case 'betting': return 'Place your bets!';
    case 'insurance': return 'Dealer shows an Ace — Insurance?';
    case 'playerTurns': {
      const seat = table.seats[table.activeSeat];
      if (table.activeSeat === mySeatIndex) return 'Your turn!';
      return `${shortName(seat?.name ?? 'Player')}'s turn...`;
    }
    // The two phases where nothing is asked of the player and the table just
    // works. Both can sit still long enough to read as a freeze — the dealer
    // draws on a 900ms step, and payout holds for PAYOUT_DURATION_MS — and
    // animated dots are the difference between "it's working" and "it's hung".
    case 'dealerTurn': return <LoadingDots label="Dealer is playing" />;
    case 'payout': return <LoadingDots label="Paying out" />;
    default: return '';
  }
}

function SeatView({ seat, seatIndex, isMe, isNext, isActive, activeHand, phase, canSit, canStand, onSit, onStand, pendingChips, pendingPP, pendingTP }) {
  // Leftover data from the old bot-filled table shows as occupied but has no
  // uid (every real seat always carries one) — treat it as empty.
  if (!seat.occupied || !seat.uid) {
    return <div className="bj-seat bj-seat-empty" />;
  }

  // Live total: doubles and splits raise the hands' bets mid-round
  const displayBet = seat.hands?.length
    ? seat.hands.reduce((n, h) => n + (h.bet || 0), 0)
    : seat.bet;

  const pendingPPTotal = pendingPP ? pendingPP.reduce((sum, d) => sum + d, 0) : 0;
  const pendingTPTotal = pendingTP ? pendingTP.reduce((sum, d) => sum + d, 0) : 0;
  const pendingTotal = pendingChips ? pendingChips.reduce((sum, d) => sum + d, 0) : 0;

  return (
    <div className={`bj-seat${isActive ? ' active' : ''}${isMe ? ' mine' : ''}`}>
      <span className="bj-seat-num">{seatIndex + 1}</span>
      {isMe && <span className="bj-you-tag">YOU</span>}
      {isNext && !isActive && <span className="bj-next-tag">NEXT</span>}
      <div className="bj-seat-header">
        <PlayerAvatar
          uid={seat.uid}
          name={seat.name}
          className="bj-seat-avatar"
        />
        <span className="bj-seat-name">{shortName(seat.name)}</span>
      </div>

      {/* ── BETTING SPOTS: main bet circle + Perfect Pairs / 21+3 spots beside it ── */}
      {(displayBet > 0 || seat.sideBets?.perfectPairs > 0 || seat.sideBets?.twentyOnePlusThree > 0
        || pendingChips?.length > 0 || pendingPPTotal > 0 || pendingTPTotal > 0) && (
        <div className="bj-bet-spots">
          {seat.sideBets?.perfectPairs > 0 ? (
            <div className="bj-chip side"
              style={{ '--chip-color': chipColorForAmount(seat.sideBets.perfectPairs), color: chipTextColorForAmount(seat.sideBets.perfectPairs) }}
              title={`Perfect Pairs: ${seat.sideBets.perfectPairs}`}>
              <span className="bj-chip-label">PP</span>{seat.sideBets.perfectPairs}
            </div>
          ) : pendingPPTotal > 0 ? (
            <div className="bj-chip side pending"
              style={{ '--chip-color': chipColorForAmount(pendingPPTotal), color: chipTextColorForAmount(pendingPPTotal) }}
              title={`Perfect Pairs (not placed yet): ${pendingPPTotal}`}>
              <span className="bj-chip-label">PP</span>{pendingPPTotal}
            </div>
          ) : <div className="bj-bet-spot-empty" />}

          {displayBet > 0 ? (
            <div className="bj-chip"
              style={{ '--chip-color': chipColorForAmount(displayBet), color: chipTextColorForAmount(displayBet) }}
              title={`Bet: ${displayBet}`}>{displayBet}</div>
          ) : pendingTotal > 0 ? (
            <div className="bj-chip pending"
              style={{ '--chip-color': chipColorForAmount(pendingTotal), color: chipTextColorForAmount(pendingTotal) }}
              title={`Bet (not placed yet): ${pendingTotal}`}>{pendingTotal}</div>
          ) : <div className="bj-bet-spot-empty" />}

          {seat.sideBets?.twentyOnePlusThree > 0 ? (
            <div className="bj-chip side"
              style={{ '--chip-color': chipColorForAmount(seat.sideBets.twentyOnePlusThree), color: chipTextColorForAmount(seat.sideBets.twentyOnePlusThree) }}
              title={`21+3: ${seat.sideBets.twentyOnePlusThree}`}>
              <span className="bj-chip-label">21+3</span>{seat.sideBets.twentyOnePlusThree}
            </div>
          ) : pendingTPTotal > 0 ? (
            <div className="bj-chip side pending"
              style={{ '--chip-color': chipColorForAmount(pendingTPTotal), color: chipTextColorForAmount(pendingTPTotal) }}
              title={`21+3 (not placed yet): ${pendingTPTotal}`}>
              <span className="bj-chip-label">21+3</span>{pendingTPTotal}
            </div>
          ) : <div className="bj-bet-spot-empty" />}
        </div>
      )}

      {seat.hands.map((hand, hi) => {
        const { value, soft } = handValue(hand.cards);
        return (
          <div key={hi} className={`bj-hand${isActive && activeHand === hi ? ' active-hand' : ''}`}>
            <div className="bj-card-row">
              {hand.cards.map((c, ci) => <PlayingCard key={ci} card={c} />)}
            </div>
            <div className="bj-hand-info">
              <span className="bj-hand-value">{value}{soft ? ' (soft)' : ''}</span>
              {hand.status === 'bust' && <span className="bj-tag lose">Bust</span>}
              {hand.status === 'blackjack' && <span className="bj-tag win">Blackjack!</span>}
              {phase === 'payout' && hand.result && (
                <span className={`bj-tag ${hand.payout > 0 ? 'win' : hand.payout < 0 ? 'lose' : 'push'}`}>
                  {hand.result === 'push' ? 'Push' : hand.payout > 0 ? `+${hand.payout}` : hand.payout}
                </span>
              )}
            </div>
          </div>
        );
      })}

      {phase === 'payout' && (seat.sideBetResults?.perfectPairs || seat.sideBetResults?.twentyOnePlusThree || seat.sideBetResults?.insurance) && (
        <div className="bj-side-results">
          {seat.sideBetResults?.perfectPairs && (
            <div className="bj-side-result">PP: {seat.sideBetResults.perfectPairs.result || 'No pair'} ({seat.sideBetResults.perfectPairs.win >= 0 ? '+' : ''}{seat.sideBetResults.perfectPairs.win})</div>
          )}
          {seat.sideBetResults?.twentyOnePlusThree && (
            <div className="bj-side-result">21+3: {seat.sideBetResults.twentyOnePlusThree.result || 'No hand'} ({seat.sideBetResults.twentyOnePlusThree.win >= 0 ? '+' : ''}{seat.sideBetResults.twentyOnePlusThree.win})</div>
          )}
          {seat.sideBetResults?.insurance && (
            <div className="bj-side-result">Insurance: {seat.sideBetResults.insurance.win >= 0 ? '+' : ''}{seat.sideBetResults.insurance.win}</div>
          )}
        </div>
      )}

      {canSit && <button className="golf-btn small primary" onClick={onSit}>Sit Down</button>}
      {canStand && <button className="golf-btn small" onClick={onStand}>Stand Up</button>}
    </div>
  );
}
