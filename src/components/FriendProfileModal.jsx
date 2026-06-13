import { useState, useEffect } from 'react';
import PlayerAvatar from './PlayerAvatar';
import { shortName, splitName, formatLastSeen } from '../utils/format';
import { fetchFriendUids, fetchUserProfiles } from '../utils/friends';

/**
 * Modal showing a friend's profile: full name, win streak, last-seen status,
 * and the list of people they're friends with.
 */
export default function FriendProfileModal({ friend, onClose }) {
  const [mutualFriends, setMutualFriends] = useState(null); // null = loading
  const { first, last } = splitName(friend.displayName || 'Player');

  useEffect(() => {
    let cancelled = false;
    setMutualFriends(null);
    (async () => {
      const uids = await fetchFriendUids(friend.uid);
      const profiles = await fetchUserProfiles(uids);
      if (!cancelled) setMutualFriends(profiles);
    })();
    return () => { cancelled = true; };
  }, [friend.uid]);

  return (
    <div className="golf-modal-overlay" onClick={onClose}>
      <div className="golf-modal" onClick={e => e.stopPropagation()}>
        <div className="friend-profile-header">
          <PlayerAvatar name={friend.displayName || 'Player'} photoURL={friend.photoURL} />
          <div>
            <h3 style={{ margin: 0 }}>{first}{last && ` ${last}`}</h3>
          </div>
        </div>

        <div className="golf-score-row">
          <span>🔥 Win Streak</span>
          <span><strong>{friend.winStreak || 0}</strong></span>
        </div>
        <div className="golf-score-row">
          <span>Last Online</span>
          <span><strong>{formatLastSeen(friend.lastSeen)}</strong></span>
        </div>

        <h2 className="settings-section-label friend-add-label">Friends ({mutualFriends?.length ?? '…'})</h2>
        {mutualFriends === null ? (
          <div className="golf-info">Loading...</div>
        ) : mutualFriends.length === 0 ? (
          <div className="golf-info">{first} hasn't added any friends yet.</div>
        ) : (
          <div className="golf-player-list">
            {mutualFriends.map(f => (
              <div key={f.uid} className="golf-player-item friend-row">
                <PlayerAvatar name={f.displayName || 'Player'} photoURL={f.photoURL} />
                <span className="friend-row-info">
                  <span className="friend-row-name">{shortName(f.displayName || 'Player')}</span>
                </span>
              </div>
            ))}
          </div>
        )}

        <button className="golf-btn" style={{ width: '100%', marginTop: 16 }} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
