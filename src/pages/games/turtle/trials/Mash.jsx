/**
 * Mash — "Heave!". Tap the button enough times before the rope slips.
 *
 * The gentlest trial in the set, and it exists as a contrast rather than a
 * challenge: after a run of timing puzzles, one that asks only for effort
 * reads as a breather. It is the one trial nobody can be unlucky at.
 */
import { useState, useEffect, useRef } from 'react';
import { mashTarget } from '../../../../utils/turtle/escapeTrials';

export default function Mash({ hardness, onDone }) {
  const [target] = useState(() => mashTarget(hardness));
  const [taps, setTaps] = useState(0);
  // The verdict is fired from a timer and from a tap, and both must not fire:
  // a ref rather than state because the timeout closes over its own render.
  const doneRef = useRef(false);

  useEffect(() => {
    const t = setTimeout(() => {
      if (doneRef.current) return;
      doneRef.current = true;
      onDone(false);
    }, target.ms);
    return () => clearTimeout(t);
  }, [target.ms, onDone]);

  const hit = () => {
    if (doneRef.current) return;
    const next = taps + 1;
    setTaps(next);
    if (next >= target.taps) { doneRef.current = true; onDone(true); }
  };

  const pct = Math.min(100, (taps / target.taps) * 100);
  return (
    <>
      <div className="tt-trial-say">Heave! {target.taps - taps} more</div>
      <div className="tt-bar-track tt-trial-mash">
        <div className="tt-trial-fill" style={{ width: `${pct}%` }} />
      </div>
      <button className="tt-btn tt-primary tt-escape-tap" onPointerDown={hit}>
        Pull!
      </button>
    </>
  );
}
