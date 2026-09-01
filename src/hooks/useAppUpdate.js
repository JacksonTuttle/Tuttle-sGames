/**
 * useAppUpdate — asks the server whether a newer build exists.
 *
 * Checks on mount, whenever the app comes back to the foreground, whenever the
 * player moves to another screen, and on a slow timer while it stays open.
 *
 * ── WHY NAVIGATION WAS ADDED ────────────────────────────────────────────────
 *
 * The first three were mount, foreground and a fifteen-minute poll. That is the
 * right shape for a phone that is opened, used and put down — and it is exactly
 * wrong for how this app is played, which is one long sitting moving between
 * games without ever backgrounding it. Five releases went out in about an hour
 * while the owner was playing and their phone stayed on the build it started
 * with through all of them; three of the bugs reported in that hour were
 * already fixed and live. The foreground trigger never fired because the app
 * was never backgrounded, and the poll is slower than releases land.
 *
 * A route change is the signal that was already there and unused. It happens
 * constantly during play, it means the person is between things rather than
 * mid-hand, and version.json is a couple of dozen bytes. Throttled by
 * dueForCheck so a burst of tapping is still one request.
 *
 * It reports and never acts. Reloading the page out from under somebody
 * halfway through a hand of Golf or a lockpick would be a worse bug than the
 * stale build it was trying to cure.
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import {
  CURRENT_VERSION, CHECK_EVERY_MS, fetchDeployedVersion, updateAvailable,
  dueForCheck,
} from '../utils/appVersion';

export function useAppUpdate() {
  const [ready, setReady] = useState(null);   // the newer version, once seen
  const liveRef = useRef(true);
  const lastAtRef = useRef(0);
  const { pathname } = useLocation();

  const check = useCallback(async ({ force = false } = {}) => {
    // The throttle is checked BEFORE the request and stamped before awaiting,
    // so several triggers landing in the same tick make one call rather than
    // one each. The timer and the foreground both force: they are already rare,
    // and the foreground one is the most valuable check there is.
    const now = Date.now();
    if (!force && !dueForCheck(lastAtRef.current, now)) return;
    lastAtRef.current = now;

    const deployed = await fetchDeployedVersion();
    if (!liveRef.current) return;
    // Latches. Once a newer build is known to exist it does not stop
    // existing because a later check timed out.
    if (updateAvailable(deployed, CURRENT_VERSION)) setReady(deployed);
  }, []);

  useEffect(() => {
    liveRef.current = true;
    // DEFERRED BY A TICK, like every other setState-from-an-effect in this
    // repo. `check` only sets state after an await, but the lint rule cannot
    // see through the async boundary of a useCallback and reads the call as a
    // synchronous cascade. A tick makes that true rather than merely arguable.
    const first = setTimeout(() => check({ force: true }), 0);
    const id = setInterval(() => check({ force: true }), CHECK_EVERY_MS);
    const onShow = () => {
      if (document.visibilityState === 'visible') check({ force: true });
    };
    document.addEventListener('visibilitychange', onShow);

    return () => {
      liveRef.current = false;
      clearTimeout(first);
      clearInterval(id);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [check]);

  // Every screen change, throttled. Not forced — this is the trigger that can
  // fire many times a minute.
  useEffect(() => {
    const t = setTimeout(() => check(), 0);
    return () => clearTimeout(t);
  }, [pathname, check]);

  return ready;
}
