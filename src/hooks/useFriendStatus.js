import { useState, useEffect } from 'react';
import { listenFriendUids, listenIncomingRequests, listenOutgoingRequests } from '../utils/social/friends';

// Streams the current user's friend list and any pending (incoming or
// outgoing) friend-request uids, so callers can show "Add Friend" only for
// strangers and "Pending" for requests already in flight.
export function useFriendStatus(uid) {
  const [friendUids, setFriendUids] = useState([]);
  const [pendingUids, setPendingUids] = useState(new Set());

  useEffect(() => {
    if (!uid) { setFriendUids([]); setPendingUids(new Set()); return; }
    let incoming = [];
    let outgoing = [];
    const recompute = () => setPendingUids(new Set([
      ...incoming.map(r => r.fromUid),
      ...outgoing.map(r => r.toUid),
    ]));
    const unsubs = [
      listenFriendUids(uid, setFriendUids),
      listenIncomingRequests(uid, list => { incoming = list; recompute(); }),
      listenOutgoingRequests(uid, list => { outgoing = list; recompute(); }),
    ];
    return () => unsubs.forEach(u => u());
  }, [uid]);

  return { friendUids, pendingUids };
}
