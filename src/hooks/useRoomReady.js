import { useCallback, useState } from 'react';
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
  const isReady = ready?.[uid] === true;

  const toggle = useCallback(async () => {
    if (!uid || !roomId) return;
    setRefused(false);
    const landed = await setLobbyReady(roomCollection, roomId, uid, !isReady);
    // Only on a refusal. A write that is merely slow is `pending`, not failed,
    // and telling somebody their tap was rejected while it is still on its way
    // would be its own kind of lie.
    if (!landed) setRefused(true);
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
