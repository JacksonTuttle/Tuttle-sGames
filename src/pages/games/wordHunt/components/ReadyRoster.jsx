import PlayerAvatar from '../../../../components/PlayerAvatar';

/**
 * ReadyRoster — the faces in a Word Hunt lobby, and whether each is ready.
 *
 * ── WHAT WAS WRONG ──────────────────────────────────────────────────────────
 *
 * "In the word hunt lobbies it is hard to tell who is ready and who is not."
 * The state was a 0.56rem caption under each name: "✓ READY" in green and
 * "NOT READY" in 38% white. Four faces in a row looked identical at arm's
 * length, and the caption was the smallest text on the screen. The note in
 * the stylesheet argued that the un-ready state "must not shout" so the eye
 * could scan for the green ones — but there was nothing to scan; the green
 * was seven pixels tall.
 *
 * ── WHAT IT IS NOW ──────────────────────────────────────────────────────────
 *
 * Readiness is on the FACE, not under it. A ready player's avatar wears a
 * green ring, and a waiting player's avatar is dimmed and desaturated, so
 * the roster reads at a glance the way a row of lit and unlit bulbs does. The
 * caption stays, as a pill with a background so it has a shape as well as a
 * colour: solid green READY, amber-outlined NOT READY. Colour alone was the
 * first mistake; the ring and the dimming are the fix, and the pill is the
 * label for anyone who cannot see green.
 *
 * Split out of WordHuntFriendsGame so a test can render the roster on its own
 * and read the state classes off it; that file is 900 lines and renders
 * nothing without a live room.
 */
/** The avatar with its ready ring (or its dimming). Shared by the lobby
 *  roster and the reveal's final table, so both screens answer "who are we
 *  waiting for" the same way — the second report was the results screen. */
export function ReadyFace({ uid, name }) {
  return (
    <span className="wh-friends-face">
      <PlayerAvatar uid={uid} name={name} />
    </span>
  );
}

/** The word beside the face: solid green READY, amber-outlined NOT READY. */
export function ReadyPill({ isReady }) {
  return (
    <span className={`wh-ready-pip ${isReady ? 'on' : 'off'}`}>
      {isReady ? '✓ Ready' : 'Not ready'}
    </span>
  );
}

export default function ReadyRoster({ players, ready = {}, hostUid }) {
  return (
    <div className="wh-friends-roster">
      {players.map(p => {
        const isReady = ready[p.uid] === true;
        return (
          <div key={p.uid} className={`wh-friends-player ${isReady ? 'ready' : 'waiting'}`}>
            <ReadyFace uid={p.uid} name={p.name} />
            <span className="wh-friends-name">{p.name}</span>
            {p.uid === hostUid && <span className="wh-friends-host">HOST</span>}
            <ReadyPill isReady={isReady} />
          </div>
        );
      })}
    </div>
  );
}
