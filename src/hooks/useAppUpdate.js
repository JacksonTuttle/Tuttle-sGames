/**
 * useAppUpdate — asks the server whether a newer build exists.
 *
 * Checks on mount, whenever the app comes back to the foreground, and on a
 * slow timer while it stays open. The foreground check is the one that matters
 * on a phone: the app is almost never open, so "when you next look at it" is
 * very nearly the only moment worth asking.
 *
 * It reports and never acts. Reloading the page out from under somebody
 * halfway through a hand of Golf or a lockpick would be a worse bug than the
 * stale build it was trying to cure.
 */
import { useState, useEffect } from 'react';
import {
  CURRENT_VERSION, CHECK_EVERY_MS, fetchDeployedVersion, updateAvailable,
} from '../utils/appVersion';

export function useAppUpdate() {
  const [ready, setReady] = useState(null);   // the newer version, once seen

  useEffect(() => {
    let live = true;

    const check = async () => {
      const deployed = await fetchDeployedVersion();
      if (!live) return;
      // Latches. Once a newer build is known to exist it does not stop
      // existing because a later check timed out.
      if (updateAvailable(deployed, CURRENT_VERSION)) setReady(deployed);
    };

    check();
    const id = setInterval(check, CHECK_EVERY_MS);
    const onShow = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onShow);

    return () => {
      live = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, []);

  return ready;
}
