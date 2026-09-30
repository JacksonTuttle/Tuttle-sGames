/**
 * Lockpick — the original trial: a needle sweeps a bar, tap it in the green.
 *
 * Lifted out of EscapeGame whole when ten more trials arrived, and lifted
 * rather than rewritten on purpose: almost every line below is a fix for a
 * real report, and a "tidy" reimplementation would have quietly dropped them.
 * The imperative needle, the press-not-click judgement and the sub-frame
 * position all have their own notes.
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { escapeZoneAt, escapeSpeed, advanceNeedle } from '../../../../utils/turtle/turtle';

export default function Lockpick({ ctx, onDone }) {
  const { shell, equipped, lockScale, lockIndex = 0 } = ctx || {};
  const needleRef = useRef(null);
  const posRef = useRef(0);
  const dirRef = useRef(1);
  const rafRef = useRef(0);
  const lastRef = useRef(0);
  const liveRef = useRef(true);

  /**
   * The target is placed ONCE, in a lazy initialiser.
   *
   * Two things read it and they must agree exactly: the div that draws the
   * green, and the tap that judges whether you were in it. A zone rerolled
   * between those two scores you against a target it never showed you. A lazy
   * state initialiser rather than a ref filled during render, because an
   * impure call in a render body is free to be re-run whenever React likes.
   */
  const [zone] = useState(() =>
    escapeZoneAt(lockIndex, shell, Math.random(), equipped, lockScale));

  useEffect(() => {
    lastRef.current = 0;
    // Re-armed every mount: a latch only ever set false outlives the loop it
    // was meant to stop, and StrictMode's mount/teardown/remount would park
    // the needle at zero for good.
    liveRef.current = true;
    const step = (t) => {
      if (!liveRef.current) return;
      if (!lastRef.current) lastRef.current = t;
      const dt = Math.min(64, t - lastRef.current) / 1000;   // clamped, so a
      lastRef.current = t;                                   // backgrounded tab
      const nx = advanceNeedle(posRef.current, dirRef.current, // cannot teleport
        escapeSpeed(lockIndex), dt);
      posRef.current = nx.pos;
      dirRef.current = nx.dir;
      if (needleRef.current) {
        needleRef.current.style.transform = `translateX(${posRef.current * 100}%)`;
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [lockIndex]);

  useEffect(() => () => { liveRef.current = false; }, []);

  const stop = useCallback(() => {
    liveRef.current = false;
    cancelAnimationFrame(rafRef.current);
  }, []);

  /**
   * Where the needle is RIGHT NOW. posRef is written once a frame, so reading
   * it straight gives a position up to sixteen milliseconds old - a seventh of
   * the window on the hardest lock, handed away for nothing. Floored at zero
   * as well as capped: a negative gap would run the needle BACKWARDS at the
   * exact moment it is being judged.
   */
  const posNow = () => {
    if (!lastRef.current) return posRef.current;
    const gap = performance.now() - lastRef.current;
    const dt = Math.max(0, Math.min(64, gap)) / 1000;
    return advanceNeedle(posRef.current, dirRef.current, escapeSpeed(lockIndex), dt).pos;
  };

  // Starts at -Infinity, not 0: a clock that begins near zero - a fresh page,
  // any test harness - makes 0 read as "a press just happened", swallowing the
  // first keyboard tap of the attempt.
  const pressedAt = useRef(-Infinity);
  const judge = () => {
    const at = posNow();
    stop();
    onDone(at >= zone.lo && at <= zone.hi);
  };
  const onPress = () => { pressedAt.current = performance.now(); judge(); };
  const onClick = () => {
    if (performance.now() - pressedAt.current < 700) return;
    judge();
  };

  return (
    <>
      <div className="tt-bar-track">
        <div className="tt-bar-zone"
          style={{ left: `${zone.lo * 100}%`, width: `${zone.width * 100}%` }} />
        <div className="tt-bar-needle" ref={needleRef} />
      </div>
      {/* JUDGED ON PRESS, NOT ON RELEASE - the whole of "people hit the green
          and it says they didn't". A click fires when the finger comes UP, and
          a deliberate tap holds for 80-200ms while the hardest lock's green
          lasts 110. The click handler stays for the keyboard, which has no
          pointer event, and ignores anything following a press it judged. */}
      <button className="tt-btn tt-primary tt-escape-tap"
        onPointerDown={onPress} onClick={onClick}>
        Pick the lock
      </button>
    </>
  );
}
