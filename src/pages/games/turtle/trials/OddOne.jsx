/**
 * OddOne — one shell in the grid is not like the others.
 *
 * Observation rather than timing, which is the point: it is the first trial in
 * the set that a player who is bad at rhythm games can be good at. No clock on
 * it at all - the pressure is that a wrong tap costs a life, so guessing is
 * punished and looking is not.
 */
import { useState } from 'react';
import { oddOneOut } from '../../../../utils/turtle/escapeTrials';

export default function OddOne({ hardness, onDone }) {
  const [{ count, odd }] = useState(() => oddOneOut(hardness, Math.random()));
  const [picked, setPicked] = useState(null);

  const tap = (i) => {
    if (picked !== null) return;
    setPicked(i);
    onDone(i === odd);
  };

  return (
    <>
      <div className="tt-trial-say">One of these is not like the others.</div>
      <div className="tt-trial-grid" style={{ '--cols': count <= 4 ? 2 : count <= 9 ? 3 : 4 }}>
        {Array.from({ length: count }, (_, i) => (
          <button key={i} className={`tt-trial-cell${i === odd ? ' odd' : ''}`}
            onPointerDown={() => tap(i)} aria-label={`shell ${i + 1}`}>
            🐚
          </button>
        ))}
      </div>
    </>
  );
}
