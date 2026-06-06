/**
 * usePresence.js — Firebase "heartbeat" presence hook.
 *
 * Writes a lastSeen timestamp to the player's document in Firestore every
 * `intervalMs` milliseconds while the component is mounted. The host
 * can use these timestamps to detect disconnected players.
 *
 * @param {import('firebase/firestore').DocumentReference | null} playerDocRef
 *   Firestore ref to update. Pass null to disable (e.g. before auth resolves).
 * @param {number} [intervalMs=15000] - Heartbeat interval in milliseconds.
 */

import { useEffect } from 'react';
import { updateDoc, serverTimestamp } from 'firebase/firestore';

export function usePresence(playerDocRef, intervalMs = 15_000) {
  useEffect(() => {
    if (!playerDocRef) return;

    // Write immediately, then on each interval tick
    const write = () => updateDoc(playerDocRef, { lastSeen: serverTimestamp() }).catch(() => {});
    write();

    const id = setInterval(write, intervalMs);
    return () => clearInterval(id);
  }, [playerDocRef, intervalMs]);
}
