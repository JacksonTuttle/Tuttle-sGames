import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, onSnapshot, runTransaction } from 'firebase/firestore';
import { db, auth } from '../../../firebase';
import PlayingCard from '../../../components/PlayingCard';
import PlayerAvatar from '../../../components/PlayerAvatar';
import { shortName } from '../../../utils/format';
import { listenUserCoins, claimDailyBonus, canClaimDailyBonus, nextBonusAt, STARTING_COINS } from '../../../utils/coins';
import {
  createInitialTable, dealRound, applyPlayerAction, advanceAfterAction, playAITurn,
  runDealerTurn, startBettingPhase, sitDown, standUp, placeBet, handValue,
  placeInsurance, resolveInsurancePhase,
  BET_DENOMINATIONS, NUM_SEATS,
} from './utils/gameLogic';
import '../golf/css/Golf.css';
import './css/Blackjack.css';

const TABLE_REF = doc(db, 'blackjackTables', 'main');

// Casino-chip colors per denomination, used for both the chip selector and
// the chip stacks rendered on the felt.
export const CHIP_COLORS = {
  1: '#e5e7eb',
  5: '#dc2626',
  10: '#2563eb',
  25: '#16a34a',
  50: '#ea580c',
  100: '#1f2937',
  500: '#7c3aed',
  1000: '#d4af6a',
};

// Light chip colors need dark text for contrast.
const CHIP_TEXT_COLORS = { 1: '#1f2937' };

function largestChipDenomination(amount) {
  let chosen = BET_DENOMINATIONS[0];
  for (const d of BET_DENOMINATIONS) {
    if (d <= amount) chosen = d;
  }
  return chosen;
}

function chipColorForAmount(amount) {
  return CHIP_COLORS[largestChipDenomination(amount)];
}

function chipTextColorForAmount(amount) {
  return CHIP_TEXT_COLORS[largestChipDenomination(amount)] || '#fff';
}

// Going around the oval table: outer-left -> mid-left -> inner-left
// (closest to the viewer) -> inner-right -> mid-right -> outer-right -> ...
const POSITIONS_CYCLE = ['outerLeft', 'midLeft', 'innerLeft', 'innerRight', 'midRight', 'outerRight'];
const MY_SEAT_POSITION_INDEX = POSITIONS_CYCLE.indexOf('innerLeft');

/** Rotates the seating order so "my" seat always appears in the front-row
 *  (inner) position closest to the action panel — like sitting at the table. */
function buildSeatRows(mySeatIndex) {
  const m = mySeatIndex === -1 ? MY_SEAT_POSITION_INDEX : mySeatIndex;
  const posToSeat = {};
  for (let i = 0; i < NUM_SEATS; i++) {
    const pos = POSITIONS_CYCLE[(i - m + MY_SEAT_POSITION_INDEX + POSITIONS_CYCLE.length) % POSITIONS_CYCLE.length];
    posToSeat[pos] = i;
  }
  return [
    { indices: [posToSeat.outerLeft, posToSeat.outerRight], className: 'bj-row-outer' },
    { indices: [posToSeat.midLeft, posToSeat.midRight], className: 'bj-row-mid' },
    { indices: [posToSeat.innerLeft, posToSeat.innerRight], className: 'bj-row-inner' },
  ];
}

export default function BlackjackTable() {
  const navigate = useNavigate();
  const [table, setTable] = useState(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [chipStack, setChipStack] = useState([]);
  const [ppBet, setPpBet] = useState(0);
  const [tpBet, setTpBet] = useState(0);
  const betAmount = chipStack.reduce((sum, d) => sum + d, 0);

  // Reset the chip stack and side bets at the start of each new round.
  useEffect(() => {
    setChipStack([]);
    setPpBet(0);
    setTpBet(0);
  }, [table?.roundNumber]);

  const user = auth.currentUser;
  const myUid = user?.uid;
  const myName = user?.displayName || user?.email?.split('@')[0] || 'Player';

  const [coinsData, setCoinsData] = useState({ coins: STARTING_COINS, lastDailyBonusAt: null });
  useEffect(() => {
    if (!myUid) return undefined;
    return listenUserCoins(myUid, setCoinsData);
  }, [myUid]);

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

  // ── PHASE TRANSITION TICK (any client can drive the table forward) ──────────
  const tick = useCallback(async () => {
    try {
      await runTransaction(db, async tx => {
        const snap = await tx.get(TABLE_REF);
        if (!snap.exists()) return;
        const t = snap.data();
        const time = Date.now();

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
          const seat = t.seats[t.activeSeat];
          const next = seat.isAI
            ? playAITurn(t)
            : advanceAfterAction(applyPlayerAction(t, t.activeSeat, 'stand'));
          tx.set(TABLE_REF, next);
          return;
        }

        if (t.phase === 'dealerTurn') {
          if (time >= t.turnDeadline) tx.set(TABLE_REF, runDealerTurn(t));
          return;
        }

        if (t.phase === 'payout') {
          if (time < t.payoutEndsAt) return;
          const humanSeats = t.seats.filter(s => !s.isAI && s.uid && s.lastNetChange);
          const userSnaps = [];
          for (const seat of humanSeats) {
            const userRef = doc(db, 'users', seat.uid);
            userSnaps.push({ seat, userRef, snap: await tx.get(userRef) });
          }
          for (const { seat, userRef, snap: us } of userSnaps) {
            const current = us.exists() && typeof us.data().coins === 'number' ? us.data().coins : STARTING_COINS;
            tx.set(userRef, { coins: Math.max(0, current + seat.lastNetChange) }, { merge: true });
          }
          tx.set(TABLE_REF, startBettingPhase(t));
        }
      });
    } catch {
      // contention with another client — ignore, will retry next tick
    }
  }, []);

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
        tx.set(TABLE_REF, sitDown(snap.data(), seatIndex, myUid, myName));
      });
    } catch { /* ignore */ }
  }, [myUid, myName]);

  const handleStand = useCallback(async (seatIndex) => {
    try {
      await runTransaction(db, async tx => {
        const snap = await tx.get(TABLE_REF);
        if (!snap.exists()) return;
        tx.set(TABLE_REF, standUp(snap.data(), seatIndex));
      });
    } catch { /* ignore */ }
  }, []);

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
          const cost = Math.floor(t.seats[seatIndex].bet / 2);
          if (coins < cost) return;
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
          if (coins < hand.bet) return;
        }

        tx.set(TABLE_REF, applyPlayerAction(t, seatIndex, action));
      });
    } catch { /* ignore */ }
  }, [myUid]);

  const handleClaimBonus = useCallback(async () => {
    if (!myUid) return;
    await claimDailyBonus(myUid);
  }, [myUid]);

  // ── LOADING GUARD ─────────────────────────────────────────────────────────
  if (loading || !table) {
    return (
      <div className="golf-container bj-scope">
        <div className="golf-header"><h2>Loading table...</h2></div>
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
  const canAffordExtra = mySeat && myHand ? coinsData.coins >= myHand.bet : false;

  const dealerValue = table.dealer.cards.every(c => c.faceUp) ? handValue(table.dealer.cards).value : null;

  const secondsLeft = (deadline) => Math.max(0, Math.ceil(((deadline || 0) - now) / 1000));

  const claimable = canClaimDailyBonus(coinsData.lastDailyBonusAt);
  const bonusSeconds = claimable ? 0 : Math.max(0, Math.ceil((nextBonusAt(coinsData.lastDailyBonusAt) - now) / 1000));

  const seatRows = buildSeatRows(mySeatIndex);

  const insuranceCost = mySeat ? Math.floor(mySeat.bet / 2) : 0;
  const showInsurancePrompt = table.phase === 'insurance' && mySeat
    && mySeat.hands.length > 0 && !mySeat.sideBets.insuranceDecided;

  return (
    <div className="golf-container bj-scope">
      <div className="golf-header">
        <button className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Blackjack</h2>
        <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
          <div className="bj-coins">🪙 {coinsData.coins}</div>
          {claimable ? (
            <button className="golf-btn small primary" onClick={handleClaimBonus}>Claim +{100} Bonus</button>
          ) : (
            <div className="bj-bonus-countdown">Bonus in {Math.floor(bonusSeconds / 3600)}h {Math.floor((bonusSeconds % 3600) / 60)}m</div>
          )}
        </div>
      </div>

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
                      isActive={table.phase === 'playerTurns' && table.activeSeat === i}
                      activeHand={table.activeHand}
                      phase={table.phase}
                      canSit={table.seats[i].isAI && table.phase === 'betting' && mySeatIndex === -1}
                      canStand={i === mySeatIndex}
                      onSit={() => handleSit(i)}
                      onStand={() => handleStand(i)}
                      pendingChips={i === mySeatIndex && table.phase === 'betting' && table.seats[i].bet === 0 ? chipStack : null}
                    />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── BETTING PANEL ── */}
      {table.phase === 'betting' && mySeat && (
        <div className="bj-action-panel">
          <div className="bj-countdown">Betting closes in {secondsLeft(table.bettingEndsAt)}s</div>
          {mySeat.bet > 0 ? (
            <div className="bj-info">Bet placed: {mySeat.bet} coins. Waiting for next round...</div>
          ) : (
            <>
              <div className="bj-bet-row">
                <span className="bj-bet-label">Bet:</span>
                <span className="bj-bet-amount">{betAmount}</span>
                <button className="golf-btn small" onClick={() => setChipStack([])}>Clear</button>
              </div>
              <div className="bj-chip-stack-row">
                {chipStack.length === 0 ? (
                  <span className="bj-chip-stack-hint">Tap a chip to place it on the table</span>
                ) : (
                  chipStack.map((d, i) => (
                    <button key={i} className="bj-stack-chip" style={{ '--chip-color': CHIP_COLORS[d], color: CHIP_TEXT_COLORS[d] || '#fff' }}
                      title="Click to remove this chip"
                      onClick={() => setChipStack(s => s.filter((_, idx) => idx !== i))}>
                      {d}
                    </button>
                  ))
                )}
              </div>
              <div className="bj-chip-row">
                {BET_DENOMINATIONS.map(d => (
                  <button key={d} className="bj-denom-chip"
                    style={{ '--chip-color': CHIP_COLORS[d], color: CHIP_TEXT_COLORS[d] || '#fff' }}
                    disabled={betAmount + ppBet + tpBet + d > coinsData.coins}
                    onClick={() => setChipStack(s => [...s, d])}>
                    {d}
                  </button>
                ))}
              </div>

              <div className="bj-side-bets">
                <div className="bj-side-bet">
                  <span>Perfect Pairs: {ppBet}</span>
                  <button className="golf-btn small" onClick={() => setPpBet(b => b + 5)}
                    disabled={betAmount + ppBet + tpBet + 5 > coinsData.coins}>+5</button>
                  <button className="golf-btn small" onClick={() => setPpBet(0)}>Clear</button>
                </div>
                <div className="bj-side-bet">
                  <span>21+3: {tpBet}</span>
                  <button className="golf-btn small" onClick={() => setTpBet(b => b + 5)}
                    disabled={betAmount + ppBet + tpBet + 5 > coinsData.coins}>+5</button>
                  <button className="golf-btn small" onClick={() => setTpBet(0)}>Clear</button>
                </div>
              </div>

              <button className="golf-btn primary" disabled={betAmount <= 0} onClick={handlePlaceBet} style={{ width: '100%' }}>
                Place Bet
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
            <button className="golf-btn primary" onClick={() => handleInsurance(true)} disabled={coinsData.coins < insuranceCost}>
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
          <div className="bj-action-row">
            <button className="golf-btn primary" onClick={() => handleAction('hit')}>Hit</button>
            <button className="golf-btn" onClick={() => handleAction('stand')}>Stand</button>
            {canDouble && canAffordExtra && (
              <button className="golf-btn" onClick={() => handleAction('double')}>Double</button>
            )}
            {canSplit && canAffordExtra && (
              <button className="golf-btn" onClick={() => handleAction('split')}>Split</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function phaseMessage(table, mySeatIndex) {
  switch (table.phase) {
    case 'betting': return 'Place your bets!';
    case 'insurance': return 'Dealer shows an Ace — Insurance?';
    case 'playerTurns': {
      const seat = table.seats[table.activeSeat];
      if (table.activeSeat === mySeatIndex) return 'Your turn!';
      return `${shortName(seat?.name ?? 'Player')}'s turn...`;
    }
    case 'dealerTurn': return 'Dealer is playing...';
    case 'payout': return 'Round over — see results below';
    default: return '';
  }
}

function SeatView({ seat, seatIndex, isMe, isActive, activeHand, phase, canSit, canStand, onSit, onStand, pendingChips }) {
  if (!seat.occupied) {
    return <div className="bj-seat bj-seat-empty" />;
  }

  return (
    <div className={`bj-seat${isActive ? ' active' : ''}${isMe ? ' mine' : ''}`}>
      <div className="bj-seat-header">
        <PlayerAvatar name={seat.name} className="bj-seat-avatar" />
        <span className="bj-seat-name">{shortName(seat.name)}{seat.isAI ? ' (AI)' : ''}</span>
      </div>

      {seat.bet > 0 && (
        <div className="bj-chip"
          style={{ '--chip-color': chipColorForAmount(seat.bet), color: chipTextColorForAmount(seat.bet) }}
          title={`Bet: ${seat.bet}`}>{seat.bet}</div>
      )}
      {seat.bet === 0 && pendingChips && pendingChips.length > 0 && (
        <div className="bj-pending-chips">
          {pendingChips.map((d, i) => (
            <div key={i} className="bj-mini-chip" style={{ '--chip-color': CHIP_COLORS[d] }} />
          ))}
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
