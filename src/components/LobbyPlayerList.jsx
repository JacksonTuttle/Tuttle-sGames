import PlayerAvatar from './PlayerAvatar';
import { shortName } from '../utils/format';
import { useWinStreaks } from '../hooks/useWinStreaks';

/**
 * Renders the joined-players + AI-placeholder list shown on Host and Lobby
 * screens for both Golf and Five Crowns. The first human player is always
 * the host; AI seats fill out the remainder up to `numAI`.
 *
 * aiAvatarStyle/aiBadgeStyle let each game theme its AI rows (Golf uses teal,
 * Five Crowns uses orange/default badge styling) without duplicating markup.
 */
export default function LobbyPlayerList({ players, numAI, difficulty, currentUid, showYou = false, aiAvatarStyle, aiBadgeStyle }) {
  const streaks = useWinStreaks(players);
  return (
    <div className="golf-player-list">
      {players.map((p, i) => (
        <div key={p.uid} className="golf-player-item">
          <PlayerAvatar name={p.name} photoURL={p.photoURL} />
          <span>{shortName(p.name)}{showYou && p.uid === currentUid ? ' (You)' : ''}</span>
          {streaks[p.uid] >= 1 && <span className="golf-status-badge win-streak-badge">🔥{streaks[p.uid]}</span>}
          {i === 0 && <span className="golf-status-badge">Host</span>}
        </div>
      ))}
      {Array.from({ length: numAI }, (_, i) => (
        <div key={`ai_${i}`} className="golf-player-item">
          <PlayerAvatar name="AI" photoURL={null} style={aiAvatarStyle} />
          <span>AI {i + 1}</span>
          <span className="golf-status-badge" style={aiBadgeStyle}>{difficulty}</span>
        </div>
      ))}
    </div>
  );
}
