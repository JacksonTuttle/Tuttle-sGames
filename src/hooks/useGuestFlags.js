/**
 * useGuestFlags.js — which players in a list are guests.
 *
 * A lobby row only carries what the room doc stored (uid, name, photo), and
 * guest-ness lives on the player's profile, so it has to be looked up. Used
 * to hide "Add Friend" on guests: sendFriendRequest refuses them anyway, but
 * a button that always fails is worse than no button.
 *
 * @param {{ uid: string, isAI?: boolean }[]} players
 * @returns {Record<string, boolean>} uid -> true when that player is a guest
 */
import { useState, useEffect } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { isGuestProfile } from '../utils/social/guest';

const NO_FLAGS = {};

export function useGuestFlags(players) {
  const [flags, setFlags] = useState(NO_FLAGS);

  // Same joined-key trick as useWinStreaks: a fresh array every render would
  // re-run this effect forever.
  const uids = (players || []).filter(p => p && !p.isAI).map(p => p.uid).join(',');

  useEffect(() => {
    // Nothing to look up. Clearing state here would mean a setState in the
    // effect body and an extra render; returning the empty map below does
    // the same job without one.
    if (!uids) return undefined;
    let cancelled = false;
    const list = uids.split(',');
    Promise.all(list.map(uid =>
      getDoc(doc(db, 'users', uid))
        .then(snap => isGuestProfile(snap.data()))
        .catch(() => false)))          // unreadable ⇒ assume member; the
      .then(results => {               // write path still re-checks
        if (cancelled) return;
        const next = {};
        list.forEach((uid, i) => { next[uid] = results[i]; });
        setFlags(next);
      });
    return () => { cancelled = true; };
  }, [uids]);

  return uids ? flags : NO_FLAGS;
}
