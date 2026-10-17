import InviteFriendButton from '../../../../components/InviteFriendButton';
import ShareCodeButton from '../../../../components/ShareCodeButton';

/**
 * RoomInvite — the two ways to get somebody else into this room.
 *
 * ── WHY IT IS A COMPONENT AND NOT TWO LINES IN THE LOBBY ────────────────────
 *
 * "Can you make it so that during mid game, like after a round of Word Hunt,
 * you are able to invite more people to the game like how it is at the start?
 * Because if I am playing a round with my gf and my mom also wants to play, we
 * don't want to have to close the room and reopen a new game just to invite my
 * mom."
 *
 * It was in the lobby only, so it is rendered twice now — the lobby and the
 * reveal, which is the screen between rounds. Two copies of this markup would
 * be two copies to keep in step, and this mode has already paid for that once:
 * the ready button existed twice and the two drifted on a state inside a day.
 *
 * ── THE BUTTON WAS NEVER THE HARD PART ──────────────────────────────────────
 *
 * Putting it on the reveal does nothing on its own. A room's `status` goes to
 * 'playing' when the first round deals and nothing set it back, and
 * joinRoomByCode refuses anything that is not 'waiting' — so an invite sent
 * from here would have arrived, been tapped, and answered "this game is
 * already in progress". The fix is in revealRoom, which opens the room again
 * between rounds, and in the roster clause of the rules, which now admits a
 * join while the phase is `reveal`. See both for the reasoning.
 *
 * ── THE TWO DOORS, AND WHY BOTH ─────────────────────────────────────────────
 *
 * Invite reaches people already on your friends list and already online, which
 * is the common case and takes one tap. Share is for everybody else — on a
 * phone it is the share sheet, which means a text message. This mode shipped
 * without either and both were asked for separately.
 */
export default function RoomInvite({ code, players }) {
  return (
    <>
      <InviteFriendButton
        game="wordHunt" gameLabel="Word Hunt" roomCode={code} players={players}
      />
      <ShareCodeButton
        roomId={code}
        gameName="Word Hunt"
        shareText={`Join my Word Hunt room — code ${code} — at tuttlesgames.com`}
      />
    </>
  );
}
