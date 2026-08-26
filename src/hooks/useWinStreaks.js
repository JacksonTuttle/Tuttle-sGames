/**
 * useWinStreaks.js — Fetches each human player's current win streak for display
 * in the lobby (e.g. a 🔥 badge next to their name).
 *
 * @param {{ uid: string, isAI?: boolean }[]} players
 * @returns {Record<string, number>} map of uid -> current streak (0 if none/unknown)
 */

import { useState, useEffect } from 'react';
import { fetchWinStreak } from '../utils/winStreak';

/** No streaks. Module-level so an empty result keeps a stable identity. */
const NONE = Object.freeze({});

export function useWinStreaks(players) {
  // Stamped with the player list the map was fetched for, rather than cleared
  // by a setState inside the effect — which runs a frame after the render that
  // already returned the OLD map for the NEW players. In a lobby that meant a
  // 🔥 badge briefly sitting next to somebody who had just sat down.
  const [streaks, setStreaks] = useState({ for: '', map: NONE });

  const uids = players.filter(p => !p.isAI).map(p => p.uid).join(',');

  useEffect(() => {
    if (!uids) return;
    let cancelled = false;
    const list = uids.split(',');
    Promise.all(list.map(uid => fetchWinStreak(uid))).then(results => {
      if (cancelled) return;
      const next = {};
      list.forEach((uid, i) => { next[uid] = results[i]; });
      setStreaks({ for: uids, map: next });
    });
    return () => { cancelled = true; };
  }, [uids]);

  // Read as empty until the map in hand is the one these players asked for.
  return streaks.for === uids && uids ? streaks.map : NONE;
}
