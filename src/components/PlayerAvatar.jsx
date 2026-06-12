import { shortName } from '../utils/format';

// Renders a profile photo if one exists, otherwise an emoji or initials circle.
// `style` lets callers override background/color for AI seats etc.
// `emoji` (e.g. an AI's robot face) takes priority over initials when there's no photo.
export default function PlayerAvatar({ name, photoURL, emoji, style, className = '' }) {
  if (photoURL) {
    return (
      <img
        src={photoURL}
        alt={shortName(name)}
        className={`golf-player-avatar golf-player-avatar-img ${className}`}
        style={style}
      />
    );
  }
  return (
    <div className={`golf-player-avatar ${className}`} style={style}>
      {emoji || shortName(name)[0]?.toUpperCase() || '?'}
    </div>
  );
}
