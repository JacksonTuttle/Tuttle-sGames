/**
 * Current — steer him up through the gaps without touching a rock.
 *
 * The hardest trial, and the only one that lasts more than a moment: the rocks
 * keep coming for several seconds and one touch ends it. Band 5, so it only
 * ever appears on the grand roads - which is the point, because those are the
 * ones whose whole design is that being captured should frighten you.
 */
import { useState, useEffect, useRef } from 'react';
import { currentRun } from '../../../../utils/turtle/escapeTrials';
import { useReady } from './useReady';

export default function Current({ hardness, onDone }) {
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
    if (!ready) return undefined;
    startRef.current = performance.now();
    const step = () => {
      const elapsed = (performance.now() - startRef.current) / 1000;
      const travelled = elapsed * run.speed;
      const idx = Math.floor(travelled);
      if (idx >= run.rocks) {
        if (!doneRef.current) { doneRef.current = true; onDone(true); }
        return;
      }
      // The moment a rock row crosses him: judged once per row, on the way
      // past, rather than every frame - a per-frame test would call the same
      // rock a hit several times and read as one touch ending it twice.
      if (idx >= passedRef.current) {
        const within = travelled - idx;
        if (within > 0.5) {
          const lo = gaps[idx];
          const inGap = xRef.current >= lo && xRef.current <= lo + run.gap;
          passedRef.current = idx + 1;
          if (!inGap) { doneRef.current = true; onDone(false); return; }
        }
      }
      if (rowRef.current) {
        rowRef.current.style.transform = `translateY(${(1 - (travelled % 1)) * 100}%)`;
      }
      setRow(r => (r === idx ? r : idx));
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [ready, run, gaps, onDone]);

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
        <div className="tt-trial-rocks" ref={rowRef}>
          <div className="tt-trial-rock" style={{ width: `${lo * 100}%` }} />
          <div className="tt-trial-rock tt-trial-rock-r"
            style={{ width: `${(1 - lo - run.gap) * 100}%` }} />
        </div>
        <div className="tt-trial-swimmer" style={{ left: `${x * 100}%` }}>🐢</div>
      </div>
    </>
  );
}
