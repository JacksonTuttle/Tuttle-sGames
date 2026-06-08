import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../firebase';
import { joinRoomByCode } from '../utils/joinRoom';

/**
 * Shared "enter a room code to join" screen for Golf and Five Crowns
 * multiplayer rooms — the join flow (lookup, capacity checks, joining the
 * players array) is identical between games; only the Firestore collection,
 * route prefix, title, and container class differ.
 */
export default function JoinGamePage({ roomCollection, gameRoute, title, containerClassName = 'golf-container' }) {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const user = auth.currentUser;
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Player';

  const handleJoin = async () => {
    const trimmed = code.trim().toUpperCase();
    if (trimmed.length !== 6) {
      setError('Please enter the full 6-character room code.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const route = await joinRoomByCode({ roomCollection, gameRoute, code: trimmed, user, displayName });
      navigate(route);
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
      setLoading(false);
    }
  };

  return (
    <div className={containerClassName}>
      <div className="golf-header">
        <button className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>{title}</h2>
      </div>

      <div className="golf-lobby">
        <div>
          <div className="golf-section-label">Enter Room Code</div>
          <input
            className="golf-input"
            maxLength={6}
            placeholder="ABC123"
            value={code}
            onChange={e => { setCode(e.target.value.toUpperCase()); setError(''); }}
            onKeyDown={e => e.key === 'Enter' && handleJoin()}
          />
        </div>

        {error && <div className="golf-error">{error}</div>}

        <button
          className="golf-btn primary"
          disabled={loading || code.trim().length < 6}
          onClick={handleJoin}
        >
          {loading ? 'Joining...' : 'Join Game'}
        </button>

        <div className="golf-info">
          Ask the host for their 6-character room code to join their game.
        </div>
      </div>
    </div>
  );
}
