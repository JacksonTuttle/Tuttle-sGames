import { useState } from 'react';
import PlayerAvatar from './PlayerAvatar';
import { shortName } from '../utils/format';
import { useWinStreaks } from '../hooks/useWinStreaks';
import { useFriendStatus } from '../hooks/useFriendStatus';
import { useGuestFlags } from '../hooks/useGuestFlags';
import { aiAvatarEmoji } from '../utils/aiAvatars';
import { auth } from '../firebase';
import { sendFriendRequest } from '../utils/friends';

/**
 * Renders the joined-players + AI-placeholder list shown on Host and Lobby
 * screens for both Golf and Five Crowns. The first human player is always
 * the host; AI seats fill out the remainder up to `numAI`.
 *
 * aiAvatarStyle/aiBadgeStyle let each game theme its AI rows (Golf uses teal,
 * Five Crowns uses orange/default badge styling) without duplicating markup.
 *
 * Players who aren't friends (and don't have a pending request) get an
 * "Add Friend" button so you don't have to leave the lobby to add them.
 */
export default function LobbyPlayerList({ players, numAI, difficulty, currentUid, showYou = false, aiAvatarStyle, aiBadgeStyle, ready = {}, onKick, onKickAI }) {
  const streaks = useWinStreaks(players);
  const { friendUids, pendingUids } = useFriendStatus(currentUid);
  const guestFlags = useGuestFlags(players);
  const [sentUids, setSentUids] = useState(new Set());
  const user = auth.currentUser;
  const myName = user?.displayName || user?.email?.split('@')[0] || 'Player';

  const handleAddFriend = async (p) => {
    setSentUids(prev => new Set(prev).add(p.uid));
    try {
      await sendFriendRequest({
        fromUid: currentUid, fromName: myName, fromPhotoURL: user?.photoURL || null,
        toUid: p.uid, toName: p.name, toPhotoURL: p.photoURL || null,
      });
    } catch {
      setSentUids(prev => { const next = new Set(prev); next.delete(p.uid); return next; });
    }
  };

  return (
    <div className="golf-player-list">
      {players.map((p, i) => {
        // Guests have no friends list, so they're never addable — hiding
        // the button beats showing one that always fails.
        const isStranger = p.uid !== currentUid
          && !guestFlags[p.uid]
          && !friendUids.includes(p.uid)
          && !pendingUids.has(p.uid)
          && !sentUids.has(p.uid);
        const requestSent = sentUids.has(p.uid) || pendingUids.has(p.uid);
        return (
          <div key={p.uid} className="golf-player-item">
            <PlayerAvatar name={p.name} photoURL={p.photoURL} />
            <span>{shortName(p.name)}{showYou && p.uid === currentUid ? ' (You)' : ''}</span>
            {streaks[p.uid] >= 1 && <span className="golf-status-badge win-streak-badge">🔥{streaks[p.uid]}</span>}
            {i === 0 && <span className="golf-status-badge">Host</span>}
            {i > 0 && (ready[p.uid]
              ? <span className="golf-status-badge lobby-ready-badge">✓ Ready</span>
              : <span className="golf-status-badge lobby-not-ready-badge">Not Ready</span>
            )}
            {isStranger && (
              <button className="golf-btn small" onClick={() => handleAddFriend(p)}>Add Friend</button>
            )}
            {!isStranger && p.uid !== currentUid && requestSent && !friendUids.includes(p.uid) && (
              <span className="golf-status-badge">Pending</span>
            )}
            {onKick && p.uid !== currentUid && (
              <button className="golf-btn small danger" onClick={() => onKick(p.uid)}>Kick</button>
            )}
          </div>
        );
      })}
      {Array.from({ length: numAI }, (_, i) => (
        <div key={`ai_${i}`} className="golf-player-item">
          <PlayerAvatar name="AI" photoURL={null} emoji={aiAvatarEmoji(`ai_${i}`)} style={aiAvatarStyle} />
          <span>AI {i + 1}</span>
          <span className="golf-status-badge" style={aiBadgeStyle}>{difficulty}</span>
          {onKickAI && (
            <button className="golf-btn small danger" onClick={() => onKickAI(i)}>Kick</button>
          )}
        </div>
      ))}
    </div>
  );
}
