/**
 * Mash — "Heave!". Tap the button enough times before the rope slips.
 *
 * The gentlest trial in the set, and it exists as a contrast rather than a
 * challenge: after a run of timing puzzles, one that asks only for effort
 * reads as a breather. It is the one trial nobody can be unlucky at.
 */
import { useState, useEffect, useRef } from 'react';
import { mashTarget } from '../../../../utils/turtle/escapeTrials';
import { useReady } from './useReady';
import { useLatest } from './useLatest';

export default function Mash({ hardness, onDone }) {
  // The parent redraws on a one-second timer, so onDone is a new function
  // every second. Held by identity here, the clock below is never restarted
  // by a render that had nothing to do with this trial. See useLatest.
  const done = useLatest(onDone);
  const [target] = useState(() => mashTarget(hardness));
  const [taps, setTaps] = useState(0);
  // Three seconds is generous, but it still should not be spent reading.
  const ready = useReady();
  // The verdict is fired from a timer and from a tap, and both must not fire:
  // a ref rather than state because the timeout closes over its own render.
  const doneRef = useRef(false);

  useEffect(() => {
    // doneRef as well: a judged trial must not restart its clock on a later
    // render. See useLatest for the bug this whole guard belongs to.
    if (!ready || doneRef.current) return undefined;
    const t = setTimeout(() => {
      if (doneRef.current) return;
      doneRef.current = true;
      done(false);
    }, target.ms);
    return () => clearTimeout(t);
  }, [ready, target.ms, done]);

  const hit = () => {
    if (doneRef.current || !ready) return;
    const next = taps + 1;
    setTaps(next);
    if (next >= target.taps) { doneRef.current = true; done(true); }
  };

  const pct = Math.min(100, (taps / target.taps) * 100);
  return (
    <>
      <div className="tt-trial-say">
        {ready ? `Heave! ${target.taps - taps} more` : 'Ready...'}
      </div>
      <div className="tt-bar-track tt-trial-mash">
        <div className="tt-trial-fill" style={{ width: `${pct}%` }} />
      </div>
      <button className="tt-btn tt-primary tt-escape-tap" onPointerDown={hit} disabled={!ready}>
        Pull!
      </button>
    </>
  );
}
