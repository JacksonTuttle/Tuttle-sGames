import { useState, useEffect } from 'react';
import { listenFriendUids, listenIncomingRequests, listenOutgoingRequests } from '../utils/social/friends';

// Streams the current user's friend list and any pending (incoming or
// outgoing) friend-request uids, so callers can show "Add Friend" only for
// strangers and "Pending" for requests already in flight.
/**
 * Nobody, for a signed-out caller. Module-level so the identity is stable —
 * a `new Set()` per render would restart every effect keyed on pendingUids.
 */
const NO_FRIENDS = Object.freeze([]);
const NO_PENDING = new Set();

export function useFriendStatus(uid) {
  // Stamped with the uid the lists belong to. The reset used to be a setState
  // inside the effect, which is a frame too late in the case that matters:
  // signing out, or switching account, left ONE render returning the previous
  // user's friend list — so for that frame the app would have shown somebody
  // else's friends, and offered "Message" against them.
  const [owner, setOwner] = useState(null);
  const [friendUids, setFriendUids] = useState([]);
  const [pendingUids, setPendingUids] = useState(new Set());

  useEffect(() => {
    if (!uid) return;
    let incoming = [];
    let outgoing = [];
    const recompute = () => setPendingUids(new Set([
      ...incoming.map(r => r.fromUid),
      ...outgoing.map(r => r.toUid),
    ]));
    const unsubs = [
      listenFriendUids(uid, list => { setOwner(uid); setFriendUids(list); }),
      listenIncomingRequests(uid, list => { incoming = list; setOwner(uid); recompute(); }),
      listenOutgoingRequests(uid, list => { outgoing = list; setOwner(uid); recompute(); }),
    ];
    return () => unsubs.forEach(u => u());
  }, [uid]);

  // Read as nobody until the lists in hand are the ones this uid asked for.
  return owner === uid && uid
    ? { friendUids, pendingUids }
    : { friendUids: NO_FRIENDS, pendingUids: NO_PENDING };
}
