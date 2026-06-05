import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, setDoc, onSnapshot, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { generateRoomCode, buildInitialMultiplayerState } from './utils/gameLogic';
import './css/Golf.css';

export default function GolfHostGame() {
  const navigate = useNavigate();
  const [roomId, setRoomId] = useState(null);
  const [players, setPlayers] = useState([]);
  const [status, setStatus] = useState('creating'); // creating | waiting | starting | error
  const [error, setError] = useState('');

  const user = auth.currentUser;
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Host';
  const gameStartedRef = useRef(false);

  // Create the room on mount
  useEffect(() => {
    const code = generateRoomCode();
    const roomRef = doc(db, 'golfRooms', code);

    setDoc(roomRef, {
      code,
      hostUid: user.uid,
      status: 'waiting',
      players: [{ uid: user.uid, name: displayName }],
      gameState: null,
      createdAt: serverTimestamp(),
    })
      .then(() => {
        setRoomId(code);
        setStatus('waiting');
      })
      .catch(() => setError('Failed to create room. Check your connection.'));

    return () => {
      // Only cancel if the game never started — don't cancel on navigation to /golf/game
      if (!gameStartedRef.current) {
        updateDoc(roomRef, { status: 'cancelled' }).catch(() => {});
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listen to room updates
  useEffect(() => {
    if (!roomId) return;
    const unsub = onSnapshot(doc(db, 'golfRooms', roomId), snap => {
      if (!snap.exists()) return;
      const data = snap.data();
      setPlayers(data.players || []);
      if (data.status === 'playing') {
        navigate(`/golf/game/${roomId}`);
      }
    });
    return unsub;
  }, [roomId, navigate]);

  const handleStartGame = async () => {
    if (players.length < 2) return;
    setStatus('starting');
    try {
      const gameState = buildInitialMultiplayerState(players);
      gameStartedRef.current = true; // prevent cleanup from cancelling the room
      await updateDoc(doc(db, 'golfRooms', roomId), {
        status: 'playing',
        gameState,
      });
    } catch {
      gameStartedRef.current = false;
      setError('Failed to start game. Try again.');
      setStatus('waiting');
    }
  };

  return (
    <div className="golf-container">
      <div className="golf-header">
        <button className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Host Game</h2>
      </div>

      <div className="golf-lobby">
        {error && <div className="golf-error">{error}</div>}

        {status === 'creating' && (
          <div className="golf-info">Creating room...</div>
        )}

        {(status === 'waiting' || status === 'starting') && roomId && (
          <>
            <div>
              <div className="golf-section-label">Room Code — share this with friends</div>
              <div className="golf-room-code">{roomId}</div>
            </div>

            <div>
              <div className="golf-section-label">Players ({players.length}/4)</div>
              <div className="golf-player-list">
                {players.map((p, i) => (
                  <div key={p.uid} className="golf-player-item">
                    <div className="golf-player-avatar">{p.name[0].toUpperCase()}</div>
                    <span>{p.name}</span>
                    {i === 0 && <span className="golf-status-badge">Host</span>}
                  </div>
                ))}
              </div>
            </div>

            {players.length < 2 && (
              <div className="golf-info">Waiting for at least 1 more player to join...</div>
            )}

            <button
              className="golf-btn primary"
              disabled={players.length < 2 || status === 'starting'}
              onClick={handleStartGame}
            >
              {status === 'starting' ? 'Starting...' : `Start Game (${players.length} players)`}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
