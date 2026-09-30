/**
 * Steady — hold the button, let go while the meter is inside the band.
 *
 * The inverse of the lockpick: there the needle moves and you wait, here you
 * start it and have to stop it. That makes it the one trial where the skill is
 * in the RELEASE, so a player who has learned to tap early on the lockpick has
 * to unlearn it.
 */
import { useState, useEffect, useRef } from 'react';
import { steadyBand } from '../../../../utils/turtle/escapeTrials';

export default function Steady({ hardness, onDone }) {
  const [band] = useState(() => steadyBand(hardness, Math.random()));
  const [held, setHeld] = useState(false);
  const fillRef = useRef(null);
  const startRef = useRef(0);
  const rafRef = useRef(0);
  const doneRef = useRef(false);

  // The meter is driven straight onto the node, like the lockpick's needle:
  // sixty re-renders a second is the game being wrong, not a performance nit.
  useEffect(() => {
    if (!held) return undefined;
    startRef.current = performance.now();
    const step = () => {
      const at = Math.min(1, (performance.now() - startRef.current) / band.ms);
      if (fillRef.current) fillRef.current.style.width = `${at * 100}%`;
      // Ran off the end without letting go - that is a miss, and it has to be
      // judged here rather than waiting for a release that may never come.
      if (at >= 1) {
        if (!doneRef.current) { doneRef.current = true; onDone(false); }
        return;
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [held, band.ms, onDone]);

  const press = () => { if (!doneRef.current) setHeld(true); };
  const release = () => {
    if (doneRef.current || !held) return;
    doneRef.current = true;
    cancelAnimationFrame(rafRef.current);
    const at = Math.min(1, (performance.now() - startRef.current) / band.ms);
    onDone(at >= band.lo && at <= band.hi);
  };

  return (
    <>
      <div className="tt-trial-say">{held ? 'Let go in the band!' : 'Hold the rope down.'}</div>
      <div className="tt-bar-track">
        <div className="tt-bar-zone"
          style={{ left: `${band.lo * 100}%`, width: `${band.width * 100}%` }} />
        <div className="tt-trial-fill tt-trial-steady" ref={fillRef} />
      </div>
      <button className="tt-btn tt-primary tt-escape-tap"
        onPointerDown={press} onPointerUp={release} onPointerLeave={release}>
        {held ? 'Release!' : 'Hold'}
      </button>
    </>
  );
}
