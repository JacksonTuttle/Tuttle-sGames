import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../firebase';
import { joinRoomByCode, findRoomByCode } from '../utils/social/joinRoom';
import ConfirmModal from './ConfirmModal';
import LoadingDots from './LoadingDots';

/**
 * Shared "enter a room code to join" screen. The join flow — lookup,
 * capacity checks, adding you to the players array — is identical between
 * games; only the Firestore collection, route prefix, title and container
 * class differ.
 *
 * With no roomCollection, it runs in ANY-GAME mode: the code itself decides
 * which game you're joining. That's the form the Join a Game button uses,
 * because "join my game, code ABC123" doesn't tell you whether it's Golf or
 * Five Crowns, and guessing wrong just said "Room not found".
 *
 * In that mode `gameAvailable` decides whether the game the code resolved to
 * is open to this player. Without it, joining a game the admin has turned off
 * would add you to the room and then bounce you home from its GameGate with
 * no explanation.
 */
export default function JoinGamePage({ roomCollection, gameRoute, title, gameAvailable, containerClassName = 'golf-container' }) {
  const anyGame = !roomCollection;
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showRejoinConfirm, setShowRejoinConfirm] = useState(false);
  const rejoinResolveRef = useRef(null);

  const user = auth.currentUser;
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Player';

  const confirmRejoin = () => new Promise(resolve => {
    rejoinResolveRef.current = resolve;
    setShowRejoinConfirm(true);
  });

  const resolveRejoin = (rejoin) => {
    setShowRejoinConfirm(false);
    rejoinResolveRef.current?.(rejoin);
    rejoinResolveRef.current = null;
  };

  const handleJoin = async () => {
    const trimmed = code.trim().toUpperCase();
    if (trimmed.length !== 6) {
      setError('Please enter the full 6-character room code.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      // In any-game mode the code tells us where it belongs before we join.
      let collection = roomCollection;
      let routePrefix = gameRoute;
      if (anyGame) {
        const found = await findRoomByCode(trimmed);
        if (!found) throw new Error('No game found with that code. Check it and try again.');
        if (gameAvailable && !gameAvailable(found.game)) {
          throw new Error(`${found.label} isn't available right now.`);
        }
        collection = found.collection;
        routePrefix = found.route;
      }
      const route = await joinRoomByCode({
        roomCollection: collection, gameRoute: routePrefix,
        code: trimmed, user, displayName, confirmRejoin,
      });
      navigate(route);
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
      setLoading(false);
    }
  };

  return (
    <div className={containerClassName}>
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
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

        {anyGame && !error && (
          <div className="golf-section-label" style={{ opacity: 0.65, fontWeight: 400 }}>
            Works for any game — the code decides where you land.
          </div>
        )}

        {error && <div className="golf-error">{error}</div>}

        <button
          className="golf-btn primary"
          disabled={loading || code.trim().length < 6}
          onClick={handleJoin}
        >
          {loading ? <LoadingDots label="Joining" /> : 'Join Game'}
        </button>

        <div className="golf-info">
          Ask the host for their 6-character room code to join their game.
          A room must be created first — if no one has hosted a game yet,
          have a friend tap "Host Game" to create one and share the code.
        </div>
      </div>

      {showRejoinConfirm && (
        <ConfirmModal
          title="Game in Progress"
          message="You have a game in progress with this code. Do you want to rejoin it?"
          actions={[
            { label: 'Rejoin', className: 'golf-btn primary', onClick: () => resolveRejoin(true) },
            { label: 'Not Now', className: 'golf-btn', onClick: () => resolveRejoin(false) },
          ]}
        />
      )}
    </div>
  );
}
