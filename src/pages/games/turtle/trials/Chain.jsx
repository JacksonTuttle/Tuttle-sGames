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

export default function Chain({ hardness, onDone }) {
  const [seq] = useState(() =>
    memoryChain(hardness, Array.from({ length: 8 }, () => Math.random())));
  const [lit, setLit] = useState(-1);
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

  const tap = (i) => {
    if (playing || doneRef.current) return;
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
          <button key={i} className={`tt-trial-cell${lit === i ? ' lit' : ''}`}
            onPointerDown={() => tap(i)} aria-label={`link ${i + 1}`}>
            🔗
          </button>
        ))}
      </div>
    </>
  );
}
