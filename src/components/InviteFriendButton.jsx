import { useState, useEffect } from 'react';
import { auth } from '../firebase';
import PlayerAvatar from './PlayerAvatar';
import { shortName, isOnline } from '../utils/format';
import { listenFriendUids, fetchUserProfiles, sendGameInvite } from '../utils/friends';

/**
 * "Invite a friend" panel for game lobbies — lists the host/joiner's friends
 * and lets them fire off a `gameInvites` doc pointing at the current room.
 * Shared between Golf and Five Crowns host/lobby screens.
 */
export default function InviteFriendButton({ game, gameLabel, roomCode }) {
  const [open, setOpen] = useState(false);
  const [friends, setFriends] = useState([]);
  const [sentTo, setSentTo] = useState(() => new Set());

  const user = auth.currentUser;
  const myName = user?.displayName || user?.email?.split('@')[0] || 'Player';

  useEffect(() => {
    if (!open || !user?.uid) return;
    let cancelled = false;
    const unsub = listenFriendUids(user.uid, uids => {
      fetchUserProfiles(uids).then(profiles => { if (!cancelled) setFriends(profiles); });
    });
    return () => { cancelled = true; unsub(); };
  }, [open, user?.uid]);

  const handleInvite = async (friend) => {
    setSentTo(prev => new Set(prev).add(friend.uid));
    try {
      await sendGameInvite({ fromUid: user.uid, fromName: myName, toUid: friend.uid, game, roomCode });
    } catch {
      setSentTo(prev => { const next = new Set(prev); next.delete(friend.uid); return next; });
    }
  };

  if (!open) {
    return (
      <button className="golf-btn" onClick={() => setOpen(true)}>
        Invite a Friend
      </button>
    );
  }

  return (
    <div>
      <div className="golf-section-label">Invite a Friend to {gameLabel}</div>
      {friends.length === 0 ? (
        <div className="golf-info">Add some friends from the Friends tab to invite them here.</div>
      ) : (
        <div className="golf-player-list">
          {friends.map(f => {
            const online = isOnline(f.lastSeen);
            const sent = sentTo.has(f.uid);
            return (
              <div key={f.uid} className="golf-player-item">
                <span className={`friend-status-dot${online ? ' online' : ''}`} />
                <PlayerAvatar name={f.displayName || 'Player'} photoURL={f.photoURL} />
                <span style={{ flex: 1 }}>
                  <span style={{ display: 'block' }}>{shortName(f.displayName || 'Player')}</span>
                  {!online && <span style={{ fontSize: '0.75rem', opacity: 0.5 }}>Offline</span>}
                </span>
                <button
                  className="golf-btn primary small"
                  disabled={!online || sent}
                  onClick={() => handleInvite(f)}
                >
                  {sent ? 'Invited' : 'Invite'}
                </button>
              </div>
            );
          })}
        </div>
      )}
      <button className="golf-btn" onClick={() => setOpen(false)} style={{ marginTop: 12 }}>
        Close
      </button>
    </div>
  );
}
