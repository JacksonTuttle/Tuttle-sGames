import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { auth } from '../firebase';
import PlayerAvatar from '../components/PlayerAvatar';
import { shortName } from '../utils/format';
import { useFriendStatus } from '../hooks/useFriendStatus';
import { findUidByFriendCode, fetchUserProfiles, sendFriendRequest } from '../utils/social/friends';
import './css/SettingsPage.css';
import './css/FriendsPage.css';

// Landing page for a shared friend-code link (e.g. .../#/addfriend/ABC123) —
// lets the recipient send a friend request with one tap instead of typing
// the code in manually.
export default function AddFriendPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const user = auth.currentUser;
  const myUid = user?.uid;
  const myName = user?.displayName || user?.email?.split('@')[0] || 'Player';

  const { friendUids, pendingUids } = useFriendStatus(myUid);
  const [status, setStatus] = useState('loading'); // loading | self | not-found | ready | error
  const [target, setTarget] = useState(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!myUid) return;
    let cancelled = false;
    (async () => {
      try {
        const targetUid = await findUidByFriendCode(code);
        if (cancelled) return;
        if (!targetUid) { setStatus('not-found'); return; }
        if (targetUid === myUid) { setStatus('self'); return; }
        const [profile] = await fetchUserProfiles([targetUid]);
        if (cancelled) return;
        setTarget({ uid: targetUid, ...profile });
        setStatus('ready');
      } catch {
        if (!cancelled) setStatus('error');
      }
    })();
    return () => { cancelled = true; };
  }, [code, myUid]);

  const isFriend = target && friendUids.includes(target.uid);
  const isPending = target && pendingUids.has(target.uid);

  const handleSend = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await sendFriendRequest({
        fromUid: myUid, fromName: myName,
        toUid: target.uid, toName: target.displayName, toPhotoURL: target.photoURL,
      });
      setSent(true);
    } catch {
      setStatus('error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-container settings-standalone friends-page">
      <div className="settings-content">
        <h1 className="settings-title">Add Friend</h1>
        <div className="settings-section">
          {status === 'loading' && <div className="golf-info">Looking up friend code {code}...</div>}
          {status === 'not-found' && <div className="golf-error">No one has the friend code {code}.</div>}
          {status === 'self' && <div className="golf-info">That's your own friend code!</div>}
          {status === 'error' && <div className="golf-error">Something went wrong. Please try again.</div>}

          {status === 'ready' && target && (
            <>
              <div className="golf-player-item friend-row">
                <PlayerAvatar name={target.displayName || 'Player'} photoURL={target.photoURL} />
                <span className="friend-row-info">
                  <span className="friend-row-name">{shortName(target.displayName || 'Player')}</span>
                </span>
              </div>

              {isFriend ? (
                <div className="golf-info" style={{ marginTop: 12 }}>You're already friends with {shortName(target.displayName || 'this player')}.</div>
              ) : isPending || sent ? (
                <div className="golf-info" style={{ marginTop: 12 }}>Friend request pending.</div>
              ) : (
                <button className="golf-btn primary" style={{ width: '100%', marginTop: 12 }} disabled={busy} onClick={handleSend}>
                  {busy ? 'Sending...' : `Send Friend Request to ${shortName(target.displayName || 'Player')}`}
                </button>
              )}
            </>
          )}

          <button className="golf-btn" style={{ width: '100%', marginTop: 12 }} onClick={() => navigate('/home')}>
            Back to Home
          </button>
        </div>
      </div>
    </div>
  );
}
