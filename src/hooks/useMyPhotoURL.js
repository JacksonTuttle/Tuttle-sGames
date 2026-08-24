/**
 * useMyPhotoURL.js — Fetches and tracks a user's profile photo URL.
 *
 * Loads the photo for `uid` on mount/uid-change. Returns a [value, setValue]
 * pair like useState so callers (e.g. EditProfile) can optimistically update
 * the photo locally after an upload.
 *
 * @param {string|null|undefined} uid
 * @returns {[string|null, (url: string|null) => void]}
 */

import { useState, useEffect } from 'react';
import { fetchUserPhotoURL } from '../utils/social/profilePhoto';

export function useMyPhotoURL(uid) {
  const [photoURL, setPhotoURL] = useState(null);

  useEffect(() => {
    if (!uid) return;
    fetchUserPhotoURL(uid).then(setPhotoURL);
  }, [uid]);

  return [photoURL, setPhotoURL];
}
