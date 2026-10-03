import { useState } from 'react';
import PlayerAvatar from './PlayerAvatar';
import { shortName } from '../utils/format';
import { useWinStreaks } from '../hooks/useWinStreaks';
import { useFriendStatus } from '../hooks/useFriendStatus';
import { useGuestFlags } from '../hooks/useGuestFlags';
import { aiAvatarEmoji } from '../utils/aiAvatars';
import { auth } from '../firebase';
import { sendFriendRequest } from '../utils/social/friends';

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
 *
 * ── READING "WHO IS READY" AT A GLANCE ──────────────────────────────────────
 *
 * "Five Crowns, Golf the card game, and racing should all have the similar
 * look / ready-up system like how it is in Word Hunt."
 *
 * The ready-up SYSTEM was already here — every one of these rooms carries a
 * `ready` map, every member may write their own entry, and the host's Start is
 * already gated on it. What was missing was Word Hunt's answer to the same
 * report it had: "it is hard to tell who is ready and who is not."
 *
 * Word Hunt learned that a coloured caption is not enough. Four faces in a row
 * look identical at arm's length and the caption is the smallest text on the
 * screen, so readiness went onto the FACE: a ready player wears a green ring,
 * a waiting one is dimmed and desaturated, and the roster reads like a row of
 * lit and unlit bulbs. The pill stays as the label for anyone who cannot see
 * green — colour alone was the first mistake there, and it was still the only
 * signal here.
 *
 * ── THE HOST HAS A PILL NOW, AND THIS FILE CHANGED ITS MIND ─────────────────
 *
 * It did not. The argument was that the host's readiness IS their Start
 * button, so a "Not ready" pill they could never clear would make the lobby
 * look stuck to the one person who could unstick it — which was sound right
 * up until the host was given a ready button of their own.
 *
 * "For the racing, five crowns and golf there is no ready up system even for
 * the host." They ready up like everybody else now (ReadyUpButton), so the
 * pill is clearable, and leaving it off would make the host the only face in
 * the room whose state nobody could read — including the host, who would have
 * a button with nothing anywhere confirming it had worked. Word Hunt has
 * always shown the host a pill AND a HOST badge; these three now match.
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
        fromUid: currentUid, fromName: myName,
        toUid: p.uid, toName: p.name,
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
          <div key={p.uid}
            className={`golf-player-item${ready[p.uid] ? ' ready' : ' waiting'}`}>
            <PlayerAvatar uid={p.uid} name={p.name} />
            <span>{shortName(p.name)}{showYou && p.uid === currentUid ? ' (You)' : ''}</span>
            {streaks[p.uid] >= 1 && <span className="golf-status-badge win-streak-badge">🔥{streaks[p.uid]}</span>}
            {i === 0 && <span className="golf-status-badge">Host</span>}
            <span className={`golf-status-badge lobby-ready-pip ${ready[p.uid] ? 'on' : 'off'}`}>
              {ready[p.uid] ? '✓ Ready' : 'Not ready'}
            </span>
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
          <PlayerAvatar name="AI" emoji={aiAvatarEmoji(`ai_${i}`)} style={aiAvatarStyle} />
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
