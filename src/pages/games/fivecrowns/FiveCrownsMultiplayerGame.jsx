import { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { doc, onSnapshot, updateDoc, deleteField } from 'firebase/firestore';
import { db, auth } from '../../../firebase';
import { shortName } from '../../../utils/format';
import PlayingCard from '../../../components/PlayingCard';
import PlayerAvatar from '../../../components/PlayerAvatar';
import {
  fcHandScore, canGoOut, reshuffleIfNeeded, computeFCAIMove,
  wildRank, handSize, TOTAL_ROUNDS, dealNextFCRound, groupHandForDisplay,
} from './utils/gameLogic';
import '../golf/css/Golf.css';
import './css/FiveCrowns.css';

// ── HELPERS ───────────────────────────────────────────────────────────────────

function nextPlayerUid(players, currentUid) {
  const idx = players.findIndex(p => p.uid === currentUid);
  return players[(idx + 1) % players.length].uid;
}

// Reveal a player's cards and record their score
function revealPlayerUid(gs, uid) {
  const revealedUids = { ...(gs.revealedUids || {}), [uid]: true };
  const score = fcHandScore(gs.hands[uid], gs.round);
  const revealedScores = { ...(gs.revealedScores || {}), [uid]: score };
  const hands = {
    ...gs.hands,
    [uid]: gs.hands[uid].map(c => ({ ...c, faceUp: true })),
  };
  return { ...gs, revealedUids, revealedScores, hands };
}

function endRoundGs(gs, players) {
  // Cards are already progressively revealed — pull pre-computed scores
  const revealedScores = gs.revealedScores || {};
  const roundScores = {};
  for (const p of players) {
    roundScores[p.uid] = revealedScores[p.uid] ?? fcHandScore(gs.hands[p.uid], gs.round);
  }
  return { ...gs, roundScores, phase: 'roundReveal', turnStep: 'draw' };
}

function concludeTurn(gs, actingUid, players) {
  const handComplete = canGoOut(gs.hands[actingUid], gs.round);

  // Going out → reveal this player immediately
  if (handComplete && !gs.lastRound) {
    const revealed = revealPlayerUid(gs, actingUid);
    return {
      ...revealed,
      lastRound: true, lastRoundInitiatorUid: actingUid,
      finalTurnsLeft: players.length - 1,
      currentPlayerUid: nextPlayerUid(players, actingUid),
      turnStep: 'draw',
    };
  }

  // Final round: reveal this player after their last turn
  if (gs.lastRound) {
    const revealed = revealPlayerUid(gs, actingUid);
    const turnsLeft = gs.finalTurnsLeft - 1;
    if (turnsLeft <= 0) return endRoundGs({ ...revealed, finalTurnsLeft: 0 }, players);
    return {
      ...revealed, finalTurnsLeft: turnsLeft,
      currentPlayerUid: nextPlayerUid(players, actingUid),
      turnStep: 'draw',
    };
  }

  return { ...gs, currentPlayerUid: nextPlayerUid(players, actingUid), turnStep: 'draw' };
}

// ── HAND DISPLAY ──────────────────────────────────────────────────────────────

function HandRow({ cards, selectableIndices = [], onCardClick, sizeClass = '', round = null }) {
  let order = cards.map((_, i) => i);
  let groupEnds = new Set();
  if (round != null && cards.length > 0) {
    const g = groupHandForDisplay(cards, round);
    order = g.order;
    groupEnds = g.groupEnds;
  }
  return (
    <div className={`fc-hand ${sizeClass}`}>
      {order.map((origIdx, pos) => {
        const card = cards[origIdx];
        const selectable = selectableIndices.includes(origIdx);
        const classes = [
          card.justDrawn ? 'fc-just-drawn' : '',
          groupEnds.has(pos) ? 'fc-group-end' : '',
        ].filter(Boolean).join(' ');
        return (
          <div key={origIdx} className={classes || undefined}>
            <PlayingCard
              card={card}
              selectable={selectable}
              onClick={selectable ? () => onCardClick(origIdx) : undefined}
            />
          </div>
        );
      })}
    </div>
  );
}

// ── MAIN COMPONENT ────────────────────────────────────────────────────────────

export default function FiveCrownsMultiplayerGame() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const [roomData, setRoomData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [toast, setToast] = useState(null);
  const aiTimerRef = useRef(null);
  const roomDataRef = useRef(null);
  const gsRef = useRef(null);
  const prevPlayersRef = useRef(null);
  const prevHostUidRef = useRef(null);

  const user = auth.currentUser;
  const myUid = user?.uid;

  const roomRef = doc(db, 'fivecrownRooms', roomId);

  // ── FIRESTORE LISTENER ────────────────────────────────────────────────────
  useEffect(() => {
    if (!roomId) return;
    const unsub = onSnapshot(doc(db, 'fivecrownRooms', roomId), snap => {
      if (!snap.exists()) { navigate('/home'); return; }
      const data = snap.data();
      if (data.status === 'cancelled') { navigate('/home'); return; }
      roomDataRef.current = data;
      gsRef.current = data.gameState;
      setRoomData(data);
      setLoading(false);
    });
    return unsub;
  }, [roomId, navigate]);

  const gs = roomData?.gameState;
  const players = gs?.players || roomData?.players || [];
  const isMyTurn = gs?.currentPlayerUid === myUid;
  const myHand = gs?.hands?.[myUid] || [];
  const discardTop = gs?.discard?.[gs.discard.length - 1];
  const isHost = roomData?.hostUid === myUid;
  const playersStatusKey = (gs?.players || []).map(p => `${p.uid}:${p.isAI}`).join(',');

  // ── PRESENCE ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!myUid || !roomId) return;
    const update = () =>
      updateDoc(doc(db, 'fivecrownRooms', roomId), { [`presence.${myUid}`]: Date.now() }).catch(() => {});
    update();
    const id = setInterval(update, 8000);
    return () => clearInterval(id);
  }, [myUid, roomId]);

  // ── TOAST ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast?.id]);

  // ── HOST CHANGE TOAST ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!roomData?.hostUid) return;
    const prev = prevHostUidRef.current;
    if (prev && prev !== roomData.hostUid) {
      const newHost = (roomData.players || []).find(p => p.uid === roomData.hostUid);
      if (newHost) {
        const label = newHost.uid === myUid ? 'You are' : `${shortName(newHost.name)} is`;
        setToast({ msg: `${label} now the host`, id: Date.now() });
      }
    }
    prevHostUidRef.current = roomData.hostUid;
  }, [roomData?.hostUid]);

  // ── AI TAKEOVER CHECK ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!isHost) return;
    const id = setInterval(async () => {
      const rd = roomDataRef.current;
      const currentGs = gsRef.current;
      if (!rd || !currentGs || currentGs.phase === 'gameOver') return;
      const presence = rd.presence || {};
      const now = Date.now();
      let changed = false;
      const newPlayers = (currentGs.players || []).map(p => {
        if (p.isAI || p.uid === myUid) return p;
        const lastSeen = presence[p.uid] || 0;
        if (lastSeen > 0 && now - lastSeen > 20000) {
          changed = true;
          return { ...p, isAI: true, difficulty: 'hard', wasHuman: true };
        }
        return p;
      });
      if (changed) {
        await updateDoc(doc(db, 'fivecrownRooms', roomId), {
          gameState: { ...currentGs, players: newPlayers },
        }).catch(() => {});
      }
    }, 5000);
    return () => clearInterval(id);
  }, [isHost, myUid, roomId]);

  // ── PLAYER STATUS TOAST ───────────────────────────────────────────────────
  useEffect(() => {
    if (!gs?.players) return;
    const prev = prevPlayersRef.current;
    if (prev) {
      for (const p of gs.players) {
        const prevP = prev.find(x => x.uid === p.uid);
        if (!prevP) continue;
        if (!prevP.isAI && p.isAI && p.wasHuman) {
          setToast({ msg: p.uid === myUid ? 'AI is now playing for you' : `${shortName(p.name)} left — AI took over`, id: Date.now() });
        } else if (prevP.isAI && !p.isAI) {
          setToast({ msg: p.uid === myUid ? 'You reconnected!' : `${shortName(p.name)} reconnected!`, id: Date.now() });
        }
      }
    }
    prevPlayersRef.current = gs.players;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playersStatusKey]);

  // ── AI TURN (host only) ───────────────────────────────────────────────────
  const executeAITurn = useCallback(async () => {
    if (!gs || gs.phase !== 'playing') return;
    const currentPlayer = players.find(p => p.uid === gs.currentPlayerUid);
    if (!currentPlayer?.isAI) return;

    const aiHand = gs.hands[gs.currentPlayerUid];
    const { deck: rawDeck, discard: rawDiscard } = reshuffleIfNeeded(gs.deck, gs.discard);
    let deck = [...rawDeck];
    let discard = [...rawDiscard];
    const hands = { ...gs.hands };

    const move = computeFCAIMove(aiHand, discard, deck, gs.round, currentPlayer.difficulty || gs.difficulty || 'medium');

    let hand = [...aiHand];
    if (move.action === 'takeDiscard') {
      const taken = discard.pop();
      hand = [...hand, { ...taken, faceUp: true }];
    } else {
      const drawn = deck.pop();
      hand = [...hand, { ...drawn, faceUp: true }];
    }

    const discarded = hand[move.discardIdx];
    hand = hand.filter((_, i) => i !== move.discardIdx);
    discard = [...discard, { ...discarded, faceUp: true }];
    hands[gs.currentPlayerUid] = hand;

    const newGs = concludeTurn({ ...gs, hands, deck, discard }, gs.currentPlayerUid, players);
    try { await updateDoc(roomRef, { gameState: newGs }); } catch {}
  }, [gs, players, roomRef]);

  useEffect(() => {
    if (!isHost || !gs || gs.phase !== 'playing') return;
    const cur = players.find(p => p.uid === gs.currentPlayerUid);
    if (!cur?.isAI) return;
    aiTimerRef.current = setTimeout(executeAITurn, 900);
    return () => clearTimeout(aiTimerRef.current);
  }, [gs?.currentPlayerUid, gs?.phase, gs?.round, isHost, executeAITurn, players]);

  // Host transitions roundReveal → roundEnd after the final hand is visible
  useEffect(() => {
    if (!isHost || !gs || gs.phase !== 'roundReveal') return;
    const snapshot = gs;
    const t = setTimeout(async () => {
      try { await updateDoc(roomRef, { gameState: { ...snapshot, phase: 'roundEnd' } }); } catch {}
    }, 1500);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gs?.phase, gs?.round, isHost]);

  // Vibrate on human's turn
  useEffect(() => {
    const myPlayerEntry = (gs?.players || []).find(p => p.uid === myUid);
    const amReplacedByAI = myPlayerEntry?.isAI === true && myPlayerEntry?.wasHuman === true;
    if (gs?.phase === 'playing' && gs?.currentPlayerUid === myUid && !amReplacedByAI) {
      navigator.vibrate?.(60);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gs?.currentPlayerUid, gs?.phase]);

  // ── DRAW FROM DECK ────────────────────────────────────────────────────────
  const handleDrawDeck = useCallback(async () => {
    if (!gs || !isMyTurn || gs.turnStep !== 'draw') return;
    const { deck, discard } = reshuffleIfNeeded(gs.deck, gs.discard);
    if (!deck.length) return;
    const newDeck = [...deck];
    const drawn = newDeck.pop();
    const newHand = [...myHand, { ...drawn, faceUp: true, justDrawn: true }];
    await updateDoc(roomRef, {
      gameState: { ...gs, deck: newDeck, discard, hands: { ...gs.hands, [myUid]: newHand }, turnStep: 'discard' }
    });
  }, [gs, isMyTurn, myHand, myUid, roomRef]);

  // ── TAKE FROM DISCARD ─────────────────────────────────────────────────────
  const handleTakeDiscard = useCallback(async () => {
    if (!gs || !isMyTurn || gs.turnStep !== 'draw' || !gs.discard.length) return;
    const discard = [...gs.discard];
    const taken = discard.pop();
    const newHand = [...myHand, { ...taken, faceUp: true, justDrawn: true }];
    await updateDoc(roomRef, {
      gameState: { ...gs, discard, hands: { ...gs.hands, [myUid]: newHand }, turnStep: 'discard' }
    });
  }, [gs, isMyTurn, myHand, myUid, roomRef]);

  // ── DISCARD A CARD ────────────────────────────────────────────────────────
  const handleDiscardCard = useCallback(async (idx) => {
    if (!gs || !isMyTurn || gs.turnStep !== 'discard') return;
    const { justDrawn, ...discarded } = myHand[idx];
    const newHand = myHand.filter((_, i) => i !== idx).map(({ justDrawn, ...c }) => c);
    const discard = [...gs.discard, { ...discarded, faceUp: true }];
    const newGs = concludeTurn(
      { ...gs, hands: { ...gs.hands, [myUid]: newHand }, discard },
      myUid, players
    );
    await updateDoc(roomRef, { gameState: newGs });
  }, [gs, isMyTurn, myHand, myUid, players, roomRef]);

  // ── NEXT ROUND ────────────────────────────────────────────────────────────
  const handleNextRound = useCallback(async () => {
    if (!gs || gs.phase !== 'roundEnd') return;
    const scores = { ...gs.scores };
    for (const p of players) scores[p.uid] = [...(gs.scores[p.uid] || []), gs.roundScores[p.uid]];

    if (gs.round >= TOTAL_ROUNDS) {
      await updateDoc(roomRef, { gameState: { ...gs, scores, phase: 'gameOver' } });
      return;
    }

    const newGs = dealNextFCRound({ ...gs, scores }, players);
    await updateDoc(roomRef, { gameState: newGs });
  }, [gs, players, roomRef]);

  // ── LEAVE / END GAME ──────────────────────────────────────────────────────
  const handleLeaveGame = async () => {
    setShowLeaveModal(false);
    const updatedLeftMap = { ...(roomData?.leftPlayers || {}), [myUid]: true };
    const remainingHumans = (roomData?.players || []).filter(p => !updatedLeftMap[p.uid]);
    if (remainingHumans.length === 0) {
      await updateDoc(roomRef, { status: 'cancelled', [`leftPlayers.${myUid}`]: true }).catch(() => {});
      navigate('/home');
      return;
    }
    if (gs) {
      const newPlayers = (gs.players || []).map(p =>
        p.uid === myUid ? { ...p, isAI: true, difficulty: 'hard', wasHuman: true } : p
      );
      const updates = { [`leftPlayers.${myUid}`]: true, gameState: { ...gs, players: newPlayers } };
      if (isHost) {
        const nextHost = remainingHumans[0];
        if (nextHost) updates.hostUid = nextHost.uid;
      }
      await updateDoc(roomRef, updates).catch(() => {});
    }
    navigate('/home');
  };

  const handleEndGameForAll = async () => {
    setShowLeaveModal(false);
    await updateDoc(roomRef, { status: 'cancelled' }).catch(() => {});
    navigate('/home');
  };

  const handleReconnect = async () => {
    if (!gs) return;
    const newPlayers = (gs.players || []).map(p =>
      p.uid === myUid ? { ...p, isAI: false, wasHuman: false } : p
    );
    await updateDoc(roomRef, {
      gameState: { ...gs, players: newPlayers },
      [`leftPlayers.${myUid}`]: deleteField(),
    }).catch(() => {});
  };

  // ── LOADING / GUARD ───────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="golf-container fc-scope">
        <div className="golf-header"><h2>Loading game...</h2></div>
      </div>
    );
  }
  if (!gs || !gs.hands?.[myUid]) return null;

  // ── DERIVED ───────────────────────────────────────────────────────────────
  const myPlayerEntry = (gs.players || []).find(p => p.uid === myUid);
  const amReplacedByAI = myPlayerEntry?.isAI === true && myPlayerEntry?.wasHuman === true;
  const opponents = players.filter(p => p.uid !== myUid);
  const getTotal = (uid) => (gs.scores[uid] || []).reduce((s, x) => s + x, 0);
  const myTotal = getTotal(myUid);
  const currentPlayer = players.find(p => p.uid === gs.currentPlayerUid);

  // Standings — sorted so 1st place is first (lowest score wins in Five Crowns)
  const byRoundScore = gs.phase === 'roundEnd' && gs.roundScores
    ? [...players].sort((a, b) => (gs.roundScores[a.uid] ?? 0) - (gs.roundScores[b.uid] ?? 0))
    : [];
  const byRunningTotal = gs.phase === 'roundEnd' && gs.roundScores
    ? [...players].sort((a, b) =>
        (getTotal(a.uid) + (gs.roundScores[a.uid] ?? 0)) - (getTotal(b.uid) + (gs.roundScores[b.uid] ?? 0)))
    : [];
  const finalStandings = gs.phase === 'gameOver'
    ? [...players].sort((a, b) => getTotal(a.uid) - getTotal(b.uid))
    : [];
  const wr = wildRank(gs.round);

  const mySelectableIndices = (!amReplacedByAI && isMyTurn && gs.turnStep === 'discard')
    ? myHand.map((_, i) => i)
    : [];

  const deckClickable = !amReplacedByAI && isMyTurn && gs.turnStep === 'draw';
  const discardClickable = !amReplacedByAI && isMyTurn && gs.turnStep === 'draw' && gs.discard.length > 0;

  const statusMessage = (() => {
    if (gs.phase === 'roundReveal') return 'Revealing cards...';
    if (gs.phase === 'roundEnd') return 'Round over!';
    if (gs.phase === 'gameOver') return 'Game over!';
    if (isMyTurn && !amReplacedByAI) {
      if (gs.turnStep === 'draw') return 'Your turn — draw from deck or take discard';
      if (gs.turnStep === 'discard') return 'Tap a card to discard';
    }
    return currentPlayer?.isAI
      ? `${shortName(currentPlayer.name)} is thinking...`
      : `${shortName(currentPlayer?.name ?? 'Player')}'s turn...`;
  })();

  const opponentSizeClass = opponents.length >= 2 ? 'fc-hand-sm' : '';
  const myRevealed = gs.revealedUids?.[myUid];
  const myRevealedScore = gs.revealedScores?.[myUid];

  // ── RENDER ────────────────────────────────────────────────────────────────
  return (
    <div className="golf-game-screen fc-scope">

      {toast && <div className="golf-toast">{toast.msg}</div>}

      {amReplacedByAI && (
        <div className="golf-reconnect-overlay">
          <div className="golf-reconnect-box">
            <div className="golf-reconnect-title">AI took your spot</div>
            <p className="golf-reconnect-desc">You were away too long. Tap below to take back control.</p>
            <button className="golf-modal-btn" style={{ marginTop: 0 }} onClick={handleReconnect}>Reconnect</button>
          </div>
        </div>
      )}

      {/* ── HEADER ── */}
      <div className="golf-header">
        <button className="golf-back-btn"
          onClick={() => gs.phase === 'gameOver' ? navigate('/home') : setShowLeaveModal(true)}>
          &#8592;
        </button>
        <h2>Five Crowns</h2>
        <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
          <div style={{ fontSize: '0.82rem', color: 'rgba(255,255,255,0.5)' }}>
            Round {gs.round}/{TOTAL_ROUNDS}
          </div>
          <div style={{ fontSize: '0.7rem', color: '#f6ad55' }}>
            Wild: {wr}s · Code: {roomId}
          </div>
        </div>
      </div>

      <div className="golf-table-body">

        {/* ── SCORE STRIP — running totals only ── */}
        <div className="golf-table-scoreline">
          <span>You: <strong style={{ color: '#f6ad55' }}>{myTotal}</strong></span>
          {opponents.map(p => (
            <span key={p.uid}>{shortName(p.name)}: <strong style={{ color: '#f6ad55' }}>{getTotal(p.uid)}</strong></span>
          ))}
        </div>

        {/* ── OPPONENTS ── */}
        <div className="golf-ai-zone">
          {opponents.map(p => {
            const isThinking = gs.currentPlayerUid === p.uid;
            const pHand = gs.hands[p.uid] || [];
            const isRevealed = gs.revealedUids?.[p.uid];
            const revealedScore = gs.revealedScores?.[p.uid];
            // Show actual face-up cards only after player is revealed
            const displayHand = isRevealed ? pHand : pHand.map(c => ({ ...c, faceUp: false }));
            return (
              <div key={p.uid} className={`golf-ai-seat${isThinking ? ' active-seat' : ''}`}>
                <div className="golf-ai-seat-label">
                  {shortName(p.name)}
                  {p.isAI && <span style={{ fontSize: '0.65rem', opacity: 0.5, marginLeft: 2 }}>AI</span>}
                  {isThinking && <span className="golf-thinking-dot" />}
                  {isRevealed ? (
                    <span style={{ color: '#f6ad55', fontSize: '0.75rem', fontWeight: 700 }}>
                      {revealedScore}pt
                    </span>
                  ) : (
                    <span style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.3)' }}>
                      {handSize(gs.round)}cd
                    </span>
                  )}
                </div>
                <HandRow cards={displayHand} sizeClass={opponentSizeClass} onCardClick={() => {}} />
              </div>
            );
          })}
        </div>

        {/* ── CENTER FELT ── */}
        <div className="golf-felt">
          <div className="golf-felt-piles">
            <div className="golf-felt-pile">
              <div
                className={`golf-card face-down${deckClickable ? ' selectable' : ''}`}
                onClick={deckClickable ? handleDrawDeck : undefined}
              />
              <span className="golf-felt-pile-label">Deck ({gs.deck.length})</span>
            </div>

            <div className="golf-felt-pile">
              {discardTop ? (
                <PlayingCard key={`d-${discardTop.value}${discardTop.suit}`}
                  card={{ ...discardTop, faceUp: true }}
                  selectable={discardClickable}
                  onClick={discardClickable ? handleTakeDiscard : undefined}
                />
              ) : (
                <div className="golf-card" style={{ background: 'rgba(255,255,255,0.04)', border: '2px dashed rgba(255,255,255,0.15)' }} />
              )}
              <span className="golf-felt-pile-label">Discard</span>
            </div>
          </div>

          <div className={`golf-felt-msg${!isMyTurn && gs.phase === 'playing' ? ' ai-turn' : ''}`}>
            {statusMessage}
          </div>
        </div>

        {/* ── YOUR HAND ── */}
        <div className={`golf-you-zone${isMyTurn && gs.phase === 'playing' && !amReplacedByAI ? ' your-turn-glow' : ''}`}>
          <div className="golf-you-label">
            You
            {isMyTurn && gs.phase === 'playing' && !amReplacedByAI && gs.turnStep === 'discard' && (
              <span className="golf-your-turn-badge">Tap a card to discard</span>
            )}
            {isMyTurn && gs.phase === 'playing' && !amReplacedByAI && gs.turnStep === 'draw' && (
              <span className="golf-your-turn-badge">Your turn</span>
            )}
            {/* Show your score only after you've gone out or finished your final turn */}
            {myRevealed && (
              <span style={{ color: '#f6ad55', fontSize: '0.8rem', fontWeight: 700 }}>
                {myRevealedScore}pt
              </span>
            )}
          </div>
          <HandRow
            cards={myHand}
            selectableIndices={mySelectableIndices}
            onCardClick={handleDiscardCard}
            sizeClass="fc-hand-lg"
            round={gs.round}
          />
        </div>

      </div>

      {/* ── ROUND END MODAL ── */}
      {gs.phase === 'roundEnd' && gs.roundScores && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Round {gs.round} Complete</h3>
            <div style={{ fontSize: '0.8rem', color: '#f6ad55', textAlign: 'center', marginBottom: 12 }}>
              Wild was: {wr}s · {handSize(gs.round)} cards
            </div>
            {byRoundScore.map(p => {
              const rs = gs.roundScores[p.uid] ?? 0;
              const best = Math.min(...players.map(x => gs.roundScores[x.uid] ?? 0));
              return (
                <div key={p.uid} className="golf-score-row">
                  <span className="golf-score-row-player">
                    <PlayerAvatar name={p.name} photoURL={p.photoURL} style={{ width: 30, height: 30, fontSize: '0.8rem' }} />
                    <span>{p.uid === myUid ? 'You' : shortName(p.name)}</span>
                  </span>
                  <span className={rs === best ? 'win-color' : 'lose-color'}>{rs}</span>
                </div>
              );
            })}
            <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '10px 0' }} />
            <div className="golf-score-row bold"><span>Running Total</span></div>
            {byRunningTotal.map(p => (
              <div key={p.uid} className="golf-score-row">
                <span className="golf-score-row-player">
                  <PlayerAvatar name={p.name} photoURL={p.photoURL} style={{ width: 30, height: 30, fontSize: '0.8rem' }} />
                  <span>{p.uid === myUid ? 'You' : shortName(p.name)}</span>
                </span>
                <span>{getTotal(p.uid) + (gs.roundScores[p.uid] ?? 0)}</span>
              </div>
            ))}
            {isHost ? (
              <button className="golf-modal-btn" onClick={handleNextRound}>
                {gs.round >= TOTAL_ROUNDS ? 'See Final Results' : `Start Round ${gs.round + 1}`}
              </button>
            ) : (
              <div className="golf-info" style={{ marginTop: 16 }}>Waiting for host to continue...</div>
            )}
          </div>
        </div>
      )}

      {/* ── GAME OVER MODAL ── */}
      {gs.phase === 'gameOver' && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Game Over!</h3>
            <div className="golf-section-label">Final Standings</div>
            <div style={{ marginBottom: 16 }}>
              {finalStandings.map((p, i) => {
                const tot = getTotal(p.uid);
                const minTot = Math.min(...players.map(x => getTotal(x.uid)));
                return (
                  <div key={p.uid} className="golf-score-row">
                    <span className="golf-score-row-player">
                      <span className="golf-score-row-rank">{i + 1}</span>
                      <PlayerAvatar name={p.name} photoURL={p.photoURL} style={{ width: 30, height: 30, fontSize: '0.8rem' }} />
                      <span>{p.uid === myUid ? 'You' : shortName(p.name)}</span>
                    </span>
                    <span className={tot === minTot ? 'win-color' : 'lose-color'}>{tot}</span>
                  </div>
                );
              })}
            </div>
            <div className="golf-scoreboard" style={{ marginBottom: 12 }}>
              <div className="golf-scoreboard-header">
                <span>Rnd</span>
                {players.map(p => <span key={p.uid}>{p.uid === myUid ? 'You' : shortName(p.name)}</span>)}
              </div>
              {Array.from({ length: gs.round }, (_, i) => (
                <div key={i} className="golf-scoreboard-row">
                  <span>{i + 1}</span>
                  {players.map(p => <span key={p.uid}>{gs.scores[p.uid]?.[i] ?? '—'}</span>)}
                </div>
              ))}
              <div className="golf-scoreboard-row total-row">
                <span>Total</span>
                {players.map(p => {
                  const tot = getTotal(p.uid);
                  const minTot = Math.min(...players.map(x => getTotal(x.uid)));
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

      {/* ── LEAVE MODAL ── */}
      {showLeaveModal && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Leave Game?</h3>
            <p style={{ color: 'rgba(255,255,255,0.65)', fontSize: '0.95rem', margin: '0 0 20px', lineHeight: 1.5 }}>
              What would you like to do?
            </p>
            <button className="golf-modal-btn" onClick={() => setShowLeaveModal(false)}>Stay in Game</button>
            <button className="golf-btn" style={{ width: '100%', marginTop: 10 }} onClick={handleLeaveGame}>
              Leave — AI takes your spot
            </button>
            {isHost && (
              <button className="golf-btn danger" style={{ width: '100%', marginTop: 10 }} onClick={handleEndGameForAll}>
                End Game for Everyone
              </button>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
