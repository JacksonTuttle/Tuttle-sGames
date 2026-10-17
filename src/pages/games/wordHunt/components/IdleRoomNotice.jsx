import { useIdleRoomClose } from '../../../../hooks/useIdleRoomClose';

/**
 * IdleRoomNotice — a Word Hunt room nobody is using closes itself, and says
 * so first.
 *
 * "Can we make it so that if a Word Hunt game is idle for more than 5 minutes
 * to close the room?"
 *
 * ── IT OWNS THE CLOCK AS WELL AS THE BANNER ─────────────────────────────────
 *
 * The hook and the markup are one thing — the only reason the clock exists is
 * to put this on screen and then close the room — so they live together and
 * the screen mounts one element instead of carrying a hook call, a handler
 * and a block of JSX it has no other use for. WordHuntFriendsGame is at its
 * line ceiling, and this is the kind of thing that ceiling is for.
 *
 * Renders nothing at all until the last minute, which is most of its life.
 *
 * The timing, and why nothing is written to the room while it counts, are in
 * useIdleRoomClose. The short version: only the host may delete a room and a
 * host who leaves closes it anyway, so the clock can be local to their phone
 * and costs no writes, no new field and no rule.
 */
export default function IdleRoomNotice({ isHost, room, code, onClose }) {
  const { warn, secondsLeft, stayOpen } = useIdleRoomClose({ isHost, room, code, onClose });
  if (!warn) return null;
  return (
    <div className="golf-error" role="status" style={{ marginBottom: 12 }}>
      Closing this room in {secondsLeft}s — nothing has happened for a while.
      {/* The button is the honest test of the thing being measured: the room
          closes because nobody is there, and somebody pressing it is
          somebody being there. */}
      <button className="dg-btn" style={{ marginTop: 8 }} onClick={stayOpen}>
        We&apos;re still here
      </button>
    </div>
  );
}
