import { useState, useEffect } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import PlayerAvatar from './PlayerAvatar';
import LoadingDots from './LoadingDots';
import ShareCodeButton from './ShareCodeButton';
import { shortName, splitName, formatUserStatus, formatPlaytime } from '../utils/format';
import { fetchFriendUids, fetchUserProfiles, sendFriendRequest } from '../utils/social/friends';
import { askToReport } from '../utils/social/reportPrompt';

/**
 * Modal showing a friend's profile: full name, win streak, last-seen status,
 * and the list of people they're friends with.
 *
 * `me` describes the signed-in viewer ({ uid, name }) — no photo, because a
 * friend request no longer carries one; see sendFriendRequest. And
 * `relatedUids` is the set of uids the viewer is already friends with or has
 * a pending request with — used to decide which "Add Friend" buttons to show
 * in the friend's friends list below.
 */
export default function FriendProfileModal({ friend, me, relatedUids, onClose, onCompare, onMessage, onRemove, unread = 0 }) {
  // Whose friend list this is, alongside the list — see the effect below.
  const [loaded, setLoaded] = useState({ for: null, profiles: null, failed: false });
  const [sentUids, setSentUids] = useState(new Set());
  // Collapsed to start: 25 friends is a long scroll before you reach the
  // Message / Compare / Remove buttons, which are what the card is for.
  // The count still loads, so the heading is worth reading shut.
  const [friendsOpen, setFriendsOpen] = useState(false);
  const { first, last } = splitName(friend.displayName || 'Player');

  // The loaded list is stamped with whose it is. Clearing it with a setState at
  // the top of the effect is a frame too late: tapping from one friend's card
  // straight to another rendered the NEW name above the OLD friend list, which
  // reads as a fact about the wrong person rather than as a loading state.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const uids = await fetchFriendUids(friend.uid);
        const profiles = await fetchUserProfiles(uids);
        if (!cancelled) setLoaded({ for: friend.uid, profiles, failed: false });
      } catch {
        if (!cancelled) setLoaded({ for: friend.uid, profiles: [], failed: true });
      }
    })();
    return () => { cancelled = true; };
  }, [friend.uid]);

  // null means "still loading", which is what anyone else's list has to read as.
  const mutualFriends = loaded.for === friend.uid ? loaded.profiles : null;
  const loadError = loaded.for === friend.uid && loaded.failed;

  const handleAddFriend = (target) => {
    if (!me?.uid) return;
    setSentUids(prev => new Set(prev).add(target.uid));
    sendFriendRequest({
      fromUid: me.uid, fromName: me.name,
      toUid: target.uid, toName: target.displayName,
    }).catch(() => {});
  };

  return (
    <div className="golf-modal-overlay" onClick={onClose}>
      <div className="golf-modal friend-modal" onClick={e => e.stopPropagation()}>
        {/* A close control that is always on screen. This card is the tallest
            in the app — avatar, four stats, a friend code, and five buttons —
            so on a phone the Close button at the bottom sits below the fold.
            Tapping the backdrop closes it too, but a modal this tall leaves
            almost no backdrop to tap. */}
        <button className="friend-modal-x" onClick={onClose} aria-label="Close">✕</button>
        {/* Deliberately NO banner here. A banner is built for a leaderboard
            row — full width, with a right-fade mask so the score column stays
            legible. This header has no score column and no rounded box for
            the fade to sit in, so it landed as a gradient rectangle that
            stopped halfway across the name and read as a rendering fault.
            Frames DO show — they ring the avatar and travel to any
            screen; passing one here is what this card was missing. */}
        <div className="friend-profile-header">
          <PlayerAvatar
            frame={friend.equipped?.profileFrame}
            uid={friend.uid}
            name={friend.displayName || 'Player'}
          />
          <div>
            <h3 style={{ margin: 0 }}>{first}{last && ` ${last}`}</h3>
          </div>
        </div>

        <div className="golf-score-row">
          <span>🔥 Win Streak</span>
          <span><strong>{friend.winStreak || 0}</strong></span>
        </div>
        <div className="golf-score-row">
          <span>🏆 Longest Streak</span>
          <span><strong>{friend.longestWinStreak || 0}</strong></span>
        </div>
        <div className="golf-score-row">
          <span>Status</span>
          <span><strong>{formatUserStatus(friend.lastSeen, friend.activeGame)}</strong></span>
        </div>
        <div className="golf-score-row">
          <span>⏱️ Time Played</span>
          <span><strong>{formatPlaytime(friend.totalPlaySeconds)}</strong></span>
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

        {/* A full-width button rather than a tappable heading: the heading
            was a thin, dim strip with a small chevron at the far edge, and
            it was genuinely hard to hit on a phone. This matches the other
            actions on the card, which are the size a thumb expects.
            Named rather than "their", so it reads the same for everyone. */}
        <button
          className="golf-btn friend-friends-toggle"
          onClick={() => setFriendsOpen(o => !o)}
          aria-expanded={friendsOpen}
        >
          <span>
            👥 {friendsOpen ? 'Hide' : 'View'} {first}'s Friends
            {!loadError && mutualFriends !== null ? ` (${mutualFriends.length})` : ''}
          </span>
          {friendsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
        {!friendsOpen ? null : mutualFriends === null ? (
          <div className="golf-info"><LoadingDots /></div>
        ) : loadError ? (
          <div className="golf-info">{first}'s friend list isn't available to view.</div>
        ) : mutualFriends.length === 0 ? (
          <div className="golf-info">{first} hasn't added any friends yet.</div>
        ) : (
          <div className="golf-player-list">
            {mutualFriends.map(f => {
              const isMe = f.uid === me?.uid;
              const alreadyRelated = relatedUids?.has(f.uid) || sentUids.has(f.uid);
              return (
                <div key={f.uid} className="golf-player-item friend-row">
                  <PlayerAvatar
                    frame={f.equipped?.profileFrame}
                    uid={f.uid}
                    name={f.displayName || 'Player'}
                  />
                  <span className="friend-row-info">
                    <span className="friend-row-name">{shortName(f.displayName || 'Player')}</span>
                  </span>
                  {!isMe && (
                    <div className="friend-row-actions">
                      {alreadyRelated ? (
                        sentUids.has(f.uid) && !relatedUids?.has(f.uid) && (
                          <span className="friend-row-status">Sent</span>
                        )
                      ) : (
                        <button className="golf-btn primary small" onClick={() => handleAddFriend(f)}>Add</button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Everything you can DO with this person lives here rather than on
            the list row, where three buttons squeezed names down to
            "Brayd…" and hid the status entirely. */}
        <div className="friend-modal-actions">
          {onMessage && (
            <button className="golf-btn primary" onClick={onMessage}>
              💬 Message{unread > 0 && <span className="friend-modal-badge">{unread > 9 ? '9+' : unread}</span>}
            </button>
          )}
          {onCompare && (
            <button className="golf-btn" onClick={onCompare}>⚖️ Compare Stats</button>
          )}
        </div>

        {onRemove && (
          <button className="golf-btn danger friend-modal-remove" onClick={onRemove}>
            Remove Friend
          </button>
        )}

        {/* THE DISCOVERABLE HALF OF REPORTING. Press-and-hold on the avatar
            works on every screen in the app and is findable on none of them, so
            the one place with room for a plain button gets one. Only when there
            is a photo to report — an initials circle has nothing wrong with
            it. */}
        {friend.uid && friend.uid !== me?.uid && (
          <button
            className="golf-btn friend-modal-report"
            onClick={() => askToReport(friend.uid, friend.displayName || 'Player')}
          >
            Report or block
          </button>
        )}

        <button className="golf-btn" style={{ width: '100%', marginTop: 10 }} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
