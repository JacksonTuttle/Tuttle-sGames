/**
 * Crabs — tap the fish, leave the crabs alone.
 *
 * The only trial where doing nothing is sometimes right, which is the whole
 * reason it is in the set: every other one rewards tapping, so a player deep
 * in a rescue is primed to tap, and this punishes exactly that reflex.
 */
import { useState, useEffect, useRef } from 'react';
import { crabField } from '../../../../utils/turtle/escapeTrials';
import { useReady } from './useReady';
import { useLatest } from './useLatest';

export default function Crabs({ hardness, onDone }) {
  // The parent redraws on a one-second timer, so onDone is a new function
  // every second. Held by identity here, the clock below is never restarted
  // by a render that had nothing to do with this trial. See useLatest.
  const done = useLatest(onDone);
  const [f] = useState(() => crabField(hardness));
  // Laid out once: a field reshuffled mid-trial would move a fish out from
  // under a finger already on its way down.
  const [field] = useState(() => {
    const cells = [
      ...Array.from({ length: f.fish }, () => 'fish'),
      ...Array.from({ length: f.crabs }, () => 'crab'),
    ];
    for (let i = cells.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cells[i], cells[j]] = [cells[j], cells[i]];
    }
    return cells;
  });
  const [caught, setCaught] = useState([]);
  // The clock cannot start while the player is still reading which of these
  // to leave alone - and on this one that instruction is the whole trial.
  const ready = useReady();
  const doneRef = useRef(false);

  useEffect(() => {
    // doneRef as well: a judged trial must not restart its clock on a later
    // render. See useLatest for the bug this whole guard belongs to.
    if (!ready || doneRef.current) return undefined;
    const t = setTimeout(() => {
      if (doneRef.current) return;
      doneRef.current = true;
      done(false);          // ran out of time with fish still swimming
    }, f.ms);
    return () => clearTimeout(t);
  }, [ready, f.ms, done]);

  const tap = (i) => {
    if (doneRef.current || !ready || caught.includes(i)) return;
    if (field[i] === 'crab') { doneRef.current = true; done(false); return; }
    const next = [...caught, i];
    setCaught(next);
    if (next.length >= f.fish) { doneRef.current = true; done(true); }
  };

  return (
    <>
      <div className="tt-trial-say">
        {ready ? `Take the fish. ${f.fish - caught.length} left.` : 'Ready...'}
      </div>
      <div className="tt-trial-grid" style={{ '--cols': 4 }}>
        {field.map((kind, i) => (
          <button key={i} className={`tt-trial-cell${caught.includes(i) ? ' gone' : ''}`}
            onPointerDown={() => tap(i)} aria-label={caught.includes(i) ? 'taken' : kind}>
            {caught.includes(i) ? '' : kind === 'fish' ? '🐟' : '🦀'}
          </button>
        ))}
      </div>
    </>
  );
}
