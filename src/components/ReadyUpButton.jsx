/**
 * ReadyUpButton — "I'm ready", in the one place all four games get it from.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "For the racing, five crowns and golf there is no ready up system even for
 * the host."
 *
 * Every one of those rooms DID carry a `ready` map, and a joiner sitting in
 * the waiting room did have a button. The host did not. Their readiness was
 * implicit in pressing Start, which is a defensible design and is the one
 * this repo shipped — and it is not what Word Hunt does, it is not what the
 * roster showed, and it left the host as the only person in the room whose
 * state nobody could see. Asked for twice now, and the second time about the
 * host specifically, so the host readies up like everybody else.
 *
 * ── WHY A SHARED COMPONENT RATHER THAN SIX BUTTONS ──────────────────────────
 *
 * There were two already, saying different things: Word Hunt's "I'm ready" /
 * "✓ You're ready", and the card lobbies' "Ready Up" / "Not Ready". Adding
 * three more by hand is how the waiting SENTENCE ended up written out in
 * three files, which is the drift lobbyReady.js was created to stop. One
 * component, one wording, and a test that reads the screens and fails if any
 * of them goes back to writing its own.
 *
 * The wording is Word Hunt's, because Word Hunt is the one the owner keeps
 * pointing at. "I'm ready" is also the better half of the pair: "Ready Up" is
 * an instruction, and the pressed state has to answer "am I?" rather than
 * offer the opposite action — "Not Ready" on a green button is ambiguous
 * about whether it is telling you your state or offering to change it.
 */
/**
 * ── AND IT SAYS WHETHER THE ROOM ACTUALLY HEARD ─────────────────────────────
 *
 * "At times, when someone readies up in a lobby, it doesn't actually make them
 * ready. It shows it on their screen but on everyone else's it doesn't show
 * that they are ready."
 *
 * This button used to go green the instant it was tapped and stay there, which
 * is not a report of the room — it is a report of the phone. Firestore applies
 * a write locally before sending it, so the writer's own lobby showed them
 * ready while the server had never heard of it, and a write that never landed
 * left them looking at a state nobody else would ever see.
 *
 * `saving` is `metadata.hasPendingWrites`: on the device, not yet acknowledged.
 * `refused` is the write having been turned down twice (setLobbyReady retries
 * once first). Neither is a new source of truth — the room document is still
 * the only one — they are the difference between "you are ready" and "your
 * phone thinks so", which is the whole of what the owner reported.
 */
/**
 * `base` is the pair of classes the screen's own stylesheet dresses — the
 * card and racing lobbies use the golf sheet, Word Hunt its own. The STATES
 * (`on`, `saving`) are appended by this component whichever is passed, so the
 * fifth screen could stop keeping a copy of this markup: the two had already
 * drifted on the saving state before they were a day old, which is the drift
 * the top of this file is about.
 */
export default function ReadyUpButton({
  isReady, onToggle, disabled = false, saving = false, refused = false,
  base = 'golf-btn lobby-ready-btn',
}) {
  return (
    <>
      <button
        className={`${base}${isReady ? ' on' : ''}${saving ? ' saving' : ''}`}
        onClick={onToggle}
        disabled={disabled}
        /* The state, for a screen reader, without depending on the word inside
           changing — which it does, but aria-pressed is what a toggle is. */
        aria-pressed={isReady}
      >
        {saving ? 'Saving…' : isReady ? "✓ You're ready" : "I'm ready"}
      </button>
      {refused && (
        // Said out loud, because the alternative is what was happening: the
        // player sits in a lobby believing they readied up, and finds out from
        // somebody else in the room that they did not.
        <div className="golf-error" role="alert">
          That didn&apos;t reach the room — check your connection and tap again.
        </div>
      )}
    </>
  );
}
