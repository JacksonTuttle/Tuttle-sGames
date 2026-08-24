/**
 * SpinWheel — the daily wheel, drawn honestly.
 *
 * THE SEGMENTS ARE SIZED BY THEIR REAL ODDS, which is not what most wheels in
 * games do. The usual trick is seven equal wedges hiding seven very different
 * chances, and it reads as generous right up until somebody works out that the
 * big prize is a sliver pretending to be a seventh of the wheel. Here a prize
 * that lands three times in a hundred is drawn three hundredths of the way
 * round, so what you see is what the maths actually does.
 *
 * The spin is decided BEFORE the animation starts and the wheel is rotated to
 * where the answer already is. The other way round — letting the animation
 * pick — would mean a wheel that could be stopped early, and a player who
 * closed the app mid-spin would be arguing with a number that had not been
 * chosen yet.
 */
import { useEffect, useRef } from 'react';
import { SPIN_PRIZES } from '../../../utils/turtle/turtleSpin';
import './TurtleTycoon.css';

const TOTAL = SPIN_PRIZES.reduce((a, p) => a + p.weight, 0);

/** Each prize's slice of the circle, in degrees, and where its middle sits. */
const SEGMENTS = (() => {
  let at = 0;
  return SPIN_PRIZES.map((p) => {
    const start = (at / TOTAL) * 360;
    at += p.weight;
    const end = (at / TOTAL) * 360;
    return { ...p, start, end, mid: (start + end) / 2 };
  });
})();

const COLORS = ['#3f7a5a', '#2f6f8f', '#7a5f2f', '#6a4a8f', '#b5563f', '#2f6b6b', '#8a6b1f'];

const GRADIENT = `conic-gradient(${SEGMENTS.map((s, i) =>
  `${COLORS[i % COLORS.length]} ${s.start}deg ${s.end}deg`).join(', ')})`;

/** Full turns before it settles. Enough to read as a spin, few enough that
 *  nobody is waiting on it. */
const TURNS = 5;
export const SPIN_MS = 3400;

/** A slight tilt to start with, so the wheel does not look like a static pie
 *  before it has ever been spun. */
const REST_ANGLE = -8;

export default function SpinWheel({ result, spinning, onSettled }) {
  // The angle is written straight to the node rather than held in state, the
  // same way the escape minigame drives its needle. A rotation is a visual
  // detail with no bearing on anything else the screen renders, so putting it
  // through React would mean a re-render per spin for nothing — and setting
  // state synchronously inside an effect is exactly the cascading-render
  // pattern the lint rules refuse.
  const wheelRef = useRef(null);
  const angle = useRef(REST_ANGLE);
  const settled = useRef(false);

  /**
   * The callback lives in a ref, and it has to.
   *
   * The screen above this one re-renders every second — one ticker drives the
   * satchel, the quest timer and the "full in" line — so an `onSettled` passed
   * as an inline arrow is a NEW function every second. Listing it as a
   * dependency meant the effect tore down and rebuilt its timeout once a
   * second, and a 3.4-second timer that is cleared every second never fires:
   * the wheel span forever and the prize was never shown.
   */
  const settleRef = useRef(onSettled);
  useEffect(() => { settleRef.current = onSettled; }, [onSettled]);

  useEffect(() => {
    if (!spinning || result == null) return undefined;
    settled.current = false;
    const target = SEGMENTS[result.index]?.mid ?? 0;
    // Rotate so the winning segment's middle finishes under the pointer at the
    // top. Always forward, and always past a whole number of turns, so a small
    // prize after a big one still spins rather than nudging backwards.
    const base = Math.ceil(angle.current / 360) * 360;
    angle.current = base + TURNS * 360 - target;
    if (wheelRef.current) wheelRef.current.style.transform = `rotate(${angle.current}deg)`;
    const id = setTimeout(() => {
      if (settled.current) return;
      settled.current = true;
      settleRef.current?.();
    }, SPIN_MS);
    return () => clearTimeout(id);
  }, [spinning, result]);

  return (
    <div className="tt-wheel-wrap">
      <div className="tt-wheel-pointer" aria-hidden="true" />
      <div
        ref={wheelRef}
        className="tt-wheel"
        style={{
          background: GRADIENT,
          transform: `rotate(${REST_ANGLE}deg)`,
          transitionDuration: `${SPIN_MS}ms`,
        }}
      >
        {SEGMENTS.map(s => (
          <span
            key={s.hours}
            className="tt-wheel-label"
            // Placed at the middle of its own wedge and pushed outwards. The
            // counter-rotation keeps the text upright as the wheel turns.
            style={{ transform: `rotate(${s.mid}deg) translateY(-64px) rotate(${-s.mid}deg)` }}
          >
            {s.hours}h
          </span>
        ))}
      </div>
      <div className="tt-wheel-hub" aria-hidden="true" />
    </div>
  );
}
