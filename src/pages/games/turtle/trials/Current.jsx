/**
 * Current — steer him up through the gaps without touching a rock.
 *
 * The hardest trial, and the only one that lasts more than a moment: the rocks
 * keep coming for several seconds and one touch ends it. Band 5, so it only
 * ever appears on the grand roads - which is the point, because those are the
 * ones whose whole design is that being captured should frighten you.
 */
import { useState, useEffect, useRef } from 'react';
import { currentRun, rockTopPct, ROCK_CROSS } from '../../../../utils/turtle/escapeTrials';
import { useReady } from './useReady';
import { useLatest } from './useLatest';

export default function Current({ hardness, onDone }) {
  // The parent redraws on a one-second timer, so onDone is a new function
  // every second. Held by identity here, the clock below is never restarted
  // by a render that had nothing to do with this trial. See useLatest.
  const done = useLatest(onDone);
  const [run] = useState(() => currentRun(hardness));
  // The gaps are laid out once, up front - the same rule the lockpick's target
  // follows, for the same reason.
  const [gaps] = useState(() =>
    Array.from({ length: run.rocks }, () => 0.1 + Math.random() * (0.9 - run.gap)));
  const [x, setX] = useState(0.5);
  // WHICH ROW IS IN FRONT OF HIM, held in state rather than recomputed during
  // render. It used to read performance.now() in the render body to work out
  // which gap to draw, which is an impure render: React is free to re-run it
  // whenever it likes, and the rocks would jump to a different gap without a
  // frame having passed. The loop below is the only thing that moves it.
  const [row, setRow] = useState(0);
  // The rocks do not start coming until the player has read what to do.
  const ready = useReady();
  const stageRef = useRef(null);
  const rowRef = useRef(null);
  const xRef = useRef(0.5);
  const rafRef = useRef(0);
  const startRef = useRef(0);
  const doneRef = useRef(false);
  const passedRef = useRef(0);

  useEffect(() => {
    // doneRef as well as ready: a trial that has already been judged must not
    // start its rocks up again on a later render. Without it a lost run kept
    // rolling rows behind the verdict for ever, because passedRef is not reset
    // so nothing was ever judged a second time either.
    if (!ready || doneRef.current) return undefined;
    startRef.current = performance.now();
    const step = () => {
      const elapsed = (performance.now() - startRef.current) / 1000;
      const travelled = elapsed * run.speed;
      const idx = Math.floor(travelled);
      if (idx >= run.rocks) {
        if (!doneRef.current) { doneRef.current = true; done(true); }
        return;
      }
      // The moment a rock row crosses him: judged once per row, on the way
      // past, rather than every frame - a per-frame test would call the same
      // rock a hit several times and read as one touch ending it twice.
      if (idx >= passedRef.current) {
        const within = travelled - idx;
        // ROCK_CROSS, not a half: the row is level with him about three
        // quarters of the way through its travel, and judging at the halfway
        // point meant judging a collision that had not happened yet and would
        // happen off screen when it did. Derived beside the drawing.
        if (within > ROCK_CROSS) {
          const lo = gaps[idx];
          const inGap = xRef.current >= lo && xRef.current <= lo + run.gap;
          passedRef.current = idx + 1;
          if (!inGap) { doneRef.current = true; done(false); return; }
        }
      }
      // `top`, NOT `transform: translateY(%)`. A percentage in a transform is
      // a percentage of the ELEMENT, so the old line moved a 26px row by 26px
      // at the top of a 170px stage - and upwards, away from him. `top` on an
      // absolutely positioned child resolves against the stage, which is the
      // distance the rocks are supposed to travel. See rockTopPct.
      if (rowRef.current) {
        rowRef.current.style.top = `${rockTopPct(travelled % 1)}%`;
      }
      setRow(r => (r === idx ? r : idx));
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [ready, run, gaps, done]);

  // Dragging rather than buttons: a thumb already on the screen can steer
  // without looking for a control, and the stage is the full width.
  const steer = (e) => {
    if (doneRef.current || !stageRef.current) return;
    const box = stageRef.current.getBoundingClientRect();
    const at = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    xRef.current = at;
    setX(at);
  };

  const lo = gaps[Math.min(run.rocks - 1, row)] ?? 0.3;
  return (
    <>
      <div className="tt-trial-say">{ready ? 'Slide him through!' : 'Ready...'}</div>
      <div className="tt-trial-stage" ref={stageRef}
        onPointerDown={steer} onPointerMove={steer}>
        {/* Starts off the top of the stage rather than at top:0, so the row
            is not sitting in view during the beat before it moves. */}
        <div className="tt-trial-rocks" ref={rowRef} style={{ top: `${rockTopPct(0)}%` }}>
          <div className="tt-trial-rock" style={{ width: `${lo * 100}%` }} />
          <div className="tt-trial-rock tt-trial-rock-r"
            style={{ width: `${(1 - lo - run.gap) * 100}%` }} />
        </div>
        <div className="tt-trial-swimmer" style={{ left: `${x * 100}%` }}>🐢</div>
      </div>
    </>
  );
}
