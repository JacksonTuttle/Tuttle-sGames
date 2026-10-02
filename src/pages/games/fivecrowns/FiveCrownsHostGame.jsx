import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, getDoc, setDoc, onSnapshot, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../../../firebase';
import { generateRoomCode, buildInitialFCState, roundSequenceForMode } from './utils/gameLogic';
import LobbyPlayerList from '../../../components/LobbyPlayerList';
import { waitingLabel } from '../../../utils/social/lobbyReady';
import ShareCodeButton from '../../../components/ShareCodeButton';
import InviteFriendButton from '../../../components/InviteFriendButton';
import ConfirmModal from '../../../components/ConfirmModal';
import RoomChat from '../../../components/RoomChat';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { playLobbyPing } from '../../../utils/sound';
import '../golf/css/Golf.css';
import './css/FiveCrowns.css';

const AI_AVATAR_STYLE = { background: 'var(--fc-accent)', color: 'var(--ink)' };

const DIFFICULTY_DESC = {
  easy: 'Makes mistakes. Good for beginners.',
  medium: 'Plays smart most of the time.',
  hard: 'Near-optimal. Good luck.',
};

export default function FiveCrownsHostGame() {
  const navigate = useNavigate();

  const [numAI, setNumAI] = useState(0);
  const [difficulty, setDifficulty] = useState('medium');
  const [manualGrouping, setManualGrouping] = useState(false);
  const [gameMode, setGameMode] = useState('classic');
  const [phase, setPhase] = useState('setup');
  const [roomId, setRoomId] = useState(null);
  const [players, setPlayers] = useState([]);
  const [ready, setReady] = useState({});
  const [error, setError] = useState('');
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const gameStartedRef = useRef(false);

  const user = auth.currentUser;
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Host';

  useEffect(() => {
    if (!roomId) return;
    const roomRef = doc(db, 'fivecrownRooms', roomId);
    return () => {
      if (!gameStartedRef.current) {
        updateDoc(roomRef, { status: 'cancelled' }).catch(() => {});
      }
    };
  }, [roomId]);

  // Track this user's active lobby so friends can see and join
  useEffect(() => {
    if (!roomId || !user?.uid) return;
    setActiveGame(user.uid, { game: 'fivecrowns', roomCode: roomId, status: 'lobby' });
    return () => { clearActiveGame(user.uid); };
  }, [roomId, user?.uid]);

  // Gentle periodic ping while waiting in the lobby
  useEffect(() => {
    if (phase !== 'lobby') return;
    const id = setInterval(() => playLobbyPing(), 7000);
    return () => clearInterval(id);
  }, [phase]);

  useEffect(() => {
    if (!roomId) return;
    const unsub = onSnapshot(doc(db, 'fivecrownRooms', roomId), snap => {
      if (!snap.exists()) return;
      const data = snap.data();
      setPlayers(data.players || []);
      setReady(data.ready || {});
      if (data.status === 'playing') navigate(`/fivecrowns/game/${roomId}`);
    });
    return unsub;
  }, [roomId, navigate]);

  const handleCreateRoom = async () => {
    setError('');
    const code = generateRoomCode();
    try {
      await setDoc(doc(db, 'fivecrownRooms', code), {
        code,
        hostUid: user.uid,
        status: 'waiting',
        // No photo on the room entry — lobbies render <PlayerAvatar uid=…/>
        // and look the moderated one up. See joinRoom.
        players: [{ uid: user.uid, name: displayName }],
        ready: { [user.uid]: true },
        gameState: null,
        settings: { numAI, difficulty, manualGrouping, gameMode },
        maxHumanPlayers: 8 - numAI,
        createdAt: serverTimestamp(),
      });
      setRoomId(code);
      setPhase('lobby');
    } catch {
      setError('Failed to create room. Check your connection.');
    }
  };

  const handleStartGame = async () => {
    if (players.length < 2) return;
    setPhase('starting');
    try {
      const gameState = buildInitialFCState(players, { numAI, difficulty, manualGrouping, gameMode });
      gameStartedRef.current = true;
      await updateDoc(doc(db, 'fivecrownRooms', roomId), { status: 'playing', gameState });
    } catch {
      gameStartedRef.current = false;
      setError('Failed to start game. Try again.');
      setPhase('lobby');
    }
  };

  // Host removes an AI seat while waiting — frees the seat for another human
  const handleKickAI = async () => {
    if (!roomId || numAI <= 0) return;
    const next = numAI - 1;
    setNumAI(next);
    try {
      await updateDoc(doc(db, 'fivecrownRooms', roomId), {
        'settings.numAI': next,
        maxHumanPlayers: 8 - next,
      });
    } catch {
      // the AI count stays where it was and the host can tap again
    }
  };

  const handleKick = async (uid) => {
    if (!roomId) return;
    try {
      const roomRef = doc(db, 'fivecrownRooms', roomId);
      const snap = await getDoc(roomRef);
      if (snap.exists()) {
        const data = snap.data();
        const newPlayers = (data.players || []).filter(p => p.uid !== uid);
        const newReady = Object.fromEntries(Object.entries(data.ready || {}).filter(([k]) => k !== uid));
        await updateDoc(roomRef, { players: newPlayers, ready: newReady });
      }
      clearActiveGame(uid);
    } catch {
      // leaving is a local navigation; a failed tidy-up of the room must not
      // trap the player in it
    }
  };

  if (phase === 'setup') {
    return (
      <div className="golf-container fc-scope">
        <div className="golf-header">
          <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>Host Five Crowns</h2>
        </div>

        <div className="golf-setup">
          <div className="golf-setup-group">
            <label>AI Opponents (optional)</label>
            <div className="golf-option-row">
              {[0, 1, 2, 3, 4, 5, 6].map(n => (
                <button
                  key={n}
                  className={`golf-option-btn${numAI === n ? ' selected' : ''}`}
                  onClick={() => setNumAI(n)}
                >
                  {n === 0 ? 'None' : `${n} AI`}
                </button>
              ))}
            </div>
            <span className="golf-difficulty-desc">
              {numAI > 0
                ? `${numAI} AI bot${numAI > 1 ? 's' : ''} · up to ${8 - numAI} human${8 - numAI > 1 ? 's' : ''} total`
                : 'Up to 8 human players'}
            </span>
          </div>

          {numAI > 0 && (
            <div className="golf-setup-group">
              <label>AI Difficulty</label>
              <div className="golf-option-row">
                {['easy', 'medium', 'hard'].map(d => (
                  <button
                    key={d}
                    className={`golf-option-btn golf-difficulty-${d}${difficulty === d ? ' selected' : ''}`}
                    onClick={() => setDifficulty(d)}
                  >
                    {d.charAt(0).toUpperCase() + d.slice(1)}
                  </button>
                ))}
              </div>
              <span className="golf-difficulty-desc">{DIFFICULTY_DESC[difficulty]}</span>
            </div>
          )}

          <div className="golf-setup-group">
            <label>Hand Grouping</label>
            <div className="golf-option-row">
              <button
                className={`golf-option-btn${!manualGrouping ? ' selected' : ''}`}
                onClick={() => setManualGrouping(false)}
              >
                Auto
              </button>
              <button
                className={`golf-option-btn${manualGrouping ? ' selected' : ''}`}
                onClick={() => setManualGrouping(true)}
              >
                Manual
              </button>
            </div>
            <span className="golf-difficulty-desc">
              {manualGrouping
                ? 'Players can drag their cards to arrange their own groups and add dividers.'
                : 'Hands are grouped into runs and books automatically.'}
            </span>
          </div>

          <div className="golf-setup-group">
            <label>Game Length</label>
            <div className="golf-option-row">
              <button
                className={`golf-option-btn${gameMode === 'classic' ? ' selected' : ''}`}
                onClick={() => setGameMode('classic')}
              >
                Classic
              </button>
              <button
                className={`golf-option-btn${gameMode === 'speed' ? ' selected' : ''}`}
                onClick={() => setGameMode('speed')}
              >
                Speed
              </button>
            </div>
            <span className="golf-difficulty-desc">
              {gameMode === 'speed'
                ? '5 rounds — hands of 3, 6, 9, 11, 13 cards.'
                : '11 rounds — hands grow from 3 to 13 cards.'}
            </span>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.04)', borderRadius: 14, padding: '14px 16px', border: '1px solid rgba(255,255,255,0.08)', fontSize: '0.85rem', color: 'rgba(255,255,255,0.6)', lineHeight: 1.6 }}>
            <strong style={{ color: 'white' }}>Five Crowns</strong><br />
            {gameMode === 'speed'
              ? <>5 rounds · hand sizes 3, 6, 9, 11, 13<br /></>
              : <>11 rounds · 3–13 cards per round<br /></>}
            Wild rank changes each round · Lowest total score wins.
          </div>

          {error && <div className="golf-error">{error}</div>}

          <button className="golf-start-btn" onClick={handleCreateRoom}>
            Create Room
          </button>
        </div>
      </div>
    );
  }

  const totalPlayers = players.length + numAI;
  const nonHostPlayers = players.slice(1);
  const allNonHostReady = nonHostPlayers.length > 0 && nonHostPlayers.every(p => ready[p.uid]);
  const canStart = players.length >= 2 && allNonHostReady;
  const totalRounds = roundSequenceForMode(gameMode).length;

  return (
    <div className="golf-container fc-scope">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => setShowLeaveConfirm(true)}>&#8592;</button>
        <h2>Host Five Crowns</h2>
      </div>

      <div className="golf-lobby">
        {error && <div className="golf-error">{error}</div>}

        <div>
          <div className="golf-section-label">Room Code — share with friends</div>
          <div className="golf-room-code">{roomId}</div>
          <ShareCodeButton
            roomId={roomId}
            gameName="Five Crowns"
            shareText={`Join me for Five Crowns — room code ${roomId} — or just tap this link: ${window.location.origin}${window.location.pathname}#/join/fivecrowns/${roomId}`}
          />
        </div>

        <div>
          <div className="golf-section-label">
            Players ({totalPlayers}/8) &nbsp;·&nbsp; {totalRounds} Rounds
          </div>
          <LobbyPlayerList
            players={players}
            numAI={numAI}
            difficulty={difficulty}
            currentUid={user?.uid}
            showYou
            aiAvatarStyle={AI_AVATAR_STYLE}
            ready={ready}
            onKick={handleKick}
            onKickAI={handleKickAI}
          />
        </div>

        <InviteFriendButton game="fivecrowns" gameLabel="Five Crowns" roomCode={roomId} players={players} />

        {players.length < 2 && (
          <div className="golf-info">Waiting for at least 1 more player to join...</div>
        )}
        {players.length >= 2 && waitingLabel(nonHostPlayers, ready) && (
          <div className="golf-info">{waitingLabel(nonHostPlayers, ready)}</div>
        )}

        <button
          className="golf-btn primary"
          disabled={!canStart || phase === 'starting'}
          onClick={handleStartGame}
        >
          {phase === 'starting' ? 'Starting...' : `Start Game (${totalPlayers} players)`}
        </button>
      </div>

      {showLeaveConfirm && (
        <ConfirmModal
          title="Cancel Game"
          message="Leaving will cancel this room for everyone who joined. Continue?"
          actions={[
            { label: 'Leave', className: 'golf-btn danger', onClick: () => navigate('/home') },
            { label: 'Cancel', className: 'golf-btn', onClick: () => setShowLeaveConfirm(false) },
          ]}
        />
      )}

      <RoomChat roomCollection="fivecrownRooms" roomId={roomId} />
    </div>
  );
}
