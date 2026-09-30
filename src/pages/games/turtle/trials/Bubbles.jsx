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

export default function Bubbles({ hardness, onDone }) {
  const [q] = useState(() => bubbleCount(hardness, Math.random()));
  const [showing, setShowing] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => setShowing(false), q.ms);
    return () => clearTimeout(t);
  }, [q.ms]);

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
