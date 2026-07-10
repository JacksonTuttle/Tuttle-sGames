/**
 * usePlaytimeTracker.js — credits a user's total time on the site.
 *
 * Mounted once at the app root (not per-page) so it keeps ticking no matter
 * which page or game the user is on — unlike the presence heartbeat, which
 * only runs while HomePage is mounted. Only counts time while the tab is
 * actually visible, so a forgotten background tab doesn't inflate the total.
 */
import { useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase';
import { bumpPlaytime } from '../utils/playtime';

const TICK_MS = 60_000;

export function usePlaytimeTracker() {
  useEffect(() => {
    let uid = null;
    const unsubAuth = onAuthStateChanged(auth, user => { uid = user?.uid || null; });

    const id = setInterval(() => {
      if (uid && document.visibilityState === 'visible') {
        bumpPlaytime(uid, TICK_MS / 1000);
      }
    }, TICK_MS);

    return () => { unsubAuth(); clearInterval(id); };
  }, []);
}
