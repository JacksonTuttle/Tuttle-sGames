import { useRef } from 'react';
import { shortName } from '../utils/format';
import { useTrustedPhoto } from '../hooks/useTrustedPhoto';
import { auth } from '../firebase';
import { askToReport } from '../utils/social/reportPrompt';
import './cosmetics.css';

/**
 * How long a press has to last to mean "report this", in milliseconds.
 *
 * 600 rather than the ~500 a phone uses for text selection, because these
 * avatars sit inside rows and seats that are themselves tappable — a friend row
 * opens a profile, a lobby row has buttons either side. A gesture that fires
 * too eagerly would interrupt a card game, and the cost of it being slightly
 * deliberate is nothing: nobody long-presses a face by accident.
 */
const HOLD_MS = 600;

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
  const holdTimer = useRef(null);

  /**
   * ── PRESS AND HOLD A FACE TO REPORT IT ────────────────────────────────────
   *
   * The report control has to be reachable wherever a photo is — lobbies, chat,
   * DMs, card-table seats, four leaderboards — and putting a visible button on
   * every one of those rows is not possible on a 390px screen; they are already
   * full. Press-and-hold is the phone convention for "more options", it needs
   * no pixels, and it CANNOT break an existing tap: the row handlers below all
   * still fire on a normal tap because this only ever acts after the hold.
   *
   * ONLY WHEN THERE IS ACTUALLY A PHOTO, and never on your own. Intercepting a
   * long press on an initials circle would offer to report a letter, and
   * offering to report yourself is noise — Edit Profile is where you remove
   * your own picture.
   *
   * The gesture is undiscoverable on its own, which is why FriendProfileModal
   * also carries a plain "Report photo" button. This is the one that works in
   * the other twenty places.
   */
  const reportable = !!photo && !!uid && uid !== auth.currentUser?.uid;

  const cancelHold = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
  };

  const holdProps = reportable ? {
    onPointerDown: () => {
      cancelHold();
      holdTimer.current = setTimeout(() => askToReport(uid, name), HOLD_MS);
    },
    // Up, leave and cancel all abort. Cancel is the one that matters on a
    // phone: it is what fires when a press turns into a scroll, and without it
    // flicking a leaderboard past a face would open the sheet.
    onPointerUp: cancelHold,
    onPointerLeave: cancelHold,
    onPointerCancel: cancelHold,
    // The desktop equivalent, since there is no long press with a mouse.
    onContextMenu: (e) => { e.preventDefault(); askToReport(uid, name); },
  } : {};

  const avatar = photo ? (
    <img
      src={photo}
      alt={shortName(name)}
      className={`golf-player-avatar golf-player-avatar-img ${className}`}
      style={style}
      {...holdProps}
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
