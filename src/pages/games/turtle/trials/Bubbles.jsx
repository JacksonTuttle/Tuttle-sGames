/**
 * Bubbles — how many came up? A flash, then three answers.
 *
 * Memory of a kind nobody practises: you cannot count them one by one in the
 * time given, so it is the shape of the group you remember. Harder roads show
 * them for less time rather than showing more of them, because more bubbles
 * past about eight stops being a different question.
 */
import { useState, useEffect } from 'react';
import { bubbleCount } from '../../../../utils/turtle/escapeTrials';
import { useReady } from './useReady';

export default function Bubbles({ hardness, onDone }) {
  const [q] = useState(() => bubbleCount(hardness, Math.random()));
  const [showing, setShowing] = useState(true);
  // The flash IS the question here, so showing it before the player is
  // looking does not make the trial hard - it makes it a guess.
  const ready = useReady();

  useEffect(() => {
    if (!ready) return undefined;
    const t = setTimeout(() => setShowing(false), q.ms);
    return () => clearTimeout(t);
  }, [ready, q.ms]);

  if (!ready) {
    return (
      <>
        <div className="tt-trial-say">Ready...</div>
        <div className="tt-trial-bubbles" />
      </>
    );
  }
  if (showing) {
    return (
      <>
        <div className="tt-trial-say">Watch...</div>
        <div className="tt-trial-bubbles">
          {Array.from({ length: q.real }, (_, i) => <span key={i}>🫧</span>)}
        </div>
      </>
    );
  }
  return (
    <>
      <div className="tt-trial-say">How many bubbles?</div>
      <div className="tt-trial-answers">
        {q.options.map(o => (
          <button key={o} className="tt-btn tt-trial-answer"
            onPointerDown={() => onDone(o === q.real)}>{o}</button>
        ))}
      </div>
    </>
  );
}
