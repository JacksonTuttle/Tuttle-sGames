/**
 * preferences.js — Small client-side gameplay preferences persisted in localStorage.
 *
 * These are device-local (not synced via Firestore) since they only affect how
 * this device alerts the player — there's nothing to share across devices.
 */

const TURN_ALERT_KEY = 'turnAlertEnabled';

export function getTurnAlertEnabled() {
  try {
    const stored = localStorage.getItem(TURN_ALERT_KEY);
    return stored === null ? true : stored === 'true';
  } catch {
    return true;
  }
}

export function setTurnAlertEnabled(enabled) {
  try {
    localStorage.setItem(TURN_ALERT_KEY, String(enabled));
  } catch {
    // localStorage unavailable (e.g. private browsing) — setting just won't persist
  }
}
