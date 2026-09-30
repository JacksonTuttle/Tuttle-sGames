/**
 * useLatest — a callback whose IDENTITY never changes, so an animation effect
 * that depends on it is never torn down and restarted.
 *
 * ── THE REPORT, AND IT WAS EVERY TIMED TRIAL AT ONCE ────────────────────────
 *
 * "These games are broken", with the admin sandbox open: Three tumblers
 * showing "Fumbled it" with the pin still at the TOP of the shaft, and Against
 * the current rolling rocks past the turtle for ever without ever reaching a
 * verdict.
 *
 * Every timed trial held its clock like this:
 *
 *     useEffect(() => {
 *       startRef.current = performance.now();
 *       ...requestAnimationFrame loop...
 *       return () => cancelAnimationFrame(rafRef.current);
 *     }, [ready, run, gaps, onDone]);        // <- onDone
 *
 * `onDone` is written as an inline arrow by both parents — TrialSandbox and
 * EscapeGame — so it is a NEW FUNCTION on every render of that parent. Putting
 * it in the dependency array means the effect is torn down and re-created every
 * time the parent renders for any reason at all, and the first line of the new
 * effect is `startRef.current = performance.now()`.
 *
 * THE CLOCK RESTARTS AT ZERO. And the parent here is TurtleTycoonGame, which
 * runs `setInterval(() => setNow(Date.now()), 1000)` to redraw the satchel
 * countdown — so on the real screen every timed trial was being reset to its
 * first frame ONCE A SECOND, for ever.
 *
 * Measured in a real browser, band 3, parent ticking once a second: the
 * tumbler pin never got past 26% of its fall in six and a half seconds. It has
 * to reach 64% to be catchable. No verdict ever fired. With the tick removed
 * the same trial reached 89% and resolved in 2.8s. Every trial whose run is
 * longer than a second — which is all of them — was literally unwinnable, and
 * a tap read a clock that had just restarted, which is why the screenshot
 * shows "Fumbled it" under a pin sitting at the top.
 *
 * ── WHY THE TESTS SAID IT WAS FINE ──────────────────────────────────────────
 *
 * Because they render `<Trial onDone={() => {}} />` directly, and a test's
 * parent never re-renders. The whole failure lives in the relationship between
 * the trial and a parent that redraws, and nothing was modelling a parent that
 * redraws. trialTicking.test.jsx now does exactly that, and it is the only
 * thing in this repo that would have caught it.
 *
 * ── THE FIX ─────────────────────────────────────────────────────────────────
 *
 * Hold the callback in a ref, keep the ref current, and hand back a wrapper
 * that is created once. The trial then depends on its real inputs only, and a
 * parent may re-render as often as it likes without touching the clock.
 *
 * Deliberately NOT solved by removing onDone from the dependency array and
 * silencing the lint rule: that leaves the effect closing over a stale
 * callback, which is the bug this pattern exists to avoid and the reason the
 * rule is there. The ref is what makes the omission correct rather than
 * merely quiet.
 */
import { useRef, useEffect, useCallback } from 'react';

export function useLatest(fn) {
  const ref = useRef(fn);
  // Assigned in an effect rather than during render: writing a ref while
  // rendering is what `react-hooks` flags as "Cannot access refs during
  // render", and this repo already carries a backlog of those.
  useEffect(() => { ref.current = fn; });
  // Created once, so it is safe in a dependency array for the life of the
  // component — which is the entire point.
  return useCallback((...args) => ref.current?.(...args), []);
}
