import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, getDoc, setDoc, onSnapshot, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../../../firebase';
import { generateRoomCode, buildInitialMultiplayerState } from './utils/gameLogic';
import LobbyPlayerList from '../../../components/LobbyPlayerList';
import { waitingLabel, waitingOn, everyoneReady } from '../../../utils/social/lobbyReady';
import ReadyUpButton from '../../../components/ReadyUpButton';
import { useRoomReady } from '../../../hooks/useRoomReady';
import ShareCodeButton from '../../../components/ShareCodeButton';
import InviteFriendButton from '../../../components/InviteFriendButton';
import ConfirmModal from '../../../components/ConfirmModal';
import RoomChat from '../../../components/RoomChat';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { playLobbyPing } from '../../../utils/sound';
import './css/Golf.css';

const AI_AVATAR_STYLE = { background: 'var(--gold)', color: 'var(--felt-deep)' };
const AI_BADGE_STYLE = { background: 'rgba(212,175,106,0.15)', color: 'var(--gold)' };

const DIFFICULTY_DESC = {
  easy: 'Makes mistakes. Good for beginners.',
  medium: 'Plays smart most of the time.',
  hard: 'Near-optimal. Good luck.',
};

export default function GolfHostGame() {
  const navigate = useNavigate();

  // Setup options (chosen before creating the room)
  const [numAI, setNumAI] = useState(0);
  const [difficulty, setDifficulty] = useState('medium');
  const [totalRounds, setTotalRounds] = useState(3);

  // Room state
  const [phase, setPhase] = useState('setup'); // 'setup' | 'lobby' | 'starting'
  const [roomId, setRoomId] = useState(null);
  const [players, setPlayers] = useState([]);
  const [ready, setReady] = useState({});
  // Whether this device is holding a ready write the server has not
  // acknowledged. See useRoomReady — this is the difference between
  // "you are ready" and "your phone thinks so".
  const [readyPending, setReadyPending] = useState(false);
  const [error, setError] = useState('');
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const gameStartedRef = useRef(false);

  const user = auth.currentUser;
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Host';

  // Cancel room on unmount if game never started
  useEffect(() => {
    if (!roomId) return;
    const roomRef = doc(db, 'golfRooms', roomId);
    return () => {
      if (!gameStartedRef.current) {
        updateDoc(roomRef, { status: 'cancelled' }).catch(() => {});
      }
    };
  }, [roomId]);

  // Track this user's active lobby so friends can see and join
  useEffect(() => {
    if (!roomId || !user?.uid) return;
    setActiveGame(user.uid, { game: 'golf', roomCode: roomId, status: 'lobby' });
    return () => { clearActiveGame(user.uid); };
  }, [roomId, user?.uid]);

  // Gentle periodic ping while waiting in the lobby
  useEffect(() => {
    if (phase !== 'lobby') return;
    const id = setInterval(() => playLobbyPing(), 7000);
    return () => clearInterval(id);
  }, [phase]);

  // Listen for players joining and game start
  useEffect(() => {
    if (!roomId) return;
    const unsub = onSnapshot(doc(db, 'golfRooms', roomId), { includeMetadataChanges: true }, snap => {
      if (!snap.exists()) return;
      const data = snap.data();
      setPlayers(data.players || []);
      setReady(data.ready || {});
      setReadyPending(snap.metadata.hasPendingWrites);
      if (data.status === 'playing') navigate(`/golf/game/${roomId}`);
    });
    return unsub;
  }, [roomId, navigate]);

  const handleCreateRoom = async () => {
    setError('');
    const code = generateRoomCode();
    try {
      await setDoc(doc(db, 'golfRooms', code), {
        code,
        hostUid: user.uid,
        status: 'waiting',
        // No photo on the room entry — lobbies render <PlayerAvatar uid=…/>
        // and look the moderated one up. See joinRoom.
        players: [{ uid: user.uid, name: displayName }],
        // NOT born ready. The host taps the same button as everyone else -
        // see the note by handleToggleReady. Seeding this to true put the
        // host's own button in its pressed state before they had touched it.
        ready: {},
        gameState: null,
        settings: { numAI, difficulty, totalRounds },
        maxHumanPlayers: 8 - numAI,
        createdAt: serverTimestamp(),
      });
      setRoomId(code);
      setPhase('lobby');
    } catch {
      setError('Failed to create room. Check your connection.');
    }
  };

  /**
   * ── THE HOST READIES UP TOO ─────────────────────────────────────────────
   *
   * "For the racing, five crowns and golf there is no ready up system even
   * for the host." The room always carried a `ready` map and a joiner in the
   * waiting room always had a button; the host's readiness was implicit in
   * their pressing Start. That left the one person deciding when to go as the
   * only face in the room whose state nobody could read - and it is not how
   * Word Hunt, the lobby the owner keeps pointing at, has ever worked.
   *
   * The host writes their own key like anybody else, and no rule change was
   * needed for it: the host may write anything to their own room (see
   * cardRoomWriteOk / raceRoomWriteOk in firestore.rules), and every other
   * member was already allowed their own `ready` entry.
   */
  const { isReady: iAmReady, toggle: handleToggleReady, saving: readySaving, refused: readyRefused }
    = useRoomReady({ roomCollection: 'golfRooms', roomId, uid: user?.uid, ready, pending: readyPending });

  const handleStartGame = async () => {
    if (players.length < 2) return; // require at least 1 other human
    setPhase('starting');
    try {
      const gameState = buildInitialMultiplayerState(players, { numAI, difficulty, totalRounds });
      gameStartedRef.current = true;
      await updateDoc(doc(db, 'golfRooms', roomId), { status: 'playing', gameState });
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
      await updateDoc(doc(db, 'golfRooms', roomId), {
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
      const roomRef = doc(db, 'golfRooms', roomId);
      const snap = await getDoc(roomRef);
      if (snap.exists()) {
        const data = snap.data();
        const newPlayers = (data.players || []).filter(p => p.uid !== uid);
        const newReady = Object.fromEntries(Object.entries(data.ready || {}).filter(([k]) => k !== uid));
        await updateDoc(roomRef, { players: newPlayers, ready: newReady });
      }
      clearActiveGame(uid);
    } catch {
      // leaving is a local navigation; a failed tidy-up must not trap the player
    }
  };

  // ── SETUP SCREEN ────────────────────────────────────────────────────
  if (phase === 'setup') {
    return (
      <div className="golf-container">
        <div className="golf-header">
          <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>Host Game</h2>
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
            <label>Number of Rounds (Holes)</label>
            <div className="golf-option-row">
              {[3, 6, 9, 18].map(r => (
                <button
                  key={r}
                  className={`golf-option-btn${totalRounds === r ? ' selected' : ''}`}
                  onClick={() => setTotalRounds(r)}
                >
                  {r}
                </button>
              ))}
            </div>
            <span className="golf-difficulty-desc">
              {totalRounds === 18 ? 'Full game' : totalRounds === 9 ? 'Standard game' : 'Quick game'}
            </span>
          </div>

          {error && <div className="golf-error">{error}</div>}

          <button className="golf-start-btn" onClick={handleCreateRoom}>
            Create Room
          </button>
        </div>
      </div>
    );
  }

  // ── LOBBY ────────────────────────────────────────────────────────────
  const totalPlayers = players.length + numAI;
  const allReady = everyoneReady(players, ready);
  const canStart = players.length >= 2 && allReady;

  return (
    <div className="golf-container">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => setShowLeaveConfirm(true)}>&#8592;</button>
        <h2>Host Game</h2>
      </div>

      <div className="golf-lobby">
        {error && <div className="golf-error">{error}</div>}

        <div>
          <div className="golf-section-label">Room Code — share with friends</div>
          <div className="golf-room-code">{roomId}</div>
          <ShareCodeButton
            roomId={roomId}
            gameName="Golf"
            shareText={`Join me for Golf — room code ${roomId} — or just tap this link: ${window.location.origin}${window.location.pathname}#/join/golf/${roomId}`}
          />
        </div>

        <div>
          <div className="golf-section-label">
            Players ({totalPlayers}/{8}) &nbsp;·&nbsp; {totalRounds} holes
          </div>
          <LobbyPlayerList
            players={players}
            numAI={numAI}
            difficulty={difficulty}
            currentUid={user?.uid}
            showYou
            aiAvatarStyle={AI_AVATAR_STYLE}
            aiBadgeStyle={AI_BADGE_STYLE}
            ready={ready}
            onKick={handleKick}
            onKickAI={handleKickAI}
          />
        </div>

        <InviteFriendButton game="golf" gameLabel="Golf" roomCode={roomId} players={players} />

        {players.length < 2 && (
          <div className="golf-info">Waiting for at least 1 more player to join...</div>
        )}
        {players.length >= 2 && waitingLabel(players, ready) && (
          <div className="golf-info">{waitingLabel(players, ready)}</div>
        )}

        <ReadyUpButton isReady={iAmReady} onToggle={handleToggleReady}
          disabled={phase === 'starting'} saving={readySaving} refused={readyRefused} />

        <button
          className="golf-btn primary"
          disabled={!canStart || phase === 'starting'}
          onClick={handleStartGame}
        >
          {phase === 'starting' ? 'Starting...'
            : players.length < 2 ? 'Waiting for one more\u2026'
              : allReady ? `Start Game (${totalPlayers} players)`
                : `Waiting on ${waitingOn(players, ready).length} of ${players.length}`}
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

      <RoomChat roomCollection="golfRooms" roomId={roomId} />
    </div>
  );
}
