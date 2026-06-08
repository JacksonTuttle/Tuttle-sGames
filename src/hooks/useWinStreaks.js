/**
 * useWinStreaks.js — Fetches each human player's current win streak for display
 * in the lobby (e.g. a 🔥 badge next to their name).
 *
 * @param {{ uid: string, isAI?: boolean }[]} players
 * @returns {Record<string, number>} map of uid -> current streak (0 if none/unknown)
 */

import { useState, useEffect } from 'react';
import { fetchWinStreak } from '../utils/winStreak';

export function useWinStreaks(players) {
  const [streaks, setStreaks] = useState({});

  const uids = players.filter(p => !p.isAI).map(p => p.uid).join(',');

  useEffect(() => {
    if (!uids) { setStreaks({}); return; }
    let cancelled = false;
    const list = uids.split(',');
    Promise.all(list.map(uid => fetchWinStreak(uid))).then(results => {
      if (cancelled) return;
      const next = {};
      list.forEach((uid, i) => { next[uid] = results[i]; });
      setStreaks(next);
    });
    return () => { cancelled = true; };
  }, [uids]);

  return streaks;
}
