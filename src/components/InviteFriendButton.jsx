import { useState, useEffect, useRef } from 'react';
import { auth } from '../firebase';
import PlayerAvatar from './PlayerAvatar';
import { shortName, isOnline } from '../utils/format';
import { listenFriendUids, fetchUserProfiles, sendGameInvite } from '../utils/friends';

/**
 * "Invite a friend" panel for game lobbies — lists the host/joiner's friends
 * and lets them fire off a `gameInvites` doc pointing at the current room.
 * Shared between Golf and Five Crowns host/lobby screens.
 */
export default function InviteFriendButton({ game, gameLabel, roomCode, players = [] }) {
  const [open, setOpen] = useState(false);
  const [friends, setFriends] = useState([]);
  const [sentTo, setSentTo] = useState(() => new Set());
  const prevPlayerUidsRef = useRef(new Set());

  const user = auth.currentUser;
  const myName = user?.displayName || user?.email?.split('@')[0] || 'Player';

  // When a player who was previously in the lobby leaves, allow re-inviting them
  useEffect(() => {
    const currentUids = new Set(players.map(p => p.uid));
    const prev = prevPlayerUidsRef.current;
    setSentTo(curr => {
      const next = new Set(curr);
      for (const uid of curr) {
        if (prev.has(uid) && !currentUids.has(uid)) next.delete(uid);
      }
      return next;
    });
    prevPlayerUidsRef.current = currentUids;
  }, [players]);

  useEffect(() => {
    if (!open || !user?.uid) return;
    let cancelled = false;
    const unsub = listenFriendUids(user.uid, uids => {
      fetchUserProfiles(uids).then(profiles => {
        if (!cancelled) setFriends(profiles.filter(f => isOnline(f.lastSeen)));
      });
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
        <div className="golf-info">None of your friends are online right now.</div>
      ) : (
        <div className="golf-player-list">
          {friends.map(f => {
            const sent = sentTo.has(f.uid);
            const joined = players.some(p => p.uid === f.uid);
            return (
              <div key={f.uid} className="golf-player-item">
                <span className="friend-status-dot online" />
                <PlayerAvatar name={f.displayName || 'Player'} photoURL={f.photoURL} />
                <span style={{ flex: 1 }}>
                  <span style={{ display: 'block' }}>{shortName(f.displayName || 'Player')}</span>
                  {joined && <span style={{ fontSize: '0.75rem', color: '#4ade80' }}>In lobby</span>}
                </span>
                <button
                  className="golf-btn primary small"
                  disabled={sent || joined}
                  onClick={() => handleInvite(f)}
                >
                  {joined ? 'Joined!' : sent ? 'Invited' : 'Invite'}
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
