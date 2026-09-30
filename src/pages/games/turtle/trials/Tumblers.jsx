/**
 * Tumblers — three pins fall at their own speeds; catch each in its slot.
 *
 * The lockpick asks for one moment. This asks for three in a row without a
 * reset between them, so a player who catches the first two and rushes the
 * third loses the lot - which is a different kind of nerve from a single tap.
 */
import { useState, useEffect, useRef } from 'react';
import { tumblerSpeeds } from '../../../../utils/turtle/escapeTrials';
import { useReady } from './useReady';

export default function Tumblers({ hardness, onDone }) {
  const [speeds] = useState(() => tumblerSpeeds(hardness));
  // The first pin reaches the slot in 725ms on a Great Voyage - gone before a
  // player who was reading the blurb has looked up. See useReady.
  const ready = useReady();
  const [pin, setPin] = useState(0);
  const barRef = useRef(null);
  const startRef = useRef(0);
  const rafRef = useRef(0);
  const doneRef = useRef(false);

  useEffect(() => {
    if (doneRef.current || !ready) return undefined;
    startRef.current = performance.now();
    const step = () => {
      const at = ((performance.now() - startRef.current) / 1000) * speeds[pin];
      if (at >= 1) {                       // fell past the slot
        if (!doneRef.current) { doneRef.current = true; onDone(false); }
        return;
      }
      if (barRef.current) barRef.current.style.top = `${at * 100}%`;
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [ready, pin, speeds, onDone]);

  const tap = () => {
    if (doneRef.current || !ready) return;
    const at = ((performance.now() - startRef.current) / 1000) * speeds[pin];
    // The slot is the bottom fifth. Generous, because there are three of them
    // and a miss on any one ends it.
    if (at < 0.78) { doneRef.current = true; cancelAnimationFrame(rafRef.current); onDone(false); return; }
    cancelAnimationFrame(rafRef.current);
    if (pin + 1 >= 3) { doneRef.current = true; onDone(true); return; }
    setPin(pin + 1);
  };

  return (
    <>
      <div className="tt-trial-say">{ready ? `Pin ${pin + 1} of 3` : 'Ready...'}</div>
      <div className="tt-trial-shaft">
        <div className="tt-trial-slot" />
        <div className="tt-trial-pin" ref={barRef} />
      </div>
      <button className="tt-btn tt-primary tt-escape-tap" onPointerDown={tap} disabled={!ready}>
        Catch
      </button>
    </>
  );
}
