import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { auth } from '../firebase';
import { joinRoomByCode } from '../utils/social/joinRoom';
import { GAME_INFO } from '../utils/gameInfo';
import './css/SettingsPage.css';
import './css/FriendsPage.css';

// Landing page for a shared room-code link (e.g. .../#/join/golf/ABC123) —
// joins the room with one tap instead of typing the code in manually.
export default function JoinByLinkPage() {
  const { game, code } = useParams();
  const navigate = useNavigate();
  const user = auth.currentUser;
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Player';

  const [joinError, setJoinError] = useState('');
  const info = GAME_INFO[game];
  // "Unknown game" is not something that has to be discovered — it is true the
  // moment the route is read. Setting it from inside the effect meant one
  // render of the bare "Joining…" screen for a link that was never going to
  // work, so a bad link flashed a spinner before admitting it was bad.
  const error = info ? joinError : 'Unknown game.';

  useEffect(() => {
    if (!info) return;
    let cancelled = false;
    (async () => {
      try {
        const route = await joinRoomByCode({
          roomCollection: info.collection, gameRoute: info.route, code, user, displayName,
        });
        if (!cancelled) navigate(route, { replace: true });
      } catch (err) {
        if (!cancelled) setJoinError(err.message || 'Could not join that game.');
      }
    })();
    return () => { cancelled = true; };
  }, [game, code]);

  return (
    <div className="settings-container settings-standalone friends-page">
      <div className="settings-content">
        <h1 className="settings-title">Join Game</h1>
        <div className="settings-section">
          {error ? (
            <>
              <div className="golf-error">{error}</div>
              <button className="golf-btn" style={{ width: '100%', marginTop: 12 }} onClick={() => navigate('/home')}>
                Back to Home
              </button>
            </>
          ) : (
            <div className="golf-info">Joining {info?.label || game} — room code {code}...</div>
          )}
        </div>
      </div>
    </div>
  );
}
