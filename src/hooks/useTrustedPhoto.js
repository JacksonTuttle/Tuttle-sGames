/**
 * useTrustedPhoto.js — a profile photo, from the one document a server writes.
 *
 * See photoDirectory.js for why photos are looked up by uid instead of read
 * from the copies scattered through room documents, chat messages and
 * leaderboard entries.
 *
 * ── WHY useSyncExternalStore AND NOT useState + useEffect ───────────────────
 *
 * The obvious version — `useState(null)` plus an effect that fetches and calls
 * setState — has two problems here. It sets state during an effect, which is
 * the single largest category in this repo's lint baseline and not something
 * to add more of; and it starts every avatar at null even when the photo is
 * already in the cache, so scrolling a leaderboard makes every row flash from
 * initials to picture again.
 *
 * useSyncExternalStore is the primitive for exactly this: a cache that lives
 * outside React, read synchronously during render, with a subscription for
 * when it changes.
 */
import { useCallback, useSyncExternalStore } from 'react';
import { photoFor, watchPhoto } from '../utils/social/photoDirectory';

/** @param {string|null|undefined} uid @returns {string|null} */
export function useTrustedPhoto(uid) {
  const subscribe = useCallback((onChange) => watchPhoto(uid, onChange), [uid]);
  // getSnapshot returns a string or null — a primitive, so React's identity
  // check is a value comparison and this cannot loop.
  const get = useCallback(() => photoFor(uid), [uid]);
  return useSyncExternalStore(subscribe, get, get);
}
