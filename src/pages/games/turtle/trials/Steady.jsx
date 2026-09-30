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
import { useLatest } from './useLatest';

export default function Steady({ hardness, onDone }) {
  // The parent redraws on a one-second timer, so onDone is a new function
  // every second. Held by identity here, the clock below is never restarted
  // by a render that had nothing to do with this trial. See useLatest.
  const done = useLatest(onDone);
  const [band] = useState(() => steadyBand(hardness, Math.random()));
  const [held, setHeld] = useState(false);
  const fillRef = useRef(null);
  const startRef = useRef(0);
  const rafRef = useRef(0);
  const doneRef = useRef(false);

  // The meter is driven straight onto the node, like the lockpick's needle:
  // sixty re-renders a second is the game being wrong, not a performance nit.
  useEffect(() => {
    // doneRef as well: a judged trial must not restart its clock on a later
    // render. See useLatest for the bug this whole guard belongs to.
    if (!held || doneRef.current) return undefined;
    startRef.current = performance.now();
    const step = () => {
      const at = Math.min(1, (performance.now() - startRef.current) / band.ms);
      if (fillRef.current) fillRef.current.style.width = `${at * 100}%`;
      // Ran off the end without letting go - that is a miss, and it has to be
      // judged here rather than waiting for a release that may never come.
      if (at >= 1) {
        if (!doneRef.current) { doneRef.current = true; done(false); }
        return;
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [held, band.ms, done]);

  const press = () => { if (!doneRef.current) setHeld(true); };
  const release = () => {
    if (doneRef.current || !held) return;
    doneRef.current = true;
    cancelAnimationFrame(rafRef.current);
    const at = Math.min(1, (performance.now() - startRef.current) / band.ms);
    done(at >= band.lo && at <= band.hi);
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
