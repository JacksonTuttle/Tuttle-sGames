import { useCallback, useRef, useState } from 'react';
import { setLobbyReady } from '../utils/social/setLobbyReady';

/**
 * useRoomReady — the ready button's state, including the part the player
 * could not see.
 *
 * ── WHY A HOOK AND NOT JUST A CALL ──────────────────────────────────────────
 *
 * "At times, when someone readies up in a lobby, it doesn't actually make them
 * ready. It shows it on their screen but on everyone else's it doesn't show
 * that they are ready."
 *
 * The two screens disagree because one of them is showing something the server
 * has never heard of. Firestore applies a write to the local cache
 * immediately, so the writer's own listener fires with `ready: true` before
 * the request has left the phone — and if it never lands (offline queue, or a
 * refused write; see setLobbyReady) the writer goes on looking at a lobby that
 * only exists on their device.
 *
 * The app already HAD the answer and was throwing it away: every snapshot
 * carries `metadata.hasPendingWrites`, which is exactly "this value includes
 * local changes the server has not acknowledged". So a lobby can tell the
 * truth — ready, or saying so and waiting to be heard — and it only needs to
 * be told which of the two it is.
 *
 * ── THE LISTENER HAS TO ASK FOR IT ──────────────────────────────────────────
 *
 * The screens pass `pending` in from their own snapshot, and their
 * `onSnapshot` must be subscribed with `{ includeMetadataChanges: true }`.
 * Without that flag the listener does not fire when the only thing that
 * changed is the metadata — which is precisely the moment the server
 * acknowledges the write, so a "saving" state would come up and never clear.
 * That is the one piece of this easy to get wrong, and lobbyReadyPending's
 * tests check for the flag on all six screens.
 *
 * ── WHAT IT DOES NOT DO ─────────────────────────────────────────────────────
 *
 * It does not keep its own copy of "am I ready". The room document is the
 * answer to that and a second copy would be a third thing to disagree. All
 * this adds is whether the last press is still in flight, and whether the one
 * before it was refused outright.
 */
export function useRoomReady({ roomCollection, roomId, uid, ready, pending }) {
  const [refused, setRefused] = useState(false);
  /**
   * ── A SECOND PRESS WHILE THE FIRST IS IN FLIGHT IS IGNORED ────────────────
   *
   * "When playing Word Hunt, anyone that joins the host tends to having to
   * ready up twice for them actually to be ready on the host's screen."
   *
   * This is a TOGGLE, and that is the whole of it: press one writes `true`,
   * and any press after it writes the opposite of whatever it reads. A player
   * who taps, sees nothing move on the host's screen yet, and taps again has
   * just written `false` — so they are back where they started, and the third
   * tap is the one that appears to work. From the chair it is "I have to ready
   * up twice"; in the document it is ready, un-ready, ready.
   *
   * A phone makes that easy in two ways. The round trip is a few hundred
   * milliseconds of nothing happening on the screen you are watching (the
   * host's), and a touch that is interpreted as both a tap and a click fires
   * the handler twice with one finger.
   *
   * So a press while one is already on its way does nothing at all. It cannot
   * be "queue the opposite" — that is the bug — and it cannot be a disabled
   * button either, because a control that goes dead for a third of a second
   * reads as broken and gets hit harder. Deliberately un-readying still works:
   * the guard lifts the moment the write lands.
   *
   * A ref rather than state, because two clicks in the same frame would both
   * see the old value of a state variable, which is exactly the case this is
   * for.
   */
  const inFlight = useRef(false);
  const isReady = ready?.[uid] === true;

  const toggle = useCallback(async () => {
    if (!uid || !roomId || inFlight.current) return;
    inFlight.current = true;
    setRefused(false);
    try {
      const landed = await setLobbyReady(roomCollection, roomId, uid, !isReady);
      /**
       * Only on a refusal. A write that is merely slow is `pending`, not
       * failed, and telling somebody their tap was rejected while it is still
       * on its way would be its own kind of lie.
       *
       * `=== false` and not `!landed`, because there is a third answer. A
       * room that has been CLOSED refuses the write too — Firestore denies an
       * update to a document that is not there, see setLobbyReady's header —
       * and resolves to `null`. The banner for that case reads "check your
       * connection and tap again", which is wrong twice over: the connection
       * is fine and there is nothing left to tap. The screen is already about
       * to say "The host closed the room", which is the true sentence.
       */
      if (landed === false) setRefused(true);
    } finally {
      // `finally`, so a throw cannot leave the button permanently deaf —
      // which would turn a one-off failure into a player who can never ready
      // up again without reloading.
      inFlight.current = false;
    }
  }, [roomCollection, roomId, uid, isReady]);

  return {
    isReady,
    toggle,
    /** The press is on the device but not yet on the server. */
    saving: !!pending,
    /** The press was refused twice. The room never saw it. */
    refused,
  };
}
