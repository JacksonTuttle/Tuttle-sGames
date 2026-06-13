import { useState, useEffect } from 'react';
import PlayerAvatar from './PlayerAvatar';
import ShareCodeButton from './ShareCodeButton';
import { shortName, splitName, formatLastSeen } from '../utils/format';
import { fetchFriendUids, fetchUserProfiles } from '../utils/friends';

/**
 * Modal showing a friend's profile: full name, win streak, last-seen status,
 * and the list of people they're friends with.
 */
export default function FriendProfileModal({ friend, onClose }) {
  const [mutualFriends, setMutualFriends] = useState(null); // null = loading
  const [loadError, setLoadError] = useState(false);
  const { first, last } = splitName(friend.displayName || 'Player');

  useEffect(() => {
    let cancelled = false;
    setMutualFriends(null);
    setLoadError(false);
    (async () => {
      try {
        const uids = await fetchFriendUids(friend.uid);
        const profiles = await fetchUserProfiles(uids);
        if (!cancelled) setMutualFriends(profiles);
      } catch {
        if (!cancelled) { setMutualFriends([]); setLoadError(true); }
      }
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

        {friend.friendCode && (
          <>
            <h2 className="settings-section-label friend-add-label">Friend Code</h2>
            <div className="golf-room-code friend-code-display">{friend.friendCode}</div>
            <ShareCodeButton
              roomId={friend.friendCode}
              gameName="TuttlesGames"
              shareText={`Add ${first} on TuttlesGames! Their friend code is ${friend.friendCode} — or just tap this link: ${window.location.origin}${window.location.pathname}#/addfriend/${friend.friendCode}`}
            />
          </>
        )}

        <h2 className="settings-section-label friend-add-label">
          Friends{!loadError && mutualFriends !== null ? ` (${mutualFriends.length})` : ''}
        </h2>
        {mutualFriends === null ? (
          <div className="golf-info">Loading...</div>
        ) : loadError ? (
          <div className="golf-info">{first}'s friend list isn't available to view.</div>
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
