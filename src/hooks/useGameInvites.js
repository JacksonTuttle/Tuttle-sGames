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
export function useGameInvites(uid) {
  const [invites, setInvites] = useState([]);
  const rawRef = useRef([]);

  const refresh = useCallback(async () => {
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
    setInvites(valid);
  }, []);

  useEffect(() => {
    if (!uid) { setInvites([]); rawRef.current = []; return; }
    const unsub = listenGameInvites(uid, (raw) => {
      rawRef.current = raw;
      refresh();
    });
    return unsub;
  }, [uid, refresh]);

  useEffect(() => {
    if (!uid) return;
    const id = setInterval(refresh, RECHECK_INTERVAL_MS);
    return () => clearInterval(id);
  }, [uid, refresh]);

  return invites;
}
