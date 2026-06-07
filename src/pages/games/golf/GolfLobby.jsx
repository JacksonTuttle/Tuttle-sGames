import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, auth } from '../../../firebase';
import PlayerAvatar from '../../../components/PlayerAvatar';
import './css/Golf.css';

function shortName(fullName) {
  const parts = (fullName || '').trim().split(/\s+/);
  if (parts.length <= 1) return parts[0] || '?';
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

export default function GolfLobby() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const [players, setPlayers] = useState([]);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState('');

  const user = auth.currentUser;

  useEffect(() => {
    if (!roomId) return;
    const unsub = onSnapshot(doc(db, 'golfRooms', roomId), snap => {
      if (!snap.exists()) { setError('Room not found.'); return; }
      const data = snap.data();
      setPlayers(data.players || []);
      setSettings(data.settings || null);
      if (data.status === 'playing') navigate(`/golf/game/${roomId}`);
      if (data.status === 'cancelled') navigate('/home');
    });
    return unsub;
  }, [roomId, navigate]);

  const numAI = settings?.numAI || 0;
  const difficulty = settings?.difficulty || 'medium';
  const totalRounds = settings?.totalRounds || 9;
  const totalPlayers = players.length + numAI;

  return (
    <div className="golf-container">
      <div className="golf-header">
        <button className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Waiting Room</h2>
      </div>

      <div className="golf-lobby">
        {error && <div className="golf-error">{error}</div>}

        <div>
          <div className="golf-section-label">Room Code</div>
          <div className="golf-room-code">{roomId}</div>
        </div>

        <div>
          <div className="golf-section-label">
            Players ({totalPlayers}/6) &nbsp;·&nbsp; {totalRounds} holes
          </div>
          <div className="golf-player-list">
            {players.map((p, i) => (
              <div key={p.uid} className="golf-player-item">
                <PlayerAvatar name={p.name} photoURL={p.photoURL} />
                <span>{shortName(p.name)}{p.uid === user?.uid ? ' (You)' : ''}</span>
                {i === 0 && <span className="golf-status-badge">Host</span>}
              </div>
            ))}
            {Array.from({ length: numAI }, (_, i) => (
              <div key={`ai_${i}`} className="golf-player-item">
                <PlayerAvatar name="AI" photoURL={null} style={{ background: '#4fd1c5', color: '#1a202c' }} />
                <span>AI {i + 1}</span>
                <span className="golf-status-badge" style={{ background: 'rgba(79,209,197,0.15)', color: '#4fd1c5' }}>
                  {difficulty}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="golf-info">
          Waiting for the host to start the game...
        </div>
      </div>
    </div>
  );
}
