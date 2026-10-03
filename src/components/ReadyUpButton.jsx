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
export default function ReadyUpButton({ isReady, onToggle, disabled = false }) {
  return (
    <button
      className={`golf-btn lobby-ready-btn${isReady ? ' on' : ''}`}
      onClick={onToggle}
      disabled={disabled}
      /* The state, for a screen reader, without depending on the word inside
         changing — which it does, but aria-pressed is what a toggle is. */
      aria-pressed={isReady}
    >
      {isReady ? "✓ You're ready" : "I'm ready"}
    </button>
  );
}
