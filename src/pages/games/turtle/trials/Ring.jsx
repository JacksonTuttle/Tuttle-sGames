/**
 * Ring — a ring closes onto a mark; tap as they meet.
 *
 * Timing again, but radial rather than along a bar, and that matters more than
 * it sounds: the lockpick can be played on rhythm with your eyes half shut
 * because a constant sweep is predictable. A ring that closes once gives you
 * one moment and no beat to count.
 */
import { useState, useEffect, useRef } from 'react';
import { ringTiming } from '../../../../utils/turtle/escapeTrials';
import { useReady } from './useReady';

/**
 * How big the ring starts, as a multiple of the mark.
 *
 * THREE, NOT FOUR. At four it was 184px on a 46px mark inside a 150px stage -
 * so the first third of every close happened outside the box, clipped, which
 * is the huge green arc running off both edges in the report's screenshot. It
 * now starts just inside the stage and closes onto the mark in view.
 */
const START_SCALE = 3;

export default function Ring({ hardness, onDone }) {
  const [t] = useState(() => ringTiming(hardness));
  const ready = useReady();
  const ringRef = useRef(null);
  const startRef = useRef(0);
  const rafRef = useRef(0);
  const doneRef = useRef(false);

  useEffect(() => {
    if (!ready) return undefined;
    startRef.current = performance.now();
    const step = () => {
      const at = (performance.now() - startRef.current) / t.ms;
      // Closes from four times the mark's size down to nothing. Past 1 it has
      // gone through - a miss, judged here so a player who never taps still
      // gets an answer.
      if (at >= 1 + t.slack) {
        if (!doneRef.current) { doneRef.current = true; onDone(false); }
        return;
      }
      if (ringRef.current) {
        ringRef.current.style.transform =
          `scale(${Math.max(0.05, START_SCALE - at * (START_SCALE - 1))})`;
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [ready, t.ms, t.slack, onDone]);

  const tap = () => {
    // Before the beat there is nothing to judge: a tap now is somebody
    // reading, not answering, and judging it would be the bug this fixes.
    if (doneRef.current || !ready) return;
    doneRef.current = true;
    cancelAnimationFrame(rafRef.current);
    const at = (performance.now() - startRef.current) / t.ms;
    onDone(Math.abs(at - 1) <= t.slack);
  };

  return (
    <>
      {/* The blurb above the trial already says what to do. This line says
          what is HAPPENING, which is the only thing worth a second line. */}
      <div className="tt-trial-say">{ready ? 'Now!' : 'Ready...'}</div>
      <div className="tt-trial-ring-stage">
        <div className="tt-trial-mark" />
        <div className="tt-trial-ring" ref={ringRef}
          style={{ transform: `scale(${START_SCALE})` }} />
      </div>
      <button className="tt-btn tt-primary tt-escape-tap" onPointerDown={tap} disabled={!ready}>
        Now!
      </button>
    </>
  );
}
