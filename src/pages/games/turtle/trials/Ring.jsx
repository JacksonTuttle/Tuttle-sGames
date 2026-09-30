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
import { useLatest } from './useLatest';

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
  // The parent redraws on a one-second timer, so onDone is a new function
  // every second. Held by identity here, the clock below is never restarted
  // by a render that had nothing to do with this trial. See useLatest.
  const done = useLatest(onDone);
  const [t] = useState(() => ringTiming(hardness));
  const ready = useReady();
  /**
   * WHETHER A TAP RIGHT NOW WOULD SCORE, and it is the whole of this fix.
   *
   * The line under the blurb read 'Now!' from the instant the beat ended until
   * the ring had gone through - about 1.4 of the 1.6 seconds a close takes on
   * a Great Voyage. So the one line on screen whose job is to say what is
   * HAPPENING was shouting the word for "tap" during the 85% of the trial when
   * tapping loses a life, and the button underneath says the same word again.
   * A player doing what the screen told them could not win, which is the same
   * report as before with a different cause: the game and the picture
   * disagreed, and the picture is what people play.
   *
   * It is kept honest by being computed from the SAME expression the tap is
   * judged with, rather than from a second guess at the window.
   */
  const [live, setLive] = useState(false);
  const ringRef = useRef(null);
  const startRef = useRef(0);
  const rafRef = useRef(0);
  const doneRef = useRef(false);

  useEffect(() => {
    // doneRef as well: a judged trial must not restart its clock on a later
    // render. See useLatest for the bug this whole guard belongs to.
    if (!ready || doneRef.current) return undefined;
    startRef.current = performance.now();
    const step = () => {
      const at = (performance.now() - startRef.current) / t.ms;
      // Closes from four times the mark's size down to nothing. Past 1 it has
      // gone through - a miss, judged here so a player who never taps still
      // gets an answer.
      if (at >= 1 + t.slack) {
        // The word goes out on the way past. Without this it keeps whatever it
        // was at the last frame inside the window - which is 'Now!' - so a
        // ring that had already gone through would still be telling the player
        // to tap. Invisible in the game, because the verdict replaces the
        // screen immediately, and wrong anyway: the line's whole job is that
        // it cannot say that when it is not true.
        setLive(false);
        if (!doneRef.current) { doneRef.current = true; done(false); }
        return;
      }
      if (ringRef.current) {
        ringRef.current.style.transform =
          `scale(${Math.max(0.05, START_SCALE - at * (START_SCALE - 1))})`;
      }
      // Same test as `tap` below, so the word cannot be right about a moment
      // the judgement disagrees with. React bails out when the value has not
      // changed, so this is two renders in the life of the trial rather than
      // one per frame.
      setLive(Math.abs(at - 1) <= t.slack);
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [ready, t.ms, t.slack, done]);

  const tap = () => {
    // Before the beat there is nothing to judge: a tap now is somebody
    // reading, not answering, and judging it would be the bug this fixes.
    if (doneRef.current || !ready) return;
    doneRef.current = true;
    cancelAnimationFrame(rafRef.current);
    const at = (performance.now() - startRef.current) / t.ms;
    done(Math.abs(at - 1) <= t.slack);
  };

  return (
    <>
      {/* The blurb above the trial already says what to do. This line says
          what is HAPPENING, which is the only thing worth a second line - so
          it may only say 'Now!' when now is true. */}
      <div className={`tt-trial-say${live ? ' tt-trial-live' : ''}`}>
        {!ready ? 'Ready...' : live ? 'Now!' : 'Closing...'}
      </div>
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
