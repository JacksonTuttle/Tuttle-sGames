/**
 * Tumblers — three pins fall at their own speeds; catch each in its slot.
 *
 * The lockpick asks for one moment. This asks for three in a row without a
 * reset between them, so a player who catches the first two and rushes the
 * third loses the lot - which is a different kind of nerve from a single tap.
 */
import { useState, useEffect, useRef } from 'react';
import {
  tumblerSpeeds, pinTopPct, TUMBLER_CATCH,
} from '../../../../utils/turtle/escapeTrials';
import { useReady } from './useReady';
import { useLatest } from './useLatest';

export default function Tumblers({ hardness, onDone }) {
  // The parent redraws on a one-second timer, so onDone is a new function
  // every second. Held by identity here, the clock below is never restarted
  // by a render that had nothing to do with this trial. See useLatest.
  const done = useLatest(onDone);
  const [speeds] = useState(() => tumblerSpeeds(hardness));
  // The first pin reached the slot in 725ms on a Great Voyage - gone before a
  // player who was reading the blurb had looked up. See useReady for the beat
  // in front of it, and tumblerSpeeds for why the fall itself is slower now:
  // the catch window was 122ms, which is shorter than a person.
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
        if (!doneRef.current) { doneRef.current = true; done(false); }
        return;
      }
      // pinTopPct, not at*100: the pin's own height has to come off, or the
      // last third of the catchable window happens with the pin already past
      // the bottom of the shaft and hidden by overflow.
      if (barRef.current) barRef.current.style.top = `${pinTopPct(at)}%`;
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [ready, pin, speeds, done]);

  const tap = () => {
    if (doneRef.current || !ready) return;
    const at = ((performance.now() - startRef.current) / 1000) * speeds[pin];
    // TUMBLER_CATCH is derived from the slot's depth and the pin's height, so
    // the moment the game accepts is the moment the pin is visibly in the
    // green. It used to be the literal 0.78 while the slot's depth lived only
    // in the stylesheet - two unrelated numbers for one thing.
    if (at < TUMBLER_CATCH) {
      doneRef.current = true; cancelAnimationFrame(rafRef.current); done(false); return;
    }
    cancelAnimationFrame(rafRef.current);
    if (pin + 1 >= 3) { doneRef.current = true; done(true); return; }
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
