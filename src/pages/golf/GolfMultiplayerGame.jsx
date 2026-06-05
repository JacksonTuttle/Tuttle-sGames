import { useEffect, useState, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { doc, onSnapshot, updateDoc, runTransaction } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { calcHandScore, isHandComplete, cardScore, createShuffledDeck } from './utils/gameLogic';
import './css/Golf.css';

const TOTAL_ROUNDS = 9;

function GolfCard({ card, selectable, onClick }) {
  if (!card) return <div className="golf-card face-down" />;
  if (!card.faceUp) {
    return (
      <div
        className={`golf-card face-down${selectable ? ' selectable' : ''}`}
        onClick={selectable ? onClick : undefined}
      />
    );
  }
  const isRed = card.suit === '♥' || card.suit === '♦';
  return (
    <div
      className={`golf-card face-up${isRed ? ' red' : ''}${selectable ? ' selectable' : ''}`}
      onClick={selectable ? onClick : undefined}
    >
      <span className="card-corner">{card.value}{card.suit}</span>
      <span className="card-suit-center">{card.suit}</span>
      <span className="card-corner bottom">{card.value}{card.suit}</span>
    </div>
  );
}

function CardGrid({ cards, selectableIndices = [], onCardClick }) {
  return (
    <div className="golf-grid">
      {cards.map((card, idx) => (
        <GolfCard
          key={idx}
          card={card}
          selectable={selectableIndices.includes(idx)}
          onClick={() => onCardClick(idx)}
        />
      ))}
    </div>
  );
}

function reshuffleIfNeeded(deck, discard) {
  if (deck.length > 0) return { deck, discard };
  if (discard.length <= 1) return { deck, discard };
  const top = discard[discard.length - 1];
  const newDeck = createShuffledDeck();
  return { deck: newDeck, discard: [top] };
}

function nextPlayerUid(players, currentUid) {
  const idx = players.findIndex(p => p.uid === currentUid);
  return players[(idx + 1) % players.length].uid;
}

function endRoundGs(gs, players) {
  const hands = {};
  for (const p of players) {
    hands[p.uid] = gs.hands[p.uid].map(c => ({ ...c, faceUp: true }));
  }
  const roundScores = {};
  for (const p of players) roundScores[p.uid] = calcHandScore(hands[p.uid]);
  return {
    ...gs, hands,
    drawnCard: null, drawnFrom: null, turnStep: 'draw',
    phase: 'roundEnd', roundScores,
  };
}

function concludeTurn(gs, actingUid, players, handComplete) {
  if (handComplete && !gs.lastRound) {
    const othersCount = players.length - 1;
    return {
      ...gs,
      lastRound: true, lastRoundInitiatorUid: actingUid, finalTurnsLeft: othersCount,
      currentPlayerUid: nextPlayerUid(players, actingUid),
      turnStep: 'draw', drawnCard: null, drawnFrom: null,
    };
  }

  if (gs.lastRound && actingUid !== gs.lastRoundInitiatorUid) {
    const turnsLeft = gs.finalTurnsLeft - 1;
    if (turnsLeft <= 0) return endRoundGs({ ...gs, finalTurnsLeft: 0 }, players);
    return {
      ...gs, finalTurnsLeft: turnsLeft,
      currentPlayerUid: nextPlayerUid(players, actingUid),
      turnStep: 'draw', drawnCard: null, drawnFrom: null,
    };
  }

  return {
    ...gs,
    currentPlayerUid: nextPlayerUid(players, actingUid),
    turnStep: 'draw', drawnCard: null, drawnFrom: null,
  };
}

export default function GolfMultiplayerGame() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const [roomData, setRoomData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [turnStep, setTurnStep] = useState('draw'); // local UI step

  const user = auth.currentUser;
  const myUid = user?.uid;

  useEffect(() => {
    if (!roomId) return;
    const unsub = onSnapshot(doc(db, 'golfRooms', roomId), snap => {
      if (!snap.exists()) { navigate('/home'); return; }
      const data = snap.data();
      setRoomData(data);
      setLoading(false);
      if (data.gameState) setTurnStep(data.gameState.turnStep || 'draw');
    });
    return unsub;
  }, [roomId, navigate]);

  const roomRef = doc(db, 'golfRooms', roomId);
  const gs = roomData?.gameState;
  const players = roomData?.players || [];
  const isMyTurn = gs?.currentPlayerUid === myUid;
  const myHand = gs?.hands?.[myUid] || [];
  const discardTop = gs?.discard?.[gs.discard.length - 1];

  // ── SETUP FLIP ─────────────────────────────────────────────────────
  const handleSetupFlip = useCallback(async (idx) => {
    if (!gs || gs.phase !== 'setup') return;
    if ((gs.setupFlips?.[myUid] || 0) >= 2) return;
    if (gs.hands[myUid][idx].faceUp) return;

    await runTransaction(db, async (t) => {
      const snap = await t.get(roomRef);
      const cur = snap.data().gameState;
      const myHands = cur.hands[myUid].map((c, i) => i === idx ? { ...c, faceUp: true } : c);
      const myFlips = (cur.setupFlips?.[myUid] || 0) + 1;
      const newFlips = { ...cur.setupFlips, [myUid]: myFlips };
      const allDone = players.every(p => (newFlips[p.uid] || 0) >= 2);
      t.update(roomRef, {
        gameState: {
          ...cur,
          hands: { ...cur.hands, [myUid]: myHands },
          setupFlips: newFlips,
          phase: allDone ? 'playing' : 'setup',
        },
      });
    });
  }, [gs, myUid, players, roomRef]);

  // ── DRAW FROM DECK ─────────────────────────────────────────────────
  const handleDrawDeck = useCallback(async () => {
    if (!gs || !isMyTurn || gs.turnStep !== 'draw') return;
    const { deck, discard } = reshuffleIfNeeded(gs.deck, gs.discard);
    if (!deck.length) return;
    const newDeck = [...deck];
    const drawnCard = newDeck.pop();
    await updateDoc(roomRef, {
      gameState: { ...gs, deck: newDeck, discard, drawnCard, drawnFrom: 'deck', turnStep: 'held' },
    });
  }, [gs, isMyTurn, roomRef]);

  // ── TAKE FROM DISCARD ──────────────────────────────────────────────
  const handleTakeDiscard = useCallback(async () => {
    if (!gs || !isMyTurn || gs.turnStep !== 'draw' || !gs.discard.length) return;
    const discard = [...gs.discard];
    const drawnCard = discard.pop();
    await updateDoc(roomRef, {
      gameState: { ...gs, discard, drawnCard, drawnFrom: 'discard', turnStep: 'held' },
    });
  }, [gs, isMyTurn, roomRef]);

  // ── SWAP HELD CARD ─────────────────────────────────────────────────
  const handleSwapCard = useCallback(async (idx) => {
    if (!gs || !isMyTurn || gs.turnStep !== 'held') return;
    const newHand = gs.hands[myUid].map((c, i) => i === idx ? { ...gs.drawnCard, faceUp: true } : c);
    const oldCard = gs.hands[myUid][idx];
    const discard = [...gs.discard, { ...oldCard, faceUp: true }];
    const complete = isHandComplete(newHand);
    const newGs = concludeTurn(
      { ...gs, hands: { ...gs.hands, [myUid]: newHand }, discard, drawnCard: null, drawnFrom: null },
      myUid, players, complete
    );
    await updateDoc(roomRef, { gameState: newGs });
  }, [gs, isMyTurn, myUid, players, roomRef]);

  // ── DISCARD HELD (deck only) ───────────────────────────────────────
  const handleDiscardHeld = useCallback(async () => {
    if (!gs || !isMyTurn || gs.turnStep !== 'held' || gs.drawnFrom !== 'deck') return;
    const discard = [...gs.discard, { ...gs.drawnCard, faceUp: true }];
    const hasFaceDown = gs.hands[myUid].some(c => !c.faceUp);
    if (!hasFaceDown) {
      const newGs = concludeTurn({ ...gs, discard, drawnCard: null, drawnFrom: null }, myUid, players, false);
      await updateDoc(roomRef, { gameState: newGs });
    } else {
      await updateDoc(roomRef, {
        gameState: { ...gs, discard, drawnCard: null, drawnFrom: null, turnStep: 'flipOrPass' },
      });
    }
  }, [gs, isMyTurn, myUid, players, roomRef]);

  // ── FLIP CARD AFTER DISCARD ────────────────────────────────────────
  const handleFlipCard = useCallback(async (idx) => {
    if (!gs || !isMyTurn || gs.turnStep !== 'flipOrPass') return;
    if (gs.hands[myUid][idx].faceUp) return;
    const newHand = gs.hands[myUid].map((c, i) => i === idx ? { ...c, faceUp: true } : c);
    const complete = isHandComplete(newHand);
    const newGs = concludeTurn(
      { ...gs, hands: { ...gs.hands, [myUid]: newHand } },
      myUid, players, complete
    );
    await updateDoc(roomRef, { gameState: newGs });
  }, [gs, isMyTurn, myUid, players, roomRef]);

  // ── PASS (skip flip) ───────────────────────────────────────────────
  const handlePass = useCallback(async () => {
    if (!gs || !isMyTurn || gs.turnStep !== 'flipOrPass') return;
    const newGs = concludeTurn(gs, myUid, players, false);
    await updateDoc(roomRef, { gameState: newGs });
  }, [gs, isMyTurn, myUid, players, roomRef]);

  // ── NEXT ROUND ─────────────────────────────────────────────────────
  const handleNextRound = useCallback(async () => {
    if (!gs || gs.phase !== 'roundEnd') return;
    const scores = { ...gs.scores };
    for (const p of players) scores[p.uid] = [...(gs.scores[p.uid] || []), gs.roundScores[p.uid]];

    if (gs.round >= TOTAL_ROUNDS) {
      await updateDoc(roomRef, { gameState: { ...gs, scores, phase: 'gameOver' } });
      return;
    }

    const deck = createShuffledDeck();
    const hands = {};
    const setupFlips = {};
    for (const p of players) {
      hands[p.uid] = [];
      setupFlips[p.uid] = 0;
      for (let i = 0; i < 6; i++) hands[p.uid].push({ ...deck.shift(), faceUp: false });
    }
    const firstDiscard = deck.shift();

    await updateDoc(roomRef, {
      gameState: {
        round: gs.round + 1, phase: 'setup',
        deck, discard: [firstDiscard], hands, setupFlips,
        currentPlayerUid: players[0].uid,
        turnStep: 'draw', drawnCard: null, drawnFrom: null,
        lastRound: false, lastRoundInitiatorUid: null, finalTurnsLeft: 0,
        scores, roundScores: null,
      },
    });
  }, [gs, players, roomRef]);

  if (loading) {
    return (
      <div className="golf-container">
        <div className="golf-header"><h2>Loading game...</h2></div>
      </div>
    );
  }

  if (!gs) return null;

  const mySetupFlips = gs.setupFlips?.[myUid] || 0;
  const myTurnStep = gs.turnStep;
  const isSetup = gs.phase === 'setup';

  const mySelectableIndices = (() => {
    if (isSetup && mySetupFlips < 2) {
      return myHand.map((c, i) => (!c.faceUp ? i : -1)).filter(i => i >= 0);
    }
    if (isMyTurn && myTurnStep === 'held') return [0, 1, 2, 3, 4, 5];
    if (isMyTurn && myTurnStep === 'flipOrPass') {
      return myHand.map((c, i) => (!c.faceUp ? i : -1)).filter(i => i >= 0);
    }
    return [];
  })();

  const handleGridClick = (idx) => {
    if (isSetup) return handleSetupFlip(idx);
    if (isMyTurn && myTurnStep === 'held') return handleSwapCard(idx);
    if (isMyTurn && myTurnStep === 'flipOrPass') return handleFlipCard(idx);
  };

  const deckClickable = isMyTurn && myTurnStep === 'draw';
  const discardClickable = isMyTurn && myTurnStep === 'draw' && gs.discard.length > 0;

  const currentPlayerName = players.find(p => p.uid === gs.currentPlayerUid)?.name || 'Player';

  const statusMessage = (() => {
    if (isSetup) return mySetupFlips < 2 ? `Tap ${2 - mySetupFlips} of your cards to peek` : 'Waiting for others to peek...';
    if (gs.phase === 'roundEnd') return 'Round over!';
    if (gs.phase === 'gameOver') return 'Game over!';
    if (isMyTurn) {
      if (myTurnStep === 'draw') return 'Your turn — draw from the deck or take the discard';
      if (myTurnStep === 'held') return `You have ${gs.drawnCard?.value}${gs.drawnCard?.suit} — swap or discard`;
      if (myTurnStep === 'flipOrPass') return 'Flip a face-down card, or pass';
    }
    return `${currentPlayerName}'s turn...`;
  })();

  const otherPlayers = players.filter(p => p.uid !== myUid);
  const myTotal = (gs.scores[myUid] || []).reduce((s, x) => s + x, 0);

  // Host can advance the round for everyone
  const isHost = players[0]?.uid === myUid;

  return (
    <div className="golf-container">
      <div className="golf-header">
        <button className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Golf — Online</h2>
        <span style={{ marginLeft: 'auto', fontSize: '0.82rem', color: 'rgba(255,255,255,0.5)' }}>
          Round {gs.round}/{TOTAL_ROUNDS}
        </span>
      </div>

      <div className="golf-scoreline">
        <span>You: <strong>{myTotal}</strong></span>
        {otherPlayers.map(p => (
          <span key={p.uid}>{p.name}: <strong>{(gs.scores[p.uid] || []).reduce((s, x) => s + x, 0)}</strong></span>
        ))}
      </div>

      <div className="golf-game-area">
        {/* Other players' hands */}
        {otherPlayers.map(p => (
          <div key={p.uid} className="golf-player-section">
            <div className="golf-player-label">
              {p.name}
              {gs.currentPlayerUid === p.uid && <span className="score-chip">Their turn</span>}
            </div>
            <CardGrid cards={gs.hands[p.uid] || []} selectableIndices={[]} onCardClick={() => {}} />
          </div>
        ))}

        {/* Table */}
        <div className="golf-table">
          <div className="golf-pile-area">
            <div
              className={`golf-card face-down${deckClickable ? ' selectable' : ''}`}
              onClick={deckClickable ? handleDrawDeck : undefined}
            />
            <span className="golf-pile-label">Deck ({gs.deck.length})</span>
          </div>
          <div className="golf-pile-area">
            {discardTop ? (
              <GolfCard
                card={{ ...discardTop, faceUp: true }}
                selectable={discardClickable}
                onClick={handleTakeDiscard}
              />
            ) : (
              <div className="golf-card" style={{ background: 'rgba(255,255,255,0.04)', border: '2px dashed rgba(255,255,255,0.18)' }} />
            )}
            <span className="golf-pile-label">Discard</span>
          </div>
        </div>

        {/* Held card */}
        {isMyTurn && gs.drawnCard && (
          <div className="golf-held-area">
            <span className="golf-held-label">In Your Hand</span>
            <GolfCard card={{ ...gs.drawnCard, faceUp: true }} />
            <div className="golf-held-actions">
              {gs.drawnFrom === 'deck' && (
                <button className="golf-btn danger" onClick={handleDiscardHeld}>Discard It</button>
              )}
              <span style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.4)' }}>← tap a card to swap</span>
            </div>
          </div>
        )}

        {isMyTurn && myTurnStep === 'flipOrPass' && !gs.drawnCard && (
          <div className="golf-held-area">
            <span className="golf-held-label">Flip a face-down card?</span>
            <div className="golf-held-actions">
              <span style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.4)' }}>← tap to flip</span>
              <button className="golf-btn" onClick={handlePass}>Pass</button>
            </div>
          </div>
        )}

        {/* Status */}
        <div className={`golf-message${!isMyTurn && gs.phase === 'playing' ? ' ai-turn' : ''}`}>
          {statusMessage}
        </div>

        {/* My hand */}
        <div className="golf-player-section">
          <div className="golf-player-label">
            You
            <span className="score-chip">{myTotal} pts</span>
          </div>
          <CardGrid cards={myHand} selectableIndices={mySelectableIndices} onCardClick={handleGridClick} />
        </div>
      </div>

      {/* Round End Modal — host advances the round */}
      {gs.phase === 'roundEnd' && gs.roundScores && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Hole {gs.round} Complete</h3>
            {players.map(p => {
              const rs = gs.roundScores[p.uid];
              const best = Math.min(...players.map(x => gs.roundScores[x.uid]));
              return (
                <div key={p.uid} className="golf-score-row">
                  <span>{p.uid === myUid ? 'You' : p.name}</span>
                  <span className={rs === best ? 'win-color' : 'lose-color'}>{rs}</span>
                </div>
              );
            })}
            {isHost && (
              <button className="golf-modal-btn" onClick={handleNextRound}>
                {gs.round >= TOTAL_ROUNDS ? 'See Final Results' : `Start Hole ${gs.round + 1}`}
              </button>
            )}
            {!isHost && (
              <div className="golf-info" style={{ marginTop: 16 }}>Waiting for host to continue...</div>
            )}
          </div>
        </div>
      )}

      {/* Game Over Modal */}
      {gs.phase === 'gameOver' && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Game Over!</h3>
            <div className="golf-scoreboard" style={{ marginBottom: 12 }}>
              <div className="golf-scoreboard-header">
                <span>Hole</span>
                {players.map(p => <span key={p.uid}>{p.uid === myUid ? 'You' : p.name}</span>)}
              </div>
              {Array.from({ length: gs.round }, (_, i) => (
                <div key={i} className="golf-scoreboard-row">
                  <span>{i + 1}</span>
                  {players.map(p => {
                    const s = gs.scores[p.uid]?.[i] ?? '—';
                    return <span key={p.uid}>{s}</span>;
                  })}
                </div>
              ))}
              <div className="golf-scoreboard-row total-row">
                <span>Total</span>
                {players.map(p => {
                  const tot = (gs.scores[p.uid] || []).reduce((a, b) => a + b, 0);
                  const minTot = Math.min(...players.map(x => (gs.scores[x.uid] || []).reduce((a, b) => a + b, 0)));
                  return <span key={p.uid} className={tot === minTot ? 'win-color' : 'lose-color'}>{tot}</span>;
                })}
              </div>
            </div>
            <button className="golf-btn primary" style={{ width: '100%', marginTop: 8 }} onClick={() => navigate('/home')}>
              Back to Home
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
