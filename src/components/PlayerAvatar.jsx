import { shortName } from '../utils/format';

// Renders a profile photo if one exists, otherwise an emoji or initials circle.
// `style` lets callers override background/color for AI seats etc.
// `emoji` (e.g. an AI's robot face) takes priority over initials when there's no photo.
//
// `frame` is an equipped profile-frame item id (see SHOP_ITEMS). When set, the
// avatar is wrapped in a ring element rather than having a border added to it:
// a border would eat into the avatar's own size and shift every layout that
// already sizes these, whereas the wrapper draws outside it and leaves the
// avatar untouched. Callers that don't have the wearer's profile to hand
// simply omit it and get exactly the markup they got before.
export default function PlayerAvatar({ name, photoURL, emoji, style, className = '', frame }) {
  const avatar = photoURL ? (
    <img
      src={photoURL}
      alt={shortName(name)}
      className={`golf-player-avatar golf-player-avatar-img ${className}`}
      style={style}
    />
  ) : (
    <div className={`golf-player-avatar ${className}`} style={style}>
      {emoji || shortName(name)[0]?.toUpperCase() || '?'}
    </div>
  );

  if (!frame) return avatar;

  return (
    <span className={`pa-frame pa-${frame}`} aria-hidden={false}>
      {avatar}
    </span>
  );
}
