import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, getDoc, updateDoc, arrayUnion } from 'firebase/firestore';
import { db, auth } from '../../../firebase';
import { fetchUserPhotoURL } from '../../../utils/profilePhoto';
import '../golf/css/Golf.css';
import './css/FiveCrowns.css';

export default function FiveCrownsJoinGame() {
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
      const roomRef = doc(db, 'fivecrownRooms', trimmed);
      const snap = await getDoc(roomRef);

      if (!snap.exists()) {
        setError('Room not found. Check the code and try again.');
        setLoading(false);
        return;
      }

      const data = snap.data();

      if (data.status === 'playing') {
        const alreadyIn = data.players.some(p => p.uid === user.uid);
        if (alreadyIn) {
          navigate(`/fivecrowns/game/${trimmed}`);
        } else {
          setError('This game is already in progress.');
          setLoading(false);
        }
        return;
      }

      if (data.status !== 'waiting') {
        setError('This game is no longer available.');
        setLoading(false);
        return;
      }

      const maxHumans = data.maxHumanPlayers || 6;
      if (data.players.length >= maxHumans) {
        setError(`This room is full (${maxHumans} human player${maxHumans > 1 ? 's' : ''} max).`);
        setLoading(false);
        return;
      }

      const alreadyIn = data.players.some(p => p.uid === user.uid);
      if (!alreadyIn) {
        const photoURL = await fetchUserPhotoURL(user.uid);
        await updateDoc(roomRef, {
          players: arrayUnion({ uid: user.uid, name: displayName, photoURL }),
        });
      }

      navigate(`/fivecrowns/lobby/${trimmed}`);
    } catch {
      setError('Something went wrong. Please try again.');
      setLoading(false);
    }
  };

  return (
    <div className="golf-container fc-scope">
      <div className="golf-header">
        <button className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Join Five Crowns</h2>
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
