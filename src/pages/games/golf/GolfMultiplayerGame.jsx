import { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { doc, onSnapshot, updateDoc, runTransaction, deleteField } from 'firebase/firestore';
import { db, auth } from '../../../firebase';
import {
  calcHandScore, isHandComplete, createShuffledDeck,
  liveHandScore, computeAIMove, reshuffleIfNeeded,
} from './utils/gameLogic';
import './css/Golf.css';
import PlayingCard from '../../../components/PlayingCard';
import CardGrid from '../../../components/CardGrid';
import PlayerAvatar from '../../../components/PlayerAvatar';
import { shortName } from '../../../utils/format';

// ── GAME LOGIC HELPERS ────────────────────────────────────────────────────────

function nextPlayerUid(players, currentUid) {
  const idx = players.findIndex(p => p.uid === currentUid);
  return players[(idx + 1) % players.length].uid;
}

function endRoundGs(gs, players) {
  const hands = {};
  for (const p of players) hands[p.uid] = gs.hands[p.uid].map(c => ({ ...c, faceUp: true }));
  const roundScores = {};
  for (const p of players) roundScores[p.uid] = calcHandScore(hands[p.uid]);

  const knockerUid = gs.lastRoundInitiatorUid;
  if (knockerUid) {
    const knockerScore = roundScores[knockerUid];
    const otherScores = players.filter(p => p.uid !== knockerUid).map(p => roundScores[p.uid]);
    if (otherScores.length && Math.min(...otherScores) < knockerScore) {
      roundScores[knockerUid] += 10;
    }
  }

  return { ...gs, hands, drawnCard: null, drawnFrom: null, turnStep: 'draw', phase: 'roundReveal', roundScores };
}

function concludeTurn(gs, actingUid, players, handComplete) {
  if (handComplete && !gs.lastRound) {
    return {
      ...gs,
      lastRound: true, lastRoundInitiatorUid: actingUid,
      finalTurnsLeft: players.length - 1,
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
  return { ...gs, currentPlayerUid: nextPlayerUid(players, actingUid), turnStep: 'draw', drawnCard: null, drawnFrom: null };
}

// ── MAIN COMPONENT ────────────────────────────────────────────────────────────

export default function GolfMultiplayerGame() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const [roomData, setRoomData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [toast, setToast] = useState(null); // { msg, id }
  const aiTimerRef = useRef(null);
  const roomDataRef = useRef(null);
  const gsRef = useRef(null);
  const prevPlayersRef = useRef(null);
  const prevHostUidRef = useRef(null);

  const user = auth.currentUser;
  const myUid = user?.uid;

  // ── FIRESTORE LISTENER ────────────────────────────────────────────────────
  useEffect(() => {
    if (!roomId) return;
    const unsub = onSnapshot(doc(db, 'golfRooms', roomId), snap => {
      if (!snap.exists()) { navigate('/home'); return; }
      const data = snap.data();
      if (data.status === 'cancelled') { navigate('/home'); return; }
      // Keep refs fresh synchronously before the re-render
      roomDataRef.current = data;
      gsRef.current = data.gameState;
      setRoomData(data);
      setLoading(false);
    });
    return unsub;
  }, [roomId, navigate]);

  const roomRef = doc(db, 'golfRooms', roomId);
  const gs = roomData?.gameState;
  const players = gs?.players || roomData?.players || [];
  const isMyTurn = gs?.currentPlayerUid === myUid;
  const myHand = gs?.hands?.[myUid] || [];
  const discardTop = gs?.discard?.[gs.discard.length - 1];
  const totalRounds = gs?.totalRounds || 9;

  // Host = player whose uid matches roomData.hostUid (can change if original host leaves)
  const isHost = roomData?.hostUid === myUid;

  // Key for detecting player status changes (for toasts)
  const playersStatusKey = (gs?.players || []).map(p => `${p.uid}:${p.isAI}`).join(',');

  // ── PRESENCE HEARTBEAT (every 8s while in game) ───────────────────────────
  useEffect(() => {
    if (!myUid || !roomId) return;
    const updatePresence = () =>
      updateDoc(doc(db, 'golfRooms', roomId), { [`presence.${myUid}`]: Date.now() }).catch(() => {});
    updatePresence();
    const id = setInterval(updatePresence, 8000);
    return () => clearInterval(id);
  }, [myUid, roomId]);

  // ── TOAST AUTO-DISMISS ────────────────────────────────────────────────────
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast?.id]);

  // ── HOST CHANGE NOTIFICATION ──────────────────────────────────────────────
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

  // ── AI TAKEOVER CHECK (host only, every 5s) ───────────────────────────────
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
        // Only replace if we've seen them before AND they've gone quiet for 20s
        if (lastSeen > 0 && now - lastSeen > 20000) {
          changed = true;
          return { ...p, isAI: true, difficulty: 'hard', wasHuman: true };
        }
        return p;
      });

      if (changed) {
        await updateDoc(doc(db, 'golfRooms', roomId), {
          gameState: { ...currentGs, players: newPlayers },
        }).catch(() => {});
      }
    }, 5000);
    return () => clearInterval(id);
  }, [isHost, myUid, roomId]);

  // ── TOAST ON PLAYER STATUS CHANGES ────────────────────────────────────────
  useEffect(() => {
    if (!gs?.players) return;
    const prev = prevPlayersRef.current;
    if (prev) {
      for (const p of gs.players) {
        const prevP = prev.find(x => x.uid === p.uid);
        if (!prevP) continue;
        if (!prevP.isAI && p.isAI && p.wasHuman) {
          // Player replaced by AI
          setToast({
            msg: p.uid === myUid
              ? 'AI is now playing for you'
              : `${shortName(p.name)} left — AI took over`,
            id: Date.now(),
          });
        } else if (prevP.isAI && !p.isAI) {
          // Player reconnected
          setToast({
            msg: p.uid === myUid ? 'You reconnected!' : `${shortName(p.name)} reconnected!`,
            id: Date.now(),
          });
        }
      }
    }
    prevPlayersRef.current = gs.players;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playersStatusKey]);

  // ── AI TURN EXECUTION (host only) ─────────────────────────────────────────
  const executeAITurn = useCallback(async () => {
    if (!gs || gs.phase !== 'playing') return;
    const currentPlayer = players.find(p => p.uid === gs.currentPlayerUid);
    if (!currentPlayer?.isAI) return;

    const aiHand = gs.hands[gs.currentPlayerUid];
    const { deck: rawDeck, discard: rawDiscard } = reshuffleIfNeeded(gs.deck, gs.discard);
    let deck = [...rawDeck];
    let discard = [...rawDiscard];
    let hands = { ...gs.hands };

    const move = computeAIMove(aiHand, discard, deck, currentPlayer.difficulty || gs.difficulty || 'medium');

    if (move.action === 'takeDiscard') {
      const taken = discard.pop();
      const old = hands[gs.currentPlayerUid][move.swapIdx];
      hands[gs.currentPlayerUid] = hands[gs.currentPlayerUid].map((c, i) =>
        i === move.swapIdx ? { ...taken, faceUp: true } : c
      );
      discard.push({ ...old, faceUp: true });
    } else if (move.action === 'drawSwap') {
      const drawn = deck.pop();
      const old = hands[gs.currentPlayerUid][move.swapIdx];
      hands[gs.currentPlayerUid] = hands[gs.currentPlayerUid].map((c, i) =>
        i === move.swapIdx ? { ...drawn, faceUp: true } : c
      );
      discard.push({ ...old, faceUp: true });
    } else {
      const drawn = deck.pop();
      discard.push({ ...drawn, faceUp: true });
      if (move.flipIdx >= 0) {
        hands[gs.currentPlayerUid] = hands[gs.currentPlayerUid].map((c, i) =>
          i === move.flipIdx ? { ...c, faceUp: true } : c
        );
      }
    }

    const complete = isHandComplete(hands[gs.currentPlayerUid]);
    const newGs = concludeTurn(
      { ...gs, hands, deck, discard, drawnCard: null, drawnFrom: null },
      gs.currentPlayerUid, players, complete
    );
    try { await updateDoc(roomRef, { gameState: newGs }); } catch {}
  }, [gs, players, roomRef]);

  useEffect(() => {
    if (!isHost || !gs || gs.phase !== 'playing') return;
    const cur = players.find(p => p.uid === gs.currentPlayerUid);
    if (!cur?.isAI) return;
    aiTimerRef.current = setTimeout(executeAITurn, 900);
    return () => clearTimeout(aiTimerRef.current);
  }, [gs?.currentPlayerUid, gs?.phase, gs?.round, isHost, executeAITurn, players]);

  // Short haptic pulse when it becomes this player's turn
  useEffect(() => {
    if (gs?.phase === 'playing' && gs?.currentPlayerUid === myUid && !amReplacedByAI) {
      navigator.vibrate?.(60);
    }
  // amReplacedByAI is derived from gs, so gs?.currentPlayerUid covers the dependency
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gs?.currentPlayerUid, gs?.phase]);

  // Host transitions roundReveal → roundEnd after cards are visible
  useEffect(() => {
    if (!isHost || !gs || gs.phase !== 'roundReveal') return;
    const snapshot = gs;
    const t = setTimeout(async () => {
      try { await updateDoc(roomRef, { gameState: { ...snapshot, phase: 'roundEnd' } }); } catch {}
    }, 1500);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gs?.phase, gs?.round, isHost]);

  // ── SETUP FLIP ────────────────────────────────────────────────────────────
  const handleSetupFlip = useCallback(async (idx) => {
    if (!gs || gs.phase !== 'setup') return;
    if ((gs.setupFlips?.[myUid] || 0) >= 2) return;
    if (gs.hands[myUid][idx].faceUp) return;

    await runTransaction(db, async (t) => {
      const snap = await t.get(roomRef);
      const cur = snap.data().gameState;
      // Guard inside transaction: abort silently if already flipped or limit reached
      if ((cur.setupFlips?.[myUid] || 0) >= 2 || cur.hands[myUid][idx].faceUp) return;
      const curPlayers = cur.players || players;
      const newHand = cur.hands[myUid].map((c, i) => i === idx ? { ...c, faceUp: true } : c);
      const myFlips = (cur.setupFlips?.[myUid] || 0) + 1;
      const newFlips = { ...cur.setupFlips, [myUid]: myFlips };
      const allDone = curPlayers.every(p => (newFlips[p.uid] || 0) >= 2);
      t.update(roomRef, {
        gameState: {
          ...cur,
          hands: { ...cur.hands, [myUid]: newHand },
          setupFlips: newFlips,
          phase: allDone ? 'playing' : 'setup',
        },
      });
    });
  }, [gs, myUid, players, roomRef]);

  // ── DRAW FROM DECK ────────────────────────────────────────────────────────
  const handleDrawDeck = useCallback(async () => {
    if (!gs || !isMyTurn || gs.turnStep !== 'draw') return;
    const { deck, discard } = reshuffleIfNeeded(gs.deck, gs.discard);
    if (!deck.length) return;
    const newDeck = [...deck];
    const drawnCard = newDeck.pop();
    await updateDoc(roomRef, { gameState: { ...gs, deck: newDeck, discard, drawnCard, drawnFrom: 'deck', turnStep: 'held' } });
  }, [gs, isMyTurn, roomRef]);

  // ── TAKE FROM DISCARD ─────────────────────────────────────────────────────
  const handleTakeDiscard = useCallback(async () => {
    if (!gs || !isMyTurn || gs.turnStep !== 'draw' || !gs.discard.length) return;
    const discard = [...gs.discard];
    const drawnCard = discard.pop();
    await updateDoc(roomRef, { gameState: { ...gs, discard, drawnCard, drawnFrom: 'discard', turnStep: 'held' } });
  }, [gs, isMyTurn, roomRef]);

  // ── SWAP HELD CARD ────────────────────────────────────────────────────────
  const handleSwapCard = useCallback(async (idx) => {
    if (!gs || !isMyTurn || gs.turnStep !== 'held') return;
    const newHand = gs.hands[myUid].map((c, i) => i === idx ? { ...gs.drawnCard, faceUp: true } : c);
    const oldCard = gs.hands[myUid][idx];
    const discard = [...gs.discard, { ...oldCard, faceUp: true }];
    const newGs = concludeTurn(
      { ...gs, hands: { ...gs.hands, [myUid]: newHand }, discard, drawnCard: null, drawnFrom: null },
      myUid, players, isHandComplete(newHand)
    );
    await updateDoc(roomRef, { gameState: newGs });
  }, [gs, isMyTurn, myUid, players, roomRef]);

  // ── DISCARD HELD ──────────────────────────────────────────────────────────
  const handleDiscardHeld = useCallback(async () => {
    if (!gs || !isMyTurn || gs.turnStep !== 'held' || gs.drawnFrom !== 'deck') return;
    const discard = [...gs.discard, { ...gs.drawnCard, faceUp: true }];
    const newGs = concludeTurn({ ...gs, discard, drawnCard: null, drawnFrom: null }, myUid, players, false);
    await updateDoc(roomRef, { gameState: newGs });
  }, [gs, isMyTurn, myUid, players, roomRef]);

  // ── NEXT ROUND ────────────────────────────────────────────────────────────
  const handleNextRound = useCallback(async () => {
    if (!gs || gs.phase !== 'roundEnd') return;
    const scores = { ...gs.scores };
    for (const p of players) scores[p.uid] = [...(gs.scores[p.uid] || []), gs.roundScores[p.uid]];

    if (gs.round >= totalRounds) {
      await updateDoc(roomRef, { gameState: { ...gs, scores, phase: 'gameOver' } });
      return;
    }

    const deck = createShuffledDeck(3);
    const hands = {};
    const setupFlips = {};
    for (const p of players) {
      hands[p.uid] = [];
      setupFlips[p.uid] = p.isAI ? 2 : 0;
      for (let i = 0; i < 6; i++) hands[p.uid].push({ ...deck.shift(), faceUp: false });
      if (p.isAI) {
        const peekIdx = new Set();
        while (peekIdx.size < 2) peekIdx.add(Math.floor(Math.random() * 6));
        peekIdx.forEach(i => { hands[p.uid][i] = { ...hands[p.uid][i], faceUp: true }; });
      }
    }
    const firstDiscard = deck.shift();

    const curStartIdx = players.findIndex(p => p.uid === (gs.startingPlayerUid || gs.currentPlayerUid || players[0].uid));
    const nextStartIdx = ((curStartIdx >= 0 ? curStartIdx : 0) + 1) % players.length;
    const nextStartUid = players[nextStartIdx].uid;

    await updateDoc(roomRef, {
      gameState: {
        ...gs,
        round: gs.round + 1, phase: 'setup',
        deck, discard: [firstDiscard], hands, setupFlips,
        currentPlayerUid: nextStartUid,
        startingPlayerUid: nextStartUid,
        turnStep: 'draw', drawnCard: null, drawnFrom: null,
        lastRound: false, lastRoundInitiatorUid: null, finalTurnsLeft: 0,
        scores, roundScores: null,
      },
    });
  }, [gs, players, roomRef, totalRounds]);

  // ── LEAVE / END GAME HANDLERS ─────────────────────────────────────────────
  const handleLeaveGame = async () => {
    setShowLeaveModal(false);

    const updatedLeftMap = { ...(roomData?.leftPlayers || {}), [myUid]: true };
    const remainingHumans = (roomData?.players || []).filter(p => !updatedLeftMap[p.uid]);

    // If no humans remain, end the game for all
    if (remainingHumans.length === 0) {
      await updateDoc(roomRef, { status: 'cancelled', [`leftPlayers.${myUid}`]: true }).catch(() => {});
      navigate('/home');
      return;
    }

    if (gs) {
      const newPlayers = (gs.players || []).map(p =>
        p.uid === myUid ? { ...p, isAI: true, difficulty: 'hard', wasHuman: true } : p
      );
      const updates = {
        [`leftPlayers.${myUid}`]: true,
        gameState: { ...gs, players: newPlayers },
      };
      // Transfer host to the first remaining human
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
      <div className="golf-container">
        <div className="golf-header"><h2>Loading game...</h2></div>
      </div>
    );
  }
  if (!gs || !gs.hands?.[myUid]) return null;

  // ── DERIVED VALUES ────────────────────────────────────────────────────────
  const myPlayerEntry = (gs.players || []).find(p => p.uid === myUid);
  const amReplacedByAI = myPlayerEntry?.isAI === true && myPlayerEntry?.wasHuman === true;

  const mySetupFlips = gs.setupFlips?.[myUid] || 0;
  const myTurnStep = gs.turnStep;
  const isSetup = gs.phase === 'setup';
  const opponents = players.filter(p => p.uid !== myUid);
  const getTotal = (uid) => (gs.scores[uid] || []).reduce((s, x) => s + x, 0);
  const myTotal = getTotal(myUid);
  const currentPlayer = players.find(p => p.uid === gs.currentPlayerUid);

  // Standings — sorted so 1st place is first (lowest score wins in Golf)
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

  const mySelectableIndices = (() => {
    if (amReplacedByAI) return [];
    if (isSetup && mySetupFlips < 2) return myHand.map((c, i) => (!c.faceUp ? i : -1)).filter(i => i >= 0);
    if (isMyTurn && myTurnStep === 'held') return [0, 1, 2, 3, 4, 5];
    return [];
  })();

  const handleGridClick = (idx) => {
    if (amReplacedByAI) return;
    if (isSetup) return handleSetupFlip(idx);
    if (isMyTurn && myTurnStep === 'held') return handleSwapCard(idx);
  };

  const deckClickable = !amReplacedByAI && isMyTurn && myTurnStep === 'draw';
  const discardClickable = !amReplacedByAI && isMyTurn && myTurnStep === 'draw' && gs.discard.length > 0;

  const statusMessage = (() => {
    if (isSetup) return mySetupFlips < 2 ? `Tap ${2 - mySetupFlips} card${mySetupFlips === 1 ? '' : 's'} to peek` : 'Waiting for others...';
    if (gs.phase === 'roundReveal') return 'Revealing cards...';
    if (gs.phase === 'roundEnd') return 'Round over!';
    if (gs.phase === 'gameOver') return 'Game over!';
    if (isMyTurn && !amReplacedByAI) {
      if (myTurnStep === 'draw') return 'Your turn — draw from deck or take discard';
      if (myTurnStep === 'held') return `You have ${gs.drawnCard?.value}${gs.drawnCard?.suit} — swap or discard`;
    }
    return currentPlayer?.isAI
      ? `${shortName(currentPlayer.name)} is thinking...`
      : `${shortName(currentPlayer?.name ?? 'Player')}'s turn...`;
  })();

  // 2+ opponents: use small cards so all seats fit in the scrollable row
  const gridSizeClass = opponents.length >= 2 ? 'golf-grid-sm' : '';
  const zoneClass = 'golf-ai-zone';

  // ── RENDER ────────────────────────────────────────────────────────────────
  return (
    <div className="golf-game-screen">

      {/* ── TOAST NOTIFICATION ── */}
      {toast && <div className="golf-toast">{toast.msg}</div>}

      {/* ── RECONNECT OVERLAY (centered when AI has taken over your spot) ── */}
      {amReplacedByAI && (
        <div className="golf-reconnect-overlay">
          <div className="golf-reconnect-box">
            <div className="golf-reconnect-title">AI took your spot</div>
            <p className="golf-reconnect-desc">
              You were away too long. Tap below to take back control.
            </p>
            <button className="golf-modal-btn" style={{ marginTop: 0 }} onClick={handleReconnect}>
              Reconnect
            </button>
          </div>
        </div>
      )}

      {/* ── HEADER ── */}
      <div className="golf-header">
        <button
          className="golf-back-btn"
          onClick={() => gs.phase === 'gameOver' ? navigate('/home') : setShowLeaveModal(true)}
        >
          &#8592;
        </button>
        <h2>Golf — Online</h2>
        <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
          <div style={{ fontSize: '0.82rem', color: 'rgba(255,255,255,0.5)' }}>Hole {gs.round}/{totalRounds}</div>
          <div style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.35)', letterSpacing: '0.05em' }}>Code: {roomId}</div>
        </div>
      </div>

      <div className="golf-table-body">

        {/* ── SCORE STRIP ── */}
        <div className="golf-table-scoreline">
          <span>You: <strong>{myTotal}</strong></span>
          {opponents.map(p => (
            <span key={p.uid}>{shortName(p.name)}: <strong>{getTotal(p.uid)}</strong></span>
          ))}
        </div>

        {/* ── OPPONENTS ZONE ── */}
        <div className={zoneClass}>
          {opponents.map(p => {
            const isThinking = gs.currentPlayerUid === p.uid;
            const pHand = gs.hands[p.uid] || [];
            return (
              <div key={p.uid} className={`golf-ai-seat${isThinking ? ' active-seat' : ''}`}>
                <div className="golf-ai-seat-label">
                  {shortName(p.name)}
                  {p.isAI && <span style={{ fontSize: '0.65rem', opacity: 0.5, marginLeft: 2 }}>AI</span>}
                  {isThinking && <span className="golf-thinking-dot" />}
                  <span style={{ color: '#4fd1c5' }}>{liveHandScore(pHand)}pt</span>
                </div>
                <CardGrid cards={pHand} sizeClass={gridSizeClass} />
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

            {!(isMyTurn && myTurnStep === 'held' && !amReplacedByAI) && (
              <div className="golf-felt-pile">
                {discardTop ? (
                  <PlayingCard key={`d-${discardTop.value}${discardTop.suit}`} card={{ ...discardTop, faceUp: true }} selectable={discardClickable} onClick={handleTakeDiscard} />
                ) : (
                  <div className="golf-card" style={{ background: 'rgba(255,255,255,0.04)', border: '2px dashed rgba(255,255,255,0.15)' }} />
                )}
                <span className="golf-felt-pile-label">Discard</span>
              </div>
            )}

            {gs.drawnCard && isMyTurn && !amReplacedByAI && (
              <div className="golf-felt-pile">
                <PlayingCard card={{ ...gs.drawnCard, faceUp: true }} />
                <span className="golf-felt-pile-label">In Hand</span>
              </div>
            )}
          </div>

          <div className="golf-felt-actions">
            {gs.drawnCard && gs.drawnFrom === 'deck' && isMyTurn && !amReplacedByAI && (
              <button className="golf-btn danger" onClick={handleDiscardHeld}>Discard It</button>
            )}
          </div>

          <div className={`golf-felt-msg${!isMyTurn && gs.phase === 'playing' ? ' ai-turn' : ''}`}>
            {statusMessage}
          </div>
        </div>

        {/* ── YOUR HAND ── */}
        <div className={`golf-you-zone${isMyTurn && gs.phase === 'playing' && !amReplacedByAI ? ' your-turn-glow' : ''}`}>
          <div className="golf-you-label">
            You
            {isMyTurn && gs.phase === 'playing' && !amReplacedByAI && <span className="golf-your-turn-badge">Your turn</span>}
            <span style={{ color: '#4fd1c5' }}>{liveHandScore(myHand)}pt</span>
          </div>
          <CardGrid cards={myHand} selectableIndices={mySelectableIndices} onCardClick={handleGridClick} />
        </div>

      </div>{/* end table-body */}

      {/* ── ROUND END MODAL ── */}
      {gs.phase === 'roundEnd' && gs.roundScores && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Hole {gs.round} Complete</h3>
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
                {gs.round >= totalRounds ? 'See Final Results' : `Start Hole ${gs.round + 1}`}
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
                <span>Hole</span>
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

      {/* ── LEAVE GAME MODAL ── */}
      {showLeaveModal && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Leave Game?</h3>
            <p style={{ color: 'rgba(255,255,255,0.65)', fontSize: '0.95rem', margin: '0 0 20px', lineHeight: 1.5 }}>
              What would you like to do?
            </p>
            <button className="golf-modal-btn" onClick={() => setShowLeaveModal(false)}>
              Stay in Game
            </button>
            <button
              className="golf-btn"
              style={{ width: '100%', marginTop: 10 }}
              onClick={handleLeaveGame}
            >
              Leave — AI takes your spot
            </button>
            {isHost && (
              <button
                className="golf-btn danger"
                style={{ width: '100%', marginTop: 10 }}
                onClick={handleEndGameForAll}
              >
                End Game for Everyone
              </button>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
