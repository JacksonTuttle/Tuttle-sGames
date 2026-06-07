import { shortName } from '../utils/format';

// Renders a profile photo if one exists, otherwise an initials circle.
// `style` lets callers override background/color for AI seats etc.
export default function PlayerAvatar({ name, photoURL, style, className = '' }) {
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
      {shortName(name)[0]?.toUpperCase() || '?'}
    </div>
  );
}
