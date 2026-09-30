/**
 * Chain — watch the links light up, then repeat them in order.
 *
 * Pure memory, and the only trial that cannot be rushed: the sequence plays at
 * its own pace whatever the player does. That makes it the slowest trial in
 * the set, which is why it is band 4 and never appears on a Short Trip.
 */
import { useState, useEffect, useRef } from 'react';
import { memoryChain } from '../../../../utils/turtle/escapeTrials';

const TILES = 6;
const STEP_MS = 620;
/**
 * How long a tile stays lit under the player's own finger.
 *
 * "Can we make it known what the user clicks when clicking on the chains?" —
 * a correct tap did NOTHING visible. Six identical links, and the only sign a
 * press had registered at all was the "N to go" counter quietly decrementing
 * above, which is not where anybody is looking while they are pointing at a
 * tile. So you could not tell a tap that missed the button from a tap that
 * landed, or which of the six you had actually hit.
 *
 * Shorter than the playback's own flash on purpose: this has to be able to
 * keep up with somebody tapping four tiles quickly, and it must not still be
 * lit when they press the next one or the feedback stops meaning "that one".
 */
const PRESS_MS = 180;

export default function Chain({ hardness, onDone }) {
  const [seq] = useState(() =>
    memoryChain(hardness, Array.from({ length: 8 }, () => Math.random())));
  const [lit, setLit] = useState(-1);
  /**
   * The tile under the player's finger, or -1.
   *
   * A chain repeats tiles, so pressing the SAME one twice in a row is ordinary
   * correct play — and that is the press most in need of confirming. It works
   * here because the flash always clears back to -1 between presses, so the
   * value really does change on the second press. A version that held the
   * index without ever clearing it would light nothing the second time, which
   * is the case the tests below are pointed at.
   */
  const [pressed, setPressed] = useState(-1);
  const [playing, setPlaying] = useState(true);
  const [at, setAt] = useState(0);
  const doneRef = useRef(false);

  // Plays the sequence once, one tile at a time, then hands over.
  useEffect(() => {
    if (!playing) return undefined;
    let i = 0;
    const timers = [];
    const tick = () => {
      if (i >= seq.length) { setLit(-1); setPlaying(false); return; }
      setLit(seq[i]);
      timers.push(setTimeout(() => setLit(-1), STEP_MS * 0.6));
      i += 1;
      timers.push(setTimeout(tick, STEP_MS));
    };
    timers.push(setTimeout(tick, 400));
    return () => timers.forEach(clearTimeout);
  }, [playing, seq]);

  // Clears the player's own flash, which is also what lets the SAME tile
  // light again on the next press.
  useEffect(() => {
    if (pressed < 0) return undefined;
    const t = setTimeout(() => setPressed(-1), PRESS_MS);
    return () => clearTimeout(t);
  }, [pressed]);

  const tap = (i) => {
    if (playing || doneRef.current) return;
    // Lit BEFORE the answer is judged, so a wrong tap shows which link was
    // actually hit rather than just ending the trial.
    setPressed(i);
    if (i !== seq[at]) { doneRef.current = true; onDone(false); return; }
    const next = at + 1;
    setAt(next);
    if (next >= seq.length) { doneRef.current = true; onDone(true); }
  };

  return (
    <>
      <div className="tt-trial-say">
        {playing ? 'Watch the chain...' : `Repeat it — ${seq.length - at} to go`}
      </div>
      <div className="tt-trial-grid" style={{ '--cols': 3 }}>
        {Array.from({ length: TILES }, (_, i) => (
          <button key={i}
            className={`tt-trial-cell${lit === i ? ' lit' : ''}`
              + (pressed === i ? ' pressed' : '')}
            onPointerDown={() => tap(i)} aria-label={`link ${i + 1}`}>
            🔗
          </button>
        ))}
      </div>
    </>
  );
}
