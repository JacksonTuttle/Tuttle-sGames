import { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { doc, onSnapshot, updateDoc, deleteField } from 'firebase/firestore';
import { db, auth } from '../../../firebase';
import { shortName } from '../../../utils/format';
import { useAITurnTimer } from '../../../hooks/useAITurnTimer';
import { useActiveSeatScroll } from '../../../hooks/useActiveSeatScroll';
import { useTurnAlert } from '../../../hooks/useTurnAlert';
import { useWinConfetti } from '../../../hooks/useWinConfetti';
import { recordGameResult, AI_WIN_COINS, HUMAN_WIN_COINS } from '../../../utils/winStreak';
import { fetchEquipped } from '../../../utils/economy/shop';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { commitWithRetry } from '../../../utils/social/commitTurn';
import { sendMove } from '../../../utils/social/moveWrite';
import { logClientError } from '../../../utils/errorLog';
import { useAFKCountdown } from '../../../hooks/useAFKCountdown';
import { useRoundRevealTransition } from '../../../hooks/useRoundRevealTransition';
import { DeckPile, DiscardPile } from '../../../components/FeltPiles';
import PlayerStandingsList from '../../../components/PlayerStandingsList';
import ConfirmModal from '../../../components/ConfirmModal';
import HandRow from '../../../components/game/HandRow';
import ReconnectOverlay from '../../../components/game/ReconnectOverlay';
import DrawRevealOverlay from '../../../components/game/DrawRevealOverlay';
import PlayerAvatar from '../../../components/PlayerAvatar';
import RoomChat from '../../../components/RoomChat';
import LoadingDots from '../../../components/LoadingDots';
import RulesButton from '../../../components/RulesButton';
import FiveCrownsTutorial from './FiveCrownsTutorial';
import { FiveCrownsRules } from './FiveCrownsHowToPlay';
import { aiAvatarEmoji } from '../../../utils/aiAvatars';
import {
  fcHandScore, reshuffleIfNeeded, computeFCAIMove, canGoOutByDiscarding,
  wildRank, handSize, CLASSIC_ROUNDS, dealNextFCRound,
  concludeTurnUid,
  buildInitialFCState,
} from './utils/gameLogic';
import { playGoingOutSound, playWinSound, playRoundStartSound, playRoundEndSound, playCardDrawSound, playCardPlaceSound, playOtherTurnSound } from '../../../utils/sound';
import '../golf/css/Golf.css';
import './css/FiveCrowns.css';

import Coin from '../../../components/Coin';
const DRAW_REVEAL_MS = 1400;
const PRESENCE_STALE_MS = 20000;
const ABANDON_MS = 5 * 60 * 1000; // 5 min of no game actions → disband

// ── MAIN COMPONENT ────────────────────────────────────────────────────────────

export default function FiveCrownsMultiplayerGame() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const [roomData, setRoomData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [toast, setToast] = useState(null);
  const [alertBanner, setAlertBanner] = useState(null); // { msg, id }
  const [revealCard, setRevealCard] = useState(null); // { card, source: 'deck' | 'discard' }
  const [expandedOpponent, setExpandedOpponent] = useState(null);
  const activeSeatRef = useRef(null);
  const roomDataRef = useRef(null);
  const gsRef = useRef(null);
  const prevPlayersRef = useRef(null);
  const prevHostUidRef = useRef(null);
  const prevLastRoundRef = useRef(false);
  const recordedResultRef = useRef(false);
  const revealTimeoutRef = useRef(null);
  const opponentZoneRef = useRef(null);

  // ── COLLAPSE EXPANDED OPPONENT HAND ON OUTSIDE CLICK ──────────────────────
  useEffect(() => {
    if (expandedOpponent === null) return;
    const onPointerDown = (e) => {
      if (!opponentZoneRef.current?.contains(e.target)) setExpandedOpponent(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [expandedOpponent]);

  // ── DRAW-CARD REVEAL ──────────────────────────────────────────────────────
  useEffect(() => () => clearTimeout(revealTimeoutRef.current), []);
  const showDrawReveal = useCallback((card, source) => {
    clearTimeout(revealTimeoutRef.current);
    setRevealCard({ card, source });
    revealTimeoutRef.current = setTimeout(() => setRevealCard(null), DRAW_REVEAL_MS);
  }, []);
  /** Take the reveal back down — the card is shown the instant the pile is
   *  tapped, before the write that draws it. See the same pair in
   *  GolfMultiplayerGame. */
  const hideDrawReveal = useCallback(() => {
    clearTimeout(revealTimeoutRef.current);
    setRevealCard(null);
  }, []);

  /**
   * Every tap that writes a move. Identical to golf's, and for the identical
   * reason: a bare `await updateDoc` on an onClick sends a refusal to
   * window.onunhandledrejection with no frame of this app in it and nothing on
   * screen. The fault was reported on the golf screen; this one had the same
   * four handlers written the same way. See moveWrite.js.
   */
  const commitMove = useCallback((action, write) => sendMove({
    game: 'fivecrowns', action, write,
    onFail: (msg) => setToast({ msg, id: Date.now() }),
  }), []);

  const user = auth.currentUser;
  const myUid = user?.uid;
  const [cardBack, setCardBack] = useState(undefined);
  useEffect(() => { fetchEquipped(myUid).then(eq => setCardBack(eq.cardBack || undefined)); }, [myUid]);

  const roomRef = doc(db, 'fivecrownRooms', roomId);

  // Track this game as the user's active in-progress game, so the Home
  // screen can offer to rejoin it if they close the app — or hit "Leave"
  // and have AI take over — before the game finishes.
  useEffect(() => {
    if (!roomId || !myUid) return;
    setActiveGame(myUid, { game: 'fivecrowns', roomCode: roomId, status: 'playing' });
  }, [roomId, myUid]);

  // ── FIRESTORE LISTENER ────────────────────────────────────────────────────
  useEffect(() => {
    if (!roomId) return;
    const unsub = onSnapshot(doc(db, 'fivecrownRooms', roomId), snap => {
      if (!snap.exists()) { navigate('/home'); return; }
      const data = snap.data();
      if (data.status === 'cancelled') {
        if (data.hostUid !== myUid) {
          sessionStorage.setItem('homeToast', 'The host ended the game.');
        }
        navigate('/home');
        return;
      }
      roomDataRef.current = data;
      gsRef.current = data.gameState;
      setRoomData(data);
      setLoading(false);
    });
    return unsub;
  }, [roomId, navigate, myUid]);

  const gs = roomData?.gameState;
  const players = gs?.players || roomData?.players || [];
  const roundSequence = gs?.roundSequence || CLASSIC_ROUNDS;
  const roundIndex = gs ? (gs.roundIndex ?? (gs.round - 1)) : 0;
  const totalRounds = roundSequence.length;
  const myPlayerEntry = players.find(p => p.uid === myUid);
  const amReplacedByAI = myPlayerEntry?.isAI === true && myPlayerEntry?.wasHuman === true;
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

  // Alert banner auto-dismiss
  useEffect(() => {
    if (!alertBanner) return;
    const t = setTimeout(() => setAlertBanner(null), 2800);
    return () => clearTimeout(t);
  }, [alertBanner?.id]);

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

  // ── ROOM MAINTENANCE (every 5s) ───────────────────────────────────────────
  // Normally only the host runs this: AFK players (no presence heartbeat for
  // 20s) are converted to AI so the game keeps moving. If the HOST is the one
  // who's gone stale, any other connected player claims host duties by
  // updating just `hostUid` (never `gameState` — multiple non-host clients
  // could otherwise race to overwrite the whole game state with stale
  // copies). The AFK→AI conversion below then runs on the next tick, once
  // that client is the host and has a fresh `currentGs`. If every seat ends
  // up AI-controlled (everyone left), the room is disbanded.
  useEffect(() => {
    const id = setInterval(async () => {
      const rd = roomDataRef.current;
      const currentGs = gsRef.current;
      if (!rd || !currentGs || currentGs.phase === 'gameOver') return;

      const presence = rd.presence || {};
      const now = Date.now();

      // If the whole game has been idle for 5 minutes, disband it. This runs on
      // any connected client so it catches the case where everyone left at once
      // and no host remained to do cleanup.
      if (rd.lastActivityAt && now - rd.lastActivityAt > ABANDON_MS) {
        await updateDoc(roomRef, { status: 'cancelled', cancelReason: 'abandoned' }).catch(() => {});
        return;
      }

      const hostStale = now - (presence[rd.hostUid] || 0) > PRESENCE_STALE_MS;

      if (hostStale && rd.hostUid !== myUid) {
        const me = (currentGs.players || []).find(p => p.uid === myUid);
        if (me && !me.isAI) {
          await updateDoc(roomRef, { hostUid: myUid }).catch(() => {});
        }
        return;
      }

      if (!isHost) return;

      let changed = false;
      const newPlayers = (currentGs.players || []).map(p => {
        if (p.isAI || p.uid === myUid) return p;
        const lastSeen = presence[p.uid] || 0;
        if (lastSeen > 0 && now - lastSeen > PRESENCE_STALE_MS) {
          changed = true;
          return { ...p, isAI: true, difficulty: 'hard', wasHuman: true };
        }
        return p;
      });

      const updates = {};
      // Write only the `players` field, not the whole gameState — currentGs
      // can be a tick stale relative to the server, and overwriting the full
      // object would clobber concurrent progress (e.g. revert `round`/`phase`,
      // making the game appear to "auto advance" once the real update lands).
      if (changed) updates['gameState.players'] = newPlayers;

      if (newPlayers.length > 0 && newPlayers.every(p => p.isAI)) {
        updates.status = 'cancelled';
        updates.cancelReason = 'allAI';
      }

      if (Object.keys(updates).length > 0) {
        await updateDoc(roomRef, updates).catch(() => {});
      }
    }, 5000);
    return () => clearInterval(id);
  }, [isHost, myUid, roomRef]);

  // ── AFK TAKEOVER (host only — fires when a present player stalls on their turn)
  const handleAFKTakeover = useCallback(async (uid) => {
    const currentGs = gsRef.current;
    if (!currentGs) return;
    const newPlayers = (currentGs.players || []).map(p =>
      p.uid === uid ? { ...p, isAI: true, difficulty: 'hard', wasHuman: true } : p
    );
    await updateDoc(doc(db, 'fivecrownRooms', roomId), {
      gameState: { ...currentGs, players: newPlayers },
    }).catch(() => {});
  }, [roomId]);

  const { showCountdown: afkShowCountdown, secondsLeft: afkSecondsLeft, afkUid } = useAFKCountdown({
    currentUid: gs?.currentPlayerUid,
    players,
    isHost,
    onTakeover: handleAFKTakeover,
    warnAfterMs: 90000,
  });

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

  // ── "PLAYER WENT OUT" NOTIFICATION ────────────────────────────────────────
  useEffect(() => {
    if (!gs) return;
    if (gs.lastRound && !prevLastRoundRef.current) {
      const goneOut = (gs.players || []).find(p => p.uid === gs.lastRoundInitiatorUid);
      if (goneOut) {
        const label = goneOut.uid === myUid ? 'You' : shortName(goneOut.name);
        setAlertBanner({ msg: `${label} went out!\nFinal turn for everyone`, id: Date.now() });
        playGoingOutSound();
      }
    }
    prevLastRoundRef.current = !!gs.lastRound;
  }, [gs?.lastRound, gs?.lastRoundInitiatorUid]);

  // ── ROUND TRANSITION SOUNDS ────────────────────────────────────────────────
  const prevRoundRef = useRef(null);
  useEffect(() => {
    if (!gs?.round) return;
    if (prevRoundRef.current !== null && gs.round !== prevRoundRef.current) {
      playRoundStartSound();
      if (roundIndex === totalRounds - 1 && totalRounds > 1) {
        setAlertBanner({ msg: 'Final Round!\nMake it count', id: Date.now() });
      }
    }
    prevRoundRef.current = gs.round;
  }, [gs?.round, roundIndex, totalRounds]);

  useEffect(() => {
    if (gs?.phase === 'roundEnd') playRoundEndSound();
  }, [gs?.phase]);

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

    const newGs = concludeTurnUid({ ...gs, hands, deck, discard }, gs.currentPlayerUid, players);
    // RETRIED — see the same call in GolfMultiplayerGame. This commits the
    // AI's turn on the host's behalf, so a dropped write stops the game for
    // everybody rather than costing one player one move.
    await commitWithRetry(
      () => updateDoc(roomRef, { lastActivityAt: Date.now(), gameState: newGs }),
      {
        onFail: (e) => {
          setToast({ msg: "The AI's turn did not save — check your connection", id: Date.now() });
          logClientError({ error: e, where: 'promise' });
        },
      },
    );
  }, [gs, players, roomRef]);

  useAITurnTimer(
    isHost && gs?.phase === 'playing' && !!players.find(p => p.uid === gs?.currentPlayerUid)?.isAI,
    executeAITurn,
    [gs?.currentPlayerUid, gs?.round, players],
  );

  // Host transitions roundReveal → roundEnd after the final hand is visible
  useRoundRevealTransition(
    isHost && gs?.phase === 'roundReveal',
    () => { updateDoc(roomRef, { gameState: { ...gs, phase: 'roundEnd' } }).catch(() => {}); },
  );

  // Vibrate on human's turn
  useTurnAlert(gs?.phase === 'playing' && gs?.currentPlayerUid === myUid && !amReplacedByAI);

  // Soft chime when a different player's turn begins
  const prevCurrentPlayerUidRef = useRef(null);
  useEffect(() => {
    if (!gs || gs.phase !== 'playing') return;
    if (prevCurrentPlayerUidRef.current !== null && gs.currentPlayerUid !== prevCurrentPlayerUidRef.current && gs.currentPlayerUid !== myUid) {
      playOtherTurnSound();
    }
    prevCurrentPlayerUidRef.current = gs.currentPlayerUid;
  }, [gs?.currentPlayerUid, gs?.phase]);

  // Confetti + win-streak recording (must run unconditionally — before the loading/setup early returns)
  const iWon = !!gs && gs.phase === 'gameOver'
    && (gs.scores?.[myUid] || []).reduce((s, x) => s + x, 0)
       === Math.min(...(gs.players || []).map(p => (gs.scores?.[p.uid] || []).reduce((s, x) => s + x, 0)));
  useWinConfetti(iWon);
  useEffect(() => { if (iWon) playWinSound(); }, [iWon]);
  useEffect(() => {
    if (!gs || gs.phase !== 'gameOver' || !myUid || recordedResultRef.current) return;
    recordedResultRef.current = true;
    const vsHuman = players.some(p => !p.isAI && p.uid !== myUid);
    recordGameResult(myUid, iWon, 'fivecrowns', iWon ? (vsHuman ? HUMAN_WIN_COINS : AI_WIN_COINS) : 0);
  }, [gs?.phase, myUid, iWon, players]);
  // Allow the result to be recorded again after a rematch starts a new game.
  useEffect(() => {
    if (gs && gs.phase !== 'gameOver') recordedResultRef.current = false;
  }, [gs?.phase]);

  // ── REMATCH ───────────────────────────────────────────────────────────────
  const handleRematch = useCallback(async () => {
    if (!gs || gs.phase !== 'gameOver' || !isHost) return;
    // Keep the same lineup: anyone replaced by AI mid-game returns as human,
    // and the original AI seat count/difficulty is preserved.
    const humanPlayersForRematch = players
      .filter(p => !p.isAI || p.wasHuman)
      // No photo is carried into the rematch room. It used to be copied here so
      // the new lobby could render it, and that copy — written by an ordinary
      // client — was one of the six ways an unmoderated image reached a screen.
      // Avatars look the photo up by uid now; see photoDirectory.js.
      .map(p => ({ uid: p.uid, name: p.name }));
    const aiPlayers = players.filter(p => p.isAI && !p.wasHuman);
    const difficulty = aiPlayers[0]?.difficulty || 'medium';
    const newGameState = buildInitialFCState(humanPlayersForRematch, {
      numAI: aiPlayers.length, difficulty, manualGrouping: gs.manualGrouping,
      gameMode: gs.gameMode || 'classic',
    });
    await commitMove('start a rematch', () => updateDoc(roomRef, { gameState: newGameState }));
  }, [gs, isHost, players, roomRef, commitMove]);

  // Scroll the active opponent's seat into the center of the AI zone so the
  // user can always see whose turn it is without having to scroll manually.
  useActiveSeatScroll(
    activeSeatRef,
    gs?.phase === 'playing' && gs?.currentPlayerUid && gs.currentPlayerUid !== myUid,
    [gs?.currentPlayerUid],
  );

  // ── DRAW FROM DECK ────────────────────────────────────────────────────────
  const handleDrawDeck = useCallback(async () => {
    if (!gs || !isMyTurn || gs.turnStep !== 'draw') return;
    const { deck, discard } = reshuffleIfNeeded(gs.deck, gs.discard);
    if (!deck.length) return;
    const newDeck = [...deck];
    const drawn = newDeck.pop();
    showDrawReveal(drawn, 'deck');
    playCardDrawSound();
    const newHand = [...myHand, { ...drawn, faceUp: true, justDrawn: true }];
    const ok = await commitMove('draw from the deck', () => updateDoc(roomRef, {
      lastActivityAt: Date.now(),
      gameState: { ...gs, deck: newDeck, discard, hands: { ...gs.hands, [myUid]: newHand }, turnStep: 'discard' }
    }));
    if (!ok) hideDrawReveal();
  }, [gs, isMyTurn, myHand, myUid, roomRef, showDrawReveal, hideDrawReveal, commitMove]);

  // ── TAKE FROM DISCARD ─────────────────────────────────────────────────────
  const handleTakeDiscard = useCallback(async () => {
    if (!gs || !isMyTurn || gs.turnStep !== 'draw' || !gs.discard.length) return;
    const discard = [...gs.discard];
    const taken = discard.pop();
    showDrawReveal(taken, 'discard');
    playCardDrawSound();
    const newHand = [...myHand, { ...taken, faceUp: true, justDrawn: true }];
    const ok = await commitMove('take the discard', () => updateDoc(roomRef, {
      lastActivityAt: Date.now(),
      gameState: { ...gs, discard, hands: { ...gs.hands, [myUid]: newHand }, turnStep: 'discard' }
    }));
    if (!ok) hideDrawReveal();
  }, [gs, isMyTurn, myHand, myUid, roomRef, showDrawReveal, hideDrawReveal, commitMove]);

  // ── DISCARD A CARD ────────────────────────────────────────────────────────
  const handleDiscardCard = useCallback(async (idx) => {
    if (!gs || !isMyTurn || gs.turnStep !== 'discard') return;
    const { justDrawn, ...discarded } = myHand[idx];
    const newHand = myHand.filter((_, i) => i !== idx).map(({ justDrawn, ...c }) => c);
    const discard = [...gs.discard, { ...discarded, faceUp: true }];
    playCardPlaceSound();
    const newGs = concludeTurnUid(
      { ...gs, hands: { ...gs.hands, [myUid]: newHand }, discard },
      myUid, players
    );
    await commitMove('discard a card', () => updateDoc(roomRef, { lastActivityAt: Date.now(), gameState: newGs }));
  }, [gs, isMyTurn, myHand, myUid, players, roomRef, commitMove]);

  // ── NEXT ROUND ────────────────────────────────────────────────────────────
  const handleNextRound = useCallback(async () => {
    if (!gs || gs.phase !== 'roundEnd') return;
    const scores = { ...gs.scores };
    for (const p of players) scores[p.uid] = [...(gs.scores[p.uid] || []), gs.roundScores[p.uid]];

    if (roundIndex >= totalRounds - 1) {
      await commitMove('end the game', () => updateDoc(roomRef,
        { lastActivityAt: Date.now(), gameState: { ...gs, scores, phase: 'gameOver' } }));
      return;
    }

    const newGs = dealNextFCRound({ ...gs, scores }, players);
    await commitMove('deal the next round', () => updateDoc(roomRef, { lastActivityAt: Date.now(), gameState: newGs }));
  }, [gs, players, roomRef, commitMove]);

  // ── LEAVE / END GAME ──────────────────────────────────────────────────────
  const handleLeaveGame = async () => {
    setShowLeaveModal(false);

    // Host quitting disbands the game for everyone.
    if (isHost) {
      await updateDoc(roomRef, { status: 'cancelled' }).catch(() => {});
      clearActiveGame(myUid);
      navigate('/home');
      return;
    }

    const updatedLeftMap = { ...(roomData?.leftPlayers || {}), [myUid]: true };
    const remainingHumans = (roomData?.players || []).filter(p => !updatedLeftMap[p.uid]);

    // Last human out — cancel the room.
    if (remainingHumans.length === 0) {
      await updateDoc(roomRef, { status: 'cancelled', [`leftPlayers.${myUid}`]: true }).catch(() => {});
      clearActiveGame(myUid);
      navigate('/home');
      return;
    }

    if (gs) {
      const newPlayers = (gs.players || []).map(p =>
        p.uid === myUid ? { ...p, isAI: true, difficulty: 'hard', wasHuman: true } : p
      );
      await updateDoc(roomRef, {
        [`leftPlayers.${myUid}`]: true,
        gameState: { ...gs, players: newPlayers },
      }).catch(() => {});
    }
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
        <div className="golf-header"><h2><LoadingDots label="Loading game" /></h2></div>
      </div>
    );
  }
  if (!gs || !gs.hands?.[myUid]) return null;

  // Order opponents starting with whoever plays after me, wrapping around —
  // so the seat order on screen matches the actual turn sequence.
  const myIdx = Math.max(0, players.findIndex(p => p.uid === myUid));
  const opponents = [...players.slice(myIdx + 1), ...players.slice(0, myIdx)];
  const getTotal = (uid) => (gs.scores[uid] || []).reduce((s, x) => s + x, 0);
  const myTotal = getTotal(myUid);
  const currentPlayer = players.find(p => p.uid === gs.currentPlayerUid);

  // Standings data for PlayerStandingsList — lowest score wins in Five Crowns
  const playerLabel = (p) => (p.uid === myUid ? 'You' : shortName(p.name));
  const roundScoreEntries = gs.phase === 'roundEnd' && gs.roundScores
    ? players.map(p => ({ key: p.uid, name: playerLabel(p), uid: p.uid, value: gs.roundScores[p.uid] ?? 0 }))
    : [];
  const runningTotalEntries = gs.phase === 'roundEnd' && gs.roundScores
    ? players.map(p => ({ key: p.uid, name: playerLabel(p), uid: p.uid, value: getTotal(p.uid) + (gs.roundScores[p.uid] ?? 0) }))
    : [];
  const finalStandingEntries = gs.phase === 'gameOver'
    ? players.map(p => ({ key: p.uid, name: playerLabel(p), uid: p.uid, value: getTotal(p.uid) }))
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
      if (gs.turnStep === 'discard') return 'Double-tap a card to discard';
    }
    return currentPlayer?.isAI
      ? `${shortName(currentPlayer.name)} is thinking...`
      : `${shortName(currentPlayer?.name ?? 'Player')}'s turn...`;
  })();

  const opponentSizeClass = opponents.length >= 2 ? 'fc-hand-sm' : '';
  const MAX_OPPONENT_CARDS = 5;
  const myRevealed = gs.revealedUids?.[myUid];
  const myRevealedScore = gs.revealedScores?.[myUid];

  // ── RENDER ────────────────────────────────────────────────────────────────
  return (
    <div className="golf-game-screen fc-scope">

      {toast && <div className="golf-toast">{toast.msg}</div>}
      {alertBanner && (
        <div className="golf-alert-banner" key={alertBanner.id}>
          {alertBanner.msg.split('\n').map((line, i) => (
            <div key={i} style={i > 0 ? { fontSize: '0.85rem', opacity: 0.8, marginTop: 4 } : undefined}>{line}</div>
          ))}
        </div>
      )}

      {amReplacedByAI && <ReconnectOverlay onReconnect={handleReconnect} />}

      {/* ── HEADER ── */}
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn"
          onClick={() => {
            if (gs.phase === 'gameOver') { clearActiveGame(myUid); navigate('/home'); }
            else setShowLeaveModal(true);
          }}>
          &#8592;
        </button>
        <h2>Five Crowns</h2>
        <span style={{ marginLeft: 'auto', marginRight: 10 }}>
          <RulesButton title="How to Play Five Crowns" tutorial={FiveCrownsTutorial} gameKey="fivecrowns"><FiveCrownsRules /></RulesButton>
        </span>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '0.82rem', color: 'rgba(255,255,255,0.5)' }}>
            Round {roundIndex + 1}/{totalRounds}
          </div>
          <div style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.35)' }}>
            Code: {roomId}
          </div>
        </div>
      </div>

      <div className="golf-table-body">

        {/* ── AFK COUNTDOWN BANNER ── */}
        {afkShowCountdown && afkUid && (() => {
          const afkPlayer = players.find(p => p.uid === afkUid);
          const label = afkUid === myUid ? 'You are' : `${shortName(afkPlayer?.name ?? 'Player')} is`;
          return (
            <div className="afk-banner">
              {label} taking a while… AI takes over in {afkSecondsLeft}s
            </div>
          );
        })()}

        {/* ── SCORE STRIP — running totals only ── */}
        <div className="golf-table-scoreline">
          <span>You: <strong style={{ color: 'var(--fc-accent-bright)' }}>{myTotal}</strong></span>
          {opponents.map(p => (
            <span key={p.uid}>{shortName(p.name)}: <strong style={{ color: 'var(--fc-accent-bright)' }}>{getTotal(p.uid)}</strong></span>
          ))}
        </div>

        {/* ── OPPONENTS ── */}
        <div className="golf-ai-zone" ref={opponentZoneRef}>
          {opponents.map(p => {
            const isThinking = gs.currentPlayerUid === p.uid;
            const pHand = gs.hands[p.uid] || [];
            const isRevealed = gs.revealedUids?.[p.uid];
            const revealedScore = gs.revealedScores?.[p.uid];
            const isExpanded = expandedOpponent === p.uid;
            // Show actual face-up cards only after player is revealed
            const fullHand = isRevealed ? pHand : pHand.map(c => ({ ...c, faceUp: false }));
            const displayHand = isExpanded ? fullHand : fullHand.slice(0, MAX_OPPONENT_CARDS);
            const hiddenCount = fullHand.length - displayHand.length;
            return (
              <div
                key={p.uid}
                ref={isThinking ? activeSeatRef : null}
                className={`golf-ai-seat${isThinking ? ' active-seat' : ''}`}
                onClick={() => setExpandedOpponent(prev => (prev === p.uid ? null : p.uid))}
                style={{ cursor: 'pointer' }}
              >
                <div className="golf-ai-seat-label">
                  <PlayerAvatar
                    name={p.name}
                    uid={p.uid}
                    emoji={p.isAI ? aiAvatarEmoji(p.uid) : undefined}
                    className="golf-seat-avatar"
                  />
                  {shortName(p.name)}
                  {p.isAI && <span style={{ fontSize: '0.65rem', opacity: 0.5, marginLeft: 2 }}>AI</span>}
                  {isThinking && <span className="golf-thinking-dot" />}
                  {isRevealed ? (
                    <span style={{ color: 'var(--fc-accent-bright)', fontSize: '0.75rem', fontWeight: 700 }}>
                      {revealedScore}pt
                    </span>
                  ) : (
                    <span style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.3)' }}>
                      {handSize(gs.round)}cd
                    </span>
                  )}
                </div>
                <HandRow cards={displayHand} sizeClass={opponentSizeClass} onCardClick={() => {}} cardBack={cardBack} />
                {hiddenCount > 0 && (
                  <div style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.3)', textAlign: 'center' }}>
                    +{hiddenCount} more
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* ── CENTER FELT ── */}
        <div className="golf-felt">
          <div className="fc-wild-info" style={{ marginBottom: 6 }}>
            <span className="fc-wild-highlight">{wr}s</span> are wild this round
          </div>
          <div className="golf-felt-piles">
            <DeckPile
              count={gs.deck.length}
              clickable={deckClickable}
              onClick={handleDrawDeck}
              overlay={revealCard?.source === 'deck' ? <DrawRevealOverlay card={revealCard.card} /> : null}
              cardBack={cardBack}
            />
            <DiscardPile
              topCard={discardTop}
              clickable={discardClickable}
              onClick={discardClickable ? handleTakeDiscard : undefined}
              overlay={revealCard?.source === 'discard' ? <DrawRevealOverlay card={revealCard.card} /> : null}
            />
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
              <span className="golf-your-turn-badge">Double-tap a card to discard</span>
            )}
            {isMyTurn && gs.phase === 'playing' && !amReplacedByAI && gs.turnStep === 'draw' && (
              <span className="golf-your-turn-badge">Your turn</span>
            )}
            {/* Show your score only after you've gone out or finished your final turn */}
            {myRevealed ? (
              <span style={{ color: 'var(--fc-accent-bright)', fontSize: '0.8rem', fontWeight: 700 }}>
                {myRevealedScore}pt
              </span>
            ) : !gs?.manualGrouping ? (
              <span style={{ color: 'var(--ink-dim)', fontSize: '0.74rem', fontWeight: 600 }}>
                Sitting at: {fcHandScore(myHand, gs.round)}pt
              </span>
            ) : null}
          </div>
          {isMyTurn && gs.phase === 'playing' && !amReplacedByAI && gs.turnStep === 'discard'
            && !gs?.manualGrouping && canGoOutByDiscarding(myHand, gs.round) && (
            <div style={{ color: 'var(--fc-accent-bright)', fontSize: '0.8rem', fontWeight: 700, textAlign: 'center', marginBottom: 6 }}>
              You can go out this turn! 🎉
            </div>
          )}
          <HandRow
            cards={myHand}
            selectableIndices={mySelectableIndices}
            onCardClick={handleDiscardCard}
            sizeClass="fc-hand-lg"
            round={gs.round}
            manualGrouping={!!gs?.manualGrouping && !myRevealed}
            cardBack={cardBack}
          />
        </div>

      </div>

      {/* ── ROUND END MODAL ── */}
      {gs.phase === 'roundEnd' && gs.roundScores && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Round {gs.round} Complete</h3>
            <div style={{ fontSize: '0.8rem', color: 'var(--fc-accent-bright)', textAlign: 'center', marginBottom: 12 }}>
              Wild was: {wr}s · {handSize(gs.round)} cards
            </div>
            <PlayerStandingsList players={roundScoreEntries} highlightBest />
            <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '10px 0' }} />
            <div className="golf-score-row bold"><span>Running Total</span></div>
            <PlayerStandingsList players={runningTotalEntries} />
            {isHost ? (
              <button className="golf-modal-btn" onClick={handleNextRound}>
                {roundIndex >= totalRounds - 1 ? 'See Final Results' : `Start Round ${roundIndex + 2}`}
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
            {iWon && (
              <div className="golf-coins-earned">
                <Coin /> You won <strong>+{players.some(p => !p.isAI && p.uid !== myUid) ? HUMAN_WIN_COINS : AI_WIN_COINS} coins</strong> for the victory!
              </div>
            )}
            <div className="golf-section-label">Final Standings</div>
            <div style={{ marginBottom: 16 }}>
              <PlayerStandingsList players={finalStandingEntries} showRank highlightBest />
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
            {isHost ? (
              <button className="golf-btn primary" style={{ width: '100%', marginTop: 8 }} onClick={handleRematch}>
                Rematch
              </button>
            ) : (
              <div className="golf-section-label" style={{ textAlign: 'center', marginTop: 8 }}>
                Waiting for host to start a rematch…
              </div>
            )}
            <button className="golf-btn" style={{ width: '100%', marginTop: 8 }} onClick={() => { clearActiveGame(myUid); navigate('/home'); }}>
              Back to Home
            </button>
          </div>
        </div>
      )}

      {/* ── LEAVE MODAL ── */}
      {showLeaveModal && (
        <ConfirmModal
          title="Leave Game?"
          message={isHost ? 'You created this game. Leaving will end it for everyone.' : 'What would you like to do?'}
          actions={[
            { label: 'Stay in Game', className: 'golf-modal-btn', onClick: () => setShowLeaveModal(false) },
            {
              label: isHost ? 'End Game for Everyone' : 'Leave — AI takes your spot',
              className: isHost ? 'golf-btn danger' : 'golf-btn',
              onClick: handleLeaveGame,
            },
          ]}
        />
      )}

      <RoomChat roomCollection="fivecrownRooms" roomId={roomId} />
    </div>
  );
}
