/**
 * Knot — twenty-five numbered strands, scattered, pulled in order against a
 * ten-second clock.
 *
 * ── WHAT THIS USED TO BE, BECAUSE IT EXPLAINS THE SHAPE ────────────────────
 *
 * Three to six strands, no clock, and — despite this file's own header
 * claiming the numbers were "scattered, so the eye has to hunt" — they were
 * drawn 1, 2, 3, ... straight across. The shuffle sorted hidden strand IDs and
 * then rendered them in that same order with the label `i + 1`, so the only
 * thing it changed was invisible. The trial was: press the buttons left to
 * right. "Don't make it so easy where it is all in line from 1-25."
 *
 * Now the shuffle decides what the player SEES: knotLayout maps CELL to the
 * NUMBER printed in it, so finding 7 is a search rather than a step to the
 * right. That is a Schulte table, which is the game this was always meant to
 * be.
 *
 * ── IT IS A TIMED TRIAL NOW, WHICH BRINGS TWO OBLIGATIONS ──────────────────
 *
 * A clock means it must take the ready beat like every other timed trial, or
 * it starts running while the player is still reading the blurb — the bug
 * useReady exists for.
 *
 * And it means it MUST hold onDone by identity. The parent redraws once a
 * second for the satchel countdown, and an effect that depends on the inline
 * callback is torn down and restarted by every one of those redraws — which
 * silently reset the clock on all six timed trials and made every one of them
 * unwinnable. Here that failure would be quieter and worse: the ten seconds
 * would simply never run out, so the trial would look fine and never end. See
 * useLatest.
 */
import { useState, useEffect, useRef } from 'react';
import {
  knotLayout, KNOT_STRANDS, KNOT_MS, KNOT_COLS,
} from '../../../../utils/turtle/escapeTrials';
import { useReady } from './useReady';
import { useLatest } from './useLatest';

export default function Knot({ onDone }) {
  const done = useLatest(onDone);
  // One roll per strand. The old component asked for eight and the shuffle
  // walked a longer list than that, so the tail of it was being shuffled
  // against `undefined` — which coerces to 0 and pins those swaps.
  const [layout] = useState(() =>
    knotLayout(Array.from({ length: KNOT_STRANDS }, () => Math.random())));
  // How many are already pulled: the next number to find is `at + 1`.
  const [at, setAt] = useState(0);
  const ready = useReady();
  const [left, setLeft] = useState(KNOT_MS);
  const doneRef = useRef(false);

  useEffect(() => {
    if (!ready || doneRef.current) return undefined;
    const start = performance.now();
    // An interval rather than one timeout, because the player has to be able
    // to SEE the clock. A ten-second limit with nothing counting down is a
    // trial that ends for no reason the player can name, which is the exact
    // complaint that started this whole run of work.
    const h = setInterval(() => {
      const remaining = KNOT_MS - (performance.now() - start);
      if (remaining <= 0) {
        if (!doneRef.current) { doneRef.current = true; setLeft(0); done(false); }
        clearInterval(h);
        return;
      }
      setLeft(remaining);
    }, 100);
    return () => clearInterval(h);
  }, [ready, done]);

  const tap = (n) => {
    if (doneRef.current || !ready) return;
    // Out of order is an immediate loss, as it always was — the order is on
    // screen the whole time, so there is nothing to misremember.
    if (n !== at + 1) { doneRef.current = true; done(false); return; }
    const next = at + 1;
    setAt(next);
    if (next >= KNOT_STRANDS) { doneRef.current = true; done(true); }
  };

  const secs = (left / 1000).toFixed(1);
  return (
    <>
      <div className={`tt-trial-say${left <= 3000 ? ' tt-trial-live' : ''}`}>
        {ready ? `Next is ${at + 1} — ${secs}s` : 'Ready...'}
      </div>
      <div className="tt-trial-grid tt-trial-knot" style={{ '--cols': KNOT_COLS }}>
        {layout.map((n) => (
          <button key={n} className={`tt-trial-cell${n <= at ? ' gone' : ''}`}
            onPointerDown={() => tap(n)} aria-label={`strand ${n}`}>
            {n <= at ? '' : n}
          </button>
        ))}
      </div>
    </>
  );
}
