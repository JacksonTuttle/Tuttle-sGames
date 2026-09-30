/**
 * Knot — the strands are numbered; pull them in that order.
 *
 * Reading rather than reflex or recall: the order is on screen the whole time,
 * so nobody can fail it for not remembering. What makes it band 4 is that the
 * numbers are scattered, so the eye has to hunt for each next one while the
 * player is already mid-rescue and hurrying.
 */
import { useState, useRef } from 'react';
import { knotOrder } from '../../../../utils/turtle/escapeTrials';

export default function Knot({ hardness, onDone }) {
  const [order] = useState(() =>
    knotOrder(hardness, Array.from({ length: 8 }, () => Math.random())));
  const [at, setAt] = useState(0);
  const doneRef = useRef(false);

  const tap = (strand) => {
    if (doneRef.current) return;
    if (strand !== order[at]) { doneRef.current = true; onDone(false); return; }
    const next = at + 1;
    setAt(next);
    if (next >= order.length) { doneRef.current = true; onDone(true); }
  };

  return (
    <>
      <div className="tt-trial-say">Pull them in order — next is {at + 1}.</div>
      <div className="tt-trial-grid" style={{ '--cols': 3 }}>
        {order.map((strand, i) => (
          <button key={strand} className={`tt-trial-cell${i < at ? ' gone' : ''}`}
            onPointerDown={() => tap(strand)} aria-label={`strand ${i + 1}`}>
            {i < at ? '' : i + 1}
          </button>
        ))}
      </div>
    </>
  );
}
