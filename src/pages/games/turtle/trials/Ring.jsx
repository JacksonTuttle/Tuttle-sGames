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

export default function Ring({ hardness, onDone }) {
  const [t] = useState(() => ringTiming(hardness));
  const ringRef = useRef(null);
  const startRef = useRef(0);
  const rafRef = useRef(0);
  const doneRef = useRef(false);

  useEffect(() => {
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
        ringRef.current.style.transform = `scale(${Math.max(0.05, 4 - at * 3)})`;
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [t.ms, t.slack, onDone]);

  const tap = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    cancelAnimationFrame(rafRef.current);
    const at = (performance.now() - startRef.current) / t.ms;
    onDone(Math.abs(at - 1) <= t.slack);
  };

  return (
    <>
      <div className="tt-trial-say">Tap as the ring closes on the mark.</div>
      <div className="tt-trial-ring-stage">
        <div className="tt-trial-mark" />
        <div className="tt-trial-ring" ref={ringRef} />
      </div>
      <button className="tt-btn tt-primary tt-escape-tap" onPointerDown={tap}>Now!</button>
    </>
  );
}
