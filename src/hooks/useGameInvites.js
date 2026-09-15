import { useState, useEffect, useRef, useCallback } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { listenGameInvites, dismissGameInvite } from '../utils/social/friends';
import { GAME_INFO } from '../utils/gameInfo';

const INVITE_TTL_MS = 60_000;
const RECHECK_INTERVAL_MS = 5_000;

/**
 * Streams pending game invites for `uid`, filtering out (and cleaning up)
 * any that have gone stale:
 *  - older than 60 seconds
 *  - pointing at a room that's already started ('playing'), ended
 *    ('cancelled'), or no longer exists
 */
/** No invites. Module-level so an empty result keeps a stable identity — the
 *  caller pops a toast for anything new in this list, and a fresh [] every
 *  render would restart that comparison. */
const NONE = Object.freeze([]);

/**
 * @param uid      whose invites
 * @param onFresh  optional; called with the valid list each time the LISTENER
 *                 delivers (not on the periodic re-check), from outside
 *                 render. GlobalGameToast diffs it against what it has seen
 *                 to pop a toast for a new invite - a subscription callback,
 *                 where an effect on the returned list would be a setState
 *                 inside an effect body.
 */
export function useGameInvites(uid, onFresh) {
  const onFreshRef = useRef(onFresh);
  useEffect(() => { onFreshRef.current = onFresh; }, [onFresh]);
  // Stamped with the uid the invites were streamed for. The reset used to be a
  // setState inside the effect, a frame after the render that already returned
  // the PREVIOUS account's invites — and HomePage toasts anything new in this
  // list, so on a sign-out or account switch it could announce "so-and-so
  // invited you" to the person who had just signed in.
  const [invites, setInvites] = useState({ for: null, list: NONE });
  const rawRef = useRef([]);
  const ownerRef = useRef(null);

  const refresh = useCallback(async (fromListener = false) => {
    const now = Date.now();
    const valid = [];
    for (const inv of rawRef.current) {
      const createdMs = inv.createdAt?.toDate?.().getTime() ?? now;
      if (now - createdMs > INVITE_TTL_MS) {
        dismissGameInvite(inv.id).catch(() => {});
        continue;
      }

      const info = GAME_INFO[inv.game];
      if (info) {
        try {
          const snap = await getDoc(doc(db, info.collection, inv.roomCode));
          if (!snap.exists() || snap.data().status !== 'waiting') {
            dismissGameInvite(inv.id).catch(() => {});
            continue;
          }
        } catch {
          // Couldn't verify the room (offline, etc.) — keep it for now.
        }
      }

      valid.push(inv);
    }
    setInvites({ for: ownerRef.current, list: valid });
    if (fromListener) onFreshRef.current?.(valid);
  }, []);

  useEffect(() => {
    if (!uid) return;
    ownerRef.current = uid;
    const unsub = listenGameInvites(uid, (raw) => {
      rawRef.current = raw;
      refresh(true);
    });
    // rawRef is cleared on the way OUT rather than on the way in, so a late
    // refresh() from the outgoing listener cannot republish the old account's
    // invites under the new one's uid.
    return () => { unsub(); rawRef.current = []; };
  }, [uid, refresh]);

  useEffect(() => {
    if (!uid) return;
    const id = setInterval(() => refresh(false), RECHECK_INTERVAL_MS);
    return () => clearInterval(id);
  }, [uid, refresh]);

  // Read as nothing until the list in hand is the one this uid asked for.
  return invites.for === uid && uid ? invites.list : NONE;
}
