/**
 * useRestartKey — the R key, for anyone racing with a keyboard.
 *
 * "If someone were to press the letter R on the practice attempts for the
 * daily racer, make it like a restart." The racer is driven by the joystick
 * (a mouse on a desktop), and there was no key for anything; a restart meant
 * backing out to the finish screen and tapping Run Again. R is the key every
 * time-trial game uses for it.
 *
 * Only while `active`, so the listener is not on the window for the whole
 * app. Ignored with a modifier held (Cmd-R is the browser's reload, and a
 * restart that swallowed it would be a nasty surprise) and while typing in a
 * field (the leaderboard has a name box). What a restart MEANS - whether it
 * counts, whether it is allowed - is the caller's; see practiceRestart in
 * dailyRacer/utils/restart.js.
 */
import { useEffect } from 'react';

const typing = (t) => !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);

export function useRestartKey(onRestart, { active = true } = {}) {
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => {
      if (e.key !== 'r' && e.key !== 'R') return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (typing(e.target)) return;
      e.preventDefault();
      onRestart();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, onRestart]);
}
