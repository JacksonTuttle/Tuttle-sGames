/**
 * preferences.js — Small client-side gameplay preferences persisted in localStorage.
 *
 * These are device-local (not synced via Firestore) since they only affect how
 * this device alerts the player — there's nothing to share across devices.
 */

const SOUND_KEY = 'soundEnabled';

/** App-wide sound switch — gates every sound effect and the turn alert. */
export function getSoundEnabled() {
  try {
    const stored = localStorage.getItem(SOUND_KEY);
    return stored === null ? true : stored === 'true';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled) {
  try {
    localStorage.setItem(SOUND_KEY, String(enabled));
  } catch {
    // localStorage unavailable (e.g. private browsing) — setting just won't persist
  }
}
