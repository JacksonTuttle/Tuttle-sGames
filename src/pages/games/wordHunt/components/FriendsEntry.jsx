import GuestUpsell from '../../../../components/GuestUpsell';
import { can } from '../../../../utils/social/guest';
import { MAX_ROOM_PLAYERS } from '../utils/wordHuntRoom';
import { WORD_HUNT_SECONDS } from '../utils/gameLogic';

/**
 * FriendsEntry — the screen before a room exists: host one, and nothing else.
 *
 * Split out of WordHuntFriendsGame, which renders five screens from one
 * component and sits at the file-size ceiling. This one is the only screen in
 * it that touches NO room state at all — there is no room yet — so it is the
 * clean seam, and taking it out bought the room for the leave-and-idle work
 * rather than that work being paid for by shaving comments off the rest.
 *
 * The prose inside is kept whole: it records a door that was deliberately
 * removed and why, which is exactly the kind of thing that comes back if the
 * explanation goes with the file it was explaining.
 */
export default function FriendsEntry({ busy, error, upsell, setUpsell, onHost, onBack }) {
  return (
  <div className="dg-screen wh-scope wh-friends">
    <div className="dg-header">
      <button aria-label="Back" className="dg-back-btn" onClick={onBack}>&#8592;</button>
      <h2>Play with Friends</h2>
    </div>
    <div className="dg-scroll">
      <div className="dg-result-card">
        <div className="dg-result-title">Start a room</div>
        <p className="wh-friends-note">
          Up to {MAX_ROOM_PLAYERS} of you, the same board, {WORD_HUNT_SECONDS} seconds.
          Everyone starts together.
        </p>
        <button className={`dg-btn primary${can('hostRoom') ? '' : ' guest-locked'}`} disabled={busy} onClick={onHost}>
          {/* Said in words, not only by opacity: on this green the dimmed
              button read as fully enabled in a 390px screenshot, and the
              pitch it opened talks about joining on a screen that has no
              join - so the note below says where joining lives. */}
          {can('hostRoom') ? 'Host a room' : '🔒 Host a room — Members Only'}
        </button>
        {!can('hostRoom') && (
          <p className="wh-friends-join-note">
            Got a code from a friend? Join from <strong>Join a Game</strong> on the games screen.
          </p>
        )}
      </div>
      {upsell && <GuestUpsell capability={upsell} onDismiss={() => setUpsell(null)} />}
      {/* ── NOTHING HERE JOINS A ROOM. NOT EVEN A SIGNPOST. ─────────────
          This screen hosts, and that is all it does.

          It had a ROOM CODE field, which was removed because the app has
          one join screen — Join a Game on the home screen searches every
          collection in GAME_INFO at once, so a friend saying "join my game,
          code ABC123" does not leave you picking the game yourself. What
          replaced it was a card explaining that and a button through to it,
          and that card is gone too: a door that only tells you about
          another door is still something to read past on the way to the
          one button this screen exists for.

          The cost, stated plainly because it is real: somebody who opens
          Play with Friends holding a code gets no hint here about where to
          use it. Join a Game is on the home screen they just came from, and
          an accepted invite bypasses the question entirely by landing
          straight in the lobby. */}
      {error && <div className="golf-error">{error}</div>}
    </div>
  </div>
  );
}
