import { shortName } from '../utils/format';
import { useTrustedPhoto } from '../hooks/useTrustedPhoto';

/**
 * The one place in the app that renders a profile photo.
 *
 * ── IT TAKES A uid, NOT A PHOTO, AND THAT IS THE WHOLE POINT ────────────────
 *
 * This used to take a `photoURL` prop and render whatever it was handed. Every
 * caller handed it a copy of the photo that had been denormalised into a room
 * document, a chat message, a friend request or a leaderboard row — all of them
 * written by an ordinary client under ordinary rules.
 *
 * So while `users/{uid}.photoURL` was being moderated by a server, the pictures
 * actually on screen were coming from six collections where anybody could write
 * anything. A hand-crafted write to a room player entry put any image at all in
 * front of everyone in the lobby.
 *
 * Taking a uid instead means there is nowhere to hand this an image. It looks
 * the photo up from the one document setProfilePhoto writes, and the copies —
 * which are still in those documents, and still fine for names and scores —
 * are simply never rendered. `avatarSource.test.jsx` fails if a `photoURL`-ish
 * prop comes back, or if anything else in the app renders an <img> at a photo.
 *
 * Otherwise unchanged: `emoji` (an AI's robot face) beats initials when there
 * is no photo, `style` lets AI seats recolour the circle, and `frame` wraps the
 * avatar in an equipped ring rather than adding a border to it — a border would
 * eat into the avatar's own size and shift every layout that sizes these.
 */
export default function PlayerAvatar({ uid, name, emoji, style, className = '', frame }) {
  const photo = useTrustedPhoto(uid);

  const avatar = photo ? (
    <img
      src={photo}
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
