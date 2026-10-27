import { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { doc, onSnapshot, updateDoc, runTransaction, deleteField } from 'firebase/firestore';
import { db, auth } from '../../../firebase';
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
import ReconnectOverlay from '../../../components/game/ReconnectOverlay';
import DrawRevealOverlay from '../../../components/game/DrawRevealOverlay';
import LoadingDots from '../../../components/LoadingDots';
import RulesButton from '../../../components/RulesButton';
import GolfTutorial from './GolfTutorial';
import { GolfRules } from './GolfHowToPlay';
import {
  isHandComplete, createShuffledDeck,
  liveHandScore, computeAIMove, reshuffleIfNeeded,
  concludeTurnUid,
  buildInitialMultiplayerState, autoFlipPlayerCards,
} from './utils/gameLogic';
import './css/Golf.css';
import PlayingCard from '../../../components/PlayingCard';
import CardGrid from '../../../components/CardGrid';
import { DeckPile, DiscardPile } from '../../../components/FeltPiles';
import PlayerStandingsList from '../../../components/PlayerStandingsList';
import ConfirmModal from '../../../components/ConfirmModal';
import RoomChat from '../../../components/RoomChat';
import PlayerAvatar from '../../../components/PlayerAvatar';
import { aiAvatarEmoji } from '../../../utils/aiAvatars';
import { shortName } from '../../../utils/format';
import { playGoingOutSound, playRoundStartSound, playRoundEndSound, playWinSound, playCardDrawSound, playCardPlaceSound, playOtherTurnSound } from '../../../utils/sound';

import Coin from '../../../components/Coin';
const DRAW_REVEAL_MS = 1400;
const SETUP_FLIP_MS = 45000;
const PRESENCE_STALE_MS = 20000;

// ── MAIN COMPONENT ────────────────────────────────────────────────────────────

export default function GolfMultiplayerGame() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const [roomData, setRoomData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [toast, setToast] = useState(null); // { msg, id } — minor notifications
  const [alertBanner, setAlertBanner] = useState(null); // { msg, id } — prominent center banner
  const [revealCard, setRevealCard] = useState(null); // { card, source: 'deck' | 'discard' }
  const activeSeatRef = useRef(null);
  const roomDataRef = useRef(null);
  const gsRef = useRef(null);
  const prevPlayersRef = useRef(null);
  const prevHostUidRef = useRef(null);
  const prevLastRoundRef = useRef(false);
  const prevRoundRef = useRef(null);
  const recordedResultRef = useRef(false);
  const revealTimeoutRef = useRef(null);

  // ── DRAW-CARD REVEAL ──────────────────────────────────────────────────────
  useEffect(() => () => clearTimeout(revealTimeoutRef.current), []);
  const showDrawReveal = useCallback((card, source) => {
    clearTimeout(revealTimeoutRef.current);
    setRevealCard({ card, source });
    revealTimeoutRef.current = setTimeout(() => setRevealCard(null), DRAW_REVEAL_MS);
  }, []);
  /** Take the reveal back down. The card is shown the instant the pile is
   *  tapped, before the write that actually draws it — so a refused draw
   *  leaves a card the player was shown and never got, sitting over a board
   *  that is about to snap back to somebody else's turn. */
  const hideDrawReveal = useCallback(() => {
    clearTimeout(revealTimeoutRef.current);
    setRevealCard(null);
  }, []);

  /**
   * Every write to this room that a player is waiting on goes through here.
   *
   * Before this, each handler was a bare `await updateDoc(...)` hanging off an
   * onClick, so a refusal reached window.onunhandledrejection as "Missing or
   * insufficient permissions." with no frame of this app in the stack and
   * nothing at all on screen — see moveWrite.js for the report that came in,
   * and for why a move is legitimately refused (the AFK takeover racing the
   * tap).
   *
   * Declared up here, above the first caller, because the auto-flip below is
   * one of them.
   */
  const commitMove = useCallback((action, write) => sendMove({
    game: 'golf', action, write,
    onFail: (msg) => setToast({ msg, id: Date.now() }),
  }), []);

  const user = auth.currentUser;
  const myUid = user?.uid;
  const [cardBack, setCardBack] = useState(undefined);
  useEffect(() => { fetchEquipped(myUid).then(eq => setCardBack(eq.cardBack || undefined)); }, [myUid]);

  // Track this game as the user's active in-progress game, so the Home
  // screen can offer to rejoin it if they close the app — or hit "Leave"
  // and have AI take over — before the game finishes.
  useEffect(() => {
    if (!roomId || !myUid) return;
    setActiveGame(myUid, { game: 'golf', roomCode: roomId, status: 'playing' });
  }, [roomId, myUid]);

  // ── FIRESTORE LISTENER ────────────────────────────────────────────────────
  useEffect(() => {
    if (!roomId) return;
    const unsub = onSnapshot(doc(db, 'golfRooms', roomId), snap => {
      if (!snap.exists()) { navigate('/home'); return; }
      const data = snap.data();
      if (data.status === 'cancelled') {
        if (data.cancelReason === 'allAI') {
          sessionStorage.setItem('homeToast', 'Everyone left — the game ended.');
        } else if (data.hostUid !== myUid) {
          sessionStorage.setItem('homeToast', 'The host ended the game.');
        }
        navigate('/home');
        return;
      }
      // Keep refs fresh synchronously before the re-render
      roomDataRef.current = data;
      gsRef.current = data.gameState;
      setRoomData(data);
      setLoading(false);
    });
    return unsub;
  }, [roomId, navigate, myUid]);

  const roomRef = doc(db, 'golfRooms', roomId);
  const gs = roomData?.gameState;
  const players = gs?.players || roomData?.players || [];
  const myPlayerEntry = players.find(p => p.uid === myUid);
  const amReplacedByAI = myPlayerEntry?.isAI === true && myPlayerEntry?.wasHuman === true;
  const isMyTurn = gs?.currentPlayerUid === myUid;
  const myHand = gs?.hands?.[myUid] || [];
  const discardTop = gs?.discard?.[gs.discard.length - 1];
  const totalRounds = gs?.totalRounds || 3;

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

  // ── ALERT BANNER AUTO-DISMISS ─────────────────────────────────────────────
  useEffect(() => {
    if (!alertBanner) return;
    const t = setTimeout(() => setAlertBanner(null), 2800);
    return () => clearTimeout(t);
  }, [alertBanner?.id]);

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

  // ── SETUP AUTO-FLIP / AI TAKEOVER (45s) ────────────────────────────────────
  // If a player hasn't peeked at their 2 starting cards within 45 seconds of
  // the round starting, flip random face-down cards for them and hand their
  // seat over to AI so the game isn't stuck waiting.
  // THROUGH commitMove, because the two call sites below both `.catch(() => {})`
  // it, which is where a refused auto-flip used to disappear: a non-host may
  // only write their OWN cards here, so when this is refused their starting
  // cards silently never turn over and the host waits on a peek that is never
  // coming. The toast reads oddly on the host's sweep of somebody else's seat
  // and the host is never refused, so that case cannot arise.
  const runSetupAutoFlip = useCallback(async (targetUid) => {
    await commitMove('flip the starting cards', () => runTransaction(db, async (t) => {
      const snap = await t.get(roomRef);
      const roomDoc = snap.data();
      const cur = roomDoc.gameState;
      if (cur.phase !== 'setup') return;
      if ((cur.setupFlips?.[targetUid] || 0) >= 2) return;
      const flippedGs = autoFlipPlayerCards(cur, targetUid);
      const curPlayers = cur.players || players;
      // Only convert to AI if the player has truly gone stale (no presence heartbeat).
      // If they're still connected but just slow, flip their cards and let them keep playing.
      const lastPresence = roomDoc.presence?.[targetUid] || 0;
      const isStale = Date.now() - lastPresence > PRESENCE_STALE_MS;
      const newPlayers = curPlayers.map(p =>
        p.uid === targetUid && !p.isAI && isStale
          ? { ...p, isAI: true, difficulty: 'hard', wasHuman: true }
          : p
      );
      const newGs = { ...flippedGs, players: newPlayers };
      const allDone = curPlayers.every(p => (newGs.setupFlips[p.uid] || 0) >= 2);
      // THE HOST MOVES THE PHASE ON, nobody else. A non-host's setup write is
      // allowed by the rules only for their own cards (face up, never
      // re-dealt) and their own seat; a phase change in it is refused, so a
      // non-host leaves the phase alone and the host's effect below advances
      // it the moment every peek is in.
      const host = roomDataRef.current?.hostUid === myUid;
      t.update(roomRef, { gameState: { ...newGs, phase: allDone && host ? 'playing' : cur.phase } });
    }));
  }, [roomRef, players, myUid, commitMove]);

  // The host advances setup -> playing once every seat has peeked. This used
  // to be written by whoever made the last peek, which the rules no longer
  // let a non-host do (see runSetupAutoFlip).
  useEffect(() => {
    if (!isHost || gs?.phase !== 'setup') return;
    // gameState.players is set by the deal that starts setup, so there is no
    // fallback to the lobby roster here - and none wanted, because the lobby
    // roster is a `||` expression the lint gate refuses as an effect dep.
    const seats = gs.players || [];
    const all = seats.length > 0 && seats.every(p => (gs.setupFlips?.[p.uid] || 0) >= 2);
    if (all) updateDoc(roomRef, { 'gameState.phase': 'playing' }).catch(() => {});
  }, [isHost, gs?.phase, gs?.setupFlips, gs?.players, roomRef]);

  useEffect(() => {
    if (!gs || gs.phase !== 'setup' || !gs.setupStartedAt) return;
    if ((gs.setupFlips?.[myUid] || 0) >= 2) return;
    const remaining = SETUP_FLIP_MS - (Date.now() - gs.setupStartedAt);
    const t = setTimeout(() => { runSetupAutoFlip(myUid).catch(() => {}); }, Math.max(0, remaining));
    return () => clearTimeout(t);
  }, [gs?.phase, gs?.setupStartedAt, gs?.setupFlips, myUid, runSetupAutoFlip]);

  // Host-side safety net: sweep any player (AFK or disconnected) who still
  // hasn't completed their setup peek 45s after the round started.
  useEffect(() => {
    if (!isHost) return;
    const id = setInterval(() => {
      const currentGs = gsRef.current;
      if (!currentGs || currentGs.phase !== 'setup' || !currentGs.setupStartedAt) return;
      if (Date.now() - currentGs.setupStartedAt <= SETUP_FLIP_MS) return;
      const need = (currentGs.players || []).find(p => (currentGs.setupFlips?.[p.uid] || 0) < 2);
      if (need) runSetupAutoFlip(need.uid).catch(() => {});
    }, 5000);
    return () => clearInterval(id);
  }, [isHost, runSetupAutoFlip]);

  // ── AFK TAKEOVER (host only — fires when a present player stalls on their turn)
  const handleAFKTakeover = useCallback(async (uid) => {
    const currentGs = gsRef.current;
    if (!currentGs) return;
    const newPlayers = (currentGs.players || []).map(p =>
      p.uid === uid ? { ...p, isAI: true, difficulty: 'hard', wasHuman: true } : p
    );
    await updateDoc(doc(db, 'golfRooms', roomId), {
      gameState: { ...currentGs, players: newPlayers },
    }).catch(() => {});
  }, [roomId]);

  const { showCountdown: afkShowCountdown, secondsLeft: afkSecondsLeft, afkUid } = useAFKCountdown({
    currentUid: gs?.currentPlayerUid,
    players,
    isHost,
    onTakeover: handleAFKTakeover,
  });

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

  // ── "PLAYER KNOCKED" NOTIFICATION ─────────────────────────────────────────
  useEffect(() => {
    if (!gs) return;
    if (gs.lastRound && !prevLastRoundRef.current) {
      const knocker = (gs.players || []).find(p => p.uid === gs.lastRoundInitiatorUid);
      if (knocker) {
        const label = knocker.uid === myUid ? 'You' : shortName(knocker.name);
        setAlertBanner({ msg: `${label} knocked!\nFinal turn for everyone`, id: Date.now() });
        playGoingOutSound();
      }
    }
    prevLastRoundRef.current = !!gs.lastRound;
  }, [gs?.lastRound, gs?.lastRoundInitiatorUid]);

  // ── ROUND TRANSITION SOUNDS ────────────────────────────────────────────────
  useEffect(() => {
    if (!gs?.round) return;
    if (prevRoundRef.current !== null && gs.round !== prevRoundRef.current) {
      playRoundStartSound();
      if (gs.round === totalRounds && totalRounds > 1) {
        setAlertBanner({ msg: 'Final Hole!\nMake it count', id: Date.now() });
      }
    }
    prevRoundRef.current = gs.round;
  }, [gs?.round, totalRounds]);

  useEffect(() => {
    if (gs?.phase === 'roundEnd') playRoundEndSound();
  }, [gs?.phase]);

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
    const newGs = concludeTurnUid(
      { ...gs, hands, deck, discard, drawnCard: null, drawnFrom: null },
      gs.currentPlayerUid, players, complete
    );
    // RETRIED, because this is the AI's turn and the host is the only one who
    // can commit it. A dropped write here does not lose a move, it STOPS the
    // game: the AI never plays, and everybody waits on a turn that will never
    // end, looking at a screen with nothing visibly wrong.
    await commitWithRetry(
      () => updateDoc(roomRef, { gameState: newGs }),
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

  // Short haptic pulse when it becomes this player's turn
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
    recordGameResult(myUid, iWon, 'golf', iWon ? (vsHuman ? HUMAN_WIN_COINS : AI_WIN_COINS) : 0);
  }, [gs?.phase, myUid, iWon, players]);
  // Allow the result to be recorded again after a rematch starts a new game.
  useEffect(() => {
    if (gs && gs.phase !== 'gameOver') recordedResultRef.current = false;
  }, [gs?.phase]);

  // ── REMATCH ───────────────────────────────────────────────────────────────
  const handleRematch = useCallback(async () => {
    if (!gs || gs.phase !== 'gameOver' || !isHost) return;
    // Keep the same lineup: anyone replaced by AI mid-game returns as human,
    // and the original AI seat count is preserved.
    const humanPlayersForRematch = players
      .filter(p => !p.isAI || p.wasHuman)
      // No photo is carried into the rematch room — see the same note in
      // FiveCrownsMultiplayerGame. Avatars resolve by uid now.
      .map(p => ({ uid: p.uid, name: p.name }));
    const numAIForRematch = players.filter(p => p.isAI && !p.wasHuman).length;
    const newGameState = buildInitialMultiplayerState(humanPlayersForRematch, {
      numAI: numAIForRematch, difficulty: gs.difficulty, totalRounds,
    });
    await commitMove('start a rematch', () => updateDoc(roomRef, { gameState: newGameState }));
  }, [gs, isHost, players, roomRef, totalRounds, commitMove]);

  // Scroll the active opponent's seat into the center of the AI zone so the
  // user can always see whose turn it is without having to scroll manually.
  useActiveSeatScroll(
    activeSeatRef,
    gs?.phase === 'playing' && gs?.currentPlayerUid && gs.currentPlayerUid !== myUid,
    [gs?.currentPlayerUid],
  );

  // Host transitions roundReveal → roundEnd after cards are visible
  useRoundRevealTransition(
    isHost && gs?.phase === 'roundReveal',
    () => { updateDoc(roomRef, { gameState: { ...gs, phase: 'roundEnd' } }).catch(() => {}); },
  );

  // ── SETUP FLIP ────────────────────────────────────────────────────────────
  const handleSetupFlip = useCallback(async (idx) => {
    if (!gs || gs.phase !== 'setup') return;
    if ((gs.setupFlips?.[myUid] || 0) >= 2) return;
    if (gs.hands[myUid][idx].faceUp) return;

    await commitMove('setup flip', () => runTransaction(db, async (t) => {
      const snap = await t.get(roomRef);
      const cur = snap.data().gameState;
      // Guard inside transaction: abort silently if already flipped or limit reached
      if ((cur.setupFlips?.[myUid] || 0) >= 2 || cur.hands[myUid][idx].faceUp) return;
      const curPlayers = cur.players || players;
      const newHand = cur.hands[myUid].map((c, i) => i === idx ? { ...c, faceUp: true } : c);
      const myFlips = (cur.setupFlips?.[myUid] || 0) + 1;
      const newFlips = { ...cur.setupFlips, [myUid]: myFlips };
      const allDone = curPlayers.every(p => (newFlips[p.uid] || 0) >= 2);
      // Phase: the host's to move (see runSetupAutoFlip and the effect after it).
      t.update(roomRef, {
        gameState: {
          ...cur,
          hands: { ...cur.hands, [myUid]: newHand },
          setupFlips: newFlips,
          phase: allDone && isHost ? 'playing' : cur.phase,
        },
      });
    }));
  }, [gs, myUid, players, roomRef, isHost, commitMove]);

  // ── DRAW FROM DECK ────────────────────────────────────────────────────────
  const handleDrawDeck = useCallback(async () => {
    if (!gs || !isMyTurn || gs.turnStep !== 'draw') return;
    const { deck, discard } = reshuffleIfNeeded(gs.deck, gs.discard);
    if (!deck.length) return;
    const newDeck = [...deck];
    const drawnCard = newDeck.pop();
    showDrawReveal(drawnCard, 'deck');
    playCardDrawSound();
    const ok = await commitMove('draw from the deck', () => updateDoc(roomRef,
      { gameState: { ...gs, deck: newDeck, discard, drawnCard, drawnFrom: 'deck', turnStep: 'held' } }));
    if (!ok) hideDrawReveal();
  }, [gs, isMyTurn, roomRef, showDrawReveal, hideDrawReveal, commitMove]);

  // ── TAKE FROM DISCARD ─────────────────────────────────────────────────────
  const handleTakeDiscard = useCallback(async () => {
    if (!gs || !isMyTurn || gs.turnStep !== 'draw' || !gs.discard.length) return;
    const discard = [...gs.discard];
    const drawnCard = discard.pop();
    showDrawReveal(drawnCard, 'discard');
    playCardDrawSound();
    const ok = await commitMove('take the discard', () => updateDoc(roomRef,
      { gameState: { ...gs, discard, drawnCard, drawnFrom: 'discard', turnStep: 'held' } }));
    if (!ok) hideDrawReveal();
  }, [gs, isMyTurn, roomRef, showDrawReveal, hideDrawReveal, commitMove]);

  // ── SWAP HELD CARD ────────────────────────────────────────────────────────
  const handleSwapCard = useCallback(async (idx) => {
    if (!gs || !isMyTurn || gs.turnStep !== 'held') return;
    const newHand = gs.hands[myUid].map((c, i) => i === idx ? { ...gs.drawnCard, faceUp: true } : c);
    const oldCard = gs.hands[myUid][idx];
    const discard = [...gs.discard, { ...oldCard, faceUp: true }];
    playCardPlaceSound();
    const newGs = concludeTurnUid(
      { ...gs, hands: { ...gs.hands, [myUid]: newHand }, discard, drawnCard: null, drawnFrom: null },
      myUid, players, isHandComplete(newHand)
    );
    await commitMove('swap a card', () => updateDoc(roomRef, { gameState: newGs }));
  }, [gs, isMyTurn, myUid, players, roomRef, commitMove]);

  // ── DISCARD HELD ──────────────────────────────────────────────────────────
  const handleDiscardHeld = useCallback(async () => {
    if (!gs || !isMyTurn || gs.turnStep !== 'held' || gs.drawnFrom !== 'deck') return;
    const discard = [...gs.discard, { ...gs.drawnCard, faceUp: true }];
    playCardPlaceSound();
    const newGs = concludeTurnUid({ ...gs, discard, drawnCard: null, drawnFrom: null }, myUid, players, false);
    await commitMove('discard the held card', () => updateDoc(roomRef, { gameState: newGs }));
  }, [gs, isMyTurn, myUid, players, roomRef, commitMove]);

  // ── NEXT ROUND ────────────────────────────────────────────────────────────
  const handleNextRound = useCallback(async () => {
    if (!gs || gs.phase !== 'roundEnd') return;
    const scores = { ...gs.scores };
    for (const p of players) scores[p.uid] = [...(gs.scores[p.uid] || []), gs.roundScores[p.uid]];

    if (gs.round >= totalRounds) {
      await commitMove('end the game', () => updateDoc(roomRef, { gameState: { ...gs, scores, phase: 'gameOver' } }));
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

    await commitMove('deal the next round', () => updateDoc(roomRef, {
      gameState: {
        ...gs,
        round: gs.round + 1, phase: 'setup', setupStartedAt: Date.now(),
        deck, discard: [firstDiscard], hands, setupFlips,
        currentPlayerUid: nextStartUid,
        startingPlayerUid: nextStartUid,
        turnStep: 'draw', drawnCard: null, drawnFrom: null,
        lastRound: false, lastRoundInitiatorUid: null, finalTurnsLeft: 0,
        scores, roundScores: null,
      },
    }));
  }, [gs, players, roomRef, totalRounds, commitMove]);

  // ── LEAVE / END GAME HANDLERS ─────────────────────────────────────────────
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
      <div className="golf-container">
        <div className="golf-header"><h2><LoadingDots label="Loading game" /></h2></div>
      </div>
    );
  }
  if (!gs || !gs.hands?.[myUid]) return null;


  const mySetupFlips = gs.setupFlips?.[myUid] || 0;
  const myTurnStep = gs.turnStep;
  const isSetup = gs.phase === 'setup';
  // Order opponents starting with whoever plays after me, wrapping around —
  // so the seat order on screen matches the actual turn sequence.
  const myIdx = Math.max(0, players.findIndex(p => p.uid === myUid));
  const opponents = [...players.slice(myIdx + 1), ...players.slice(0, myIdx)];
  const getTotal = (uid) => (gs.scores[uid] || []).reduce((s, x) => s + x, 0);
  const myTotal = getTotal(myUid);
  const currentPlayer = players.find(p => p.uid === gs.currentPlayerUid);

  // Standings data for PlayerStandingsList — lowest score wins in Golf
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

  // 2+ opponents: small cards so all seats fit in the scrollable row.
  // Exactly 1 opponent: medium — the full-size grid makes that lone seat
  // tall enough to overlap/clip against the felt area below it.
  const gridSizeClass = opponents.length >= 2 ? 'golf-grid-sm' : opponents.length === 1 ? 'golf-grid-md' : '';
  const zoneClass = 'golf-ai-zone';

  // ── RENDER ────────────────────────────────────────────────────────────────
  return (
    <div className="golf-game-screen">

      {/* ── TOAST NOTIFICATION ── */}
      {toast && <div className="golf-toast">{toast.msg}</div>}
      {alertBanner && (
        <div className="golf-alert-banner">
          {alertBanner.msg.split('\n').map((line, i) => <div key={i}>{line}</div>)}
        </div>
      )}

      {/* ── RECONNECT OVERLAY (centered when AI has taken over your spot) ── */}
      {amReplacedByAI && <ReconnectOverlay onReconnect={handleReconnect} />}

      {/* ── HEADER ── */}
      <div className="golf-header">
        <button aria-label="Back"
          className="golf-back-btn"
          onClick={() => {
            if (gs.phase === 'gameOver') { clearActiveGame(myUid); navigate('/home'); }
            else setShowLeaveModal(true);
          }}
        >
          &#8592;
        </button>
        <h2>Golf — Online</h2>
        <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
          <div style={{ fontSize: '0.82rem', color: 'rgba(255,255,255,0.5)' }}>Hole {gs.round}/{totalRounds}</div>
          <div style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.35)', letterSpacing: '0.05em' }}>Code: {roomId}</div>
        </div>
        <span style={{ marginLeft: 10 }}>
          <RulesButton title="How to Play Golf" tutorial={GolfTutorial} gameKey="golf"><GolfRules /></RulesButton>
        </span>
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
            // During setup everyone flips peek cards at once — no "current
            // turn" yet, so don't highlight the host as if play has started.
            const isThinking = !isSetup && gs.currentPlayerUid === p.uid;
            const pHand = gs.hands[p.uid] || [];
            return (
              <div
                key={p.uid}
                ref={isThinking ? activeSeatRef : null}
                className={`golf-ai-seat${isThinking ? ' active-seat' : ''}`}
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
                  <span style={{ color: 'var(--gold)' }}>{liveHandScore(pHand)}pt</span>
                </div>
                <CardGrid cards={pHand} sizeClass={gridSizeClass} cardBack={cardBack} />
              </div>
            );
          })}
        </div>

        {/* ── CENTER FELT ── */}
        <div className="golf-felt">
          <div className="golf-felt-piles">
            <DeckPile
              count={gs.deck.length}
              clickable={deckClickable}
              onClick={handleDrawDeck}
              overlay={revealCard?.source === 'deck' ? <DrawRevealOverlay card={revealCard.card} /> : null}
              cardBack={cardBack}
            />

            {!(isMyTurn && myTurnStep === 'held' && !amReplacedByAI) && (
              <DiscardPile
                topCard={discardTop}
                clickable={discardClickable}
                onClick={handleTakeDiscard}
                overlay={revealCard?.source === 'discard' ? <DrawRevealOverlay card={revealCard.card} /> : null}
              />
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
            <span style={{ color: 'var(--gold)' }}>{liveHandScore(myHand)}pt</span>
          </div>
          <CardGrid cards={myHand} selectableIndices={mySelectableIndices} onCardClick={handleGridClick} cardBack={cardBack} />
        </div>

      </div>{/* end table-body */}

      {/* ── ROUND END MODAL ── */}
      {gs.phase === 'roundEnd' && gs.roundScores && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Hole {gs.round} Complete</h3>
            <PlayerStandingsList players={roundScoreEntries} highlightBest />
            {gs.curtRule && (() => {
              const knocker = players.find(p => p.uid === gs.curtRule.uid);
              const label = gs.curtRule.uid === myUid ? 'You were' : `${shortName(knocker?.name)} was`;
              return (
                <div className="golf-curt-rule-note">
                  Curt Rule: {label} beaten by {gs.curtRule.count} player{gs.curtRule.count > 1 ? 's' : ''} (+{gs.curtRule.penalty})
                </div>
              );
            })()}
            <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '10px 0' }} />
            <div className="golf-score-row bold"><span>Running Total</span></div>
            <PlayerStandingsList players={runningTotalEntries} />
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

      {/* ── LEAVE GAME MODAL ── */}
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

      <RoomChat roomCollection="golfRooms" roomId={roomId} />
    </div>
  );
}
