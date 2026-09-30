/**
 * Dodge — the trapper is looking one way; slip past him the other way.
 *
 * Band 1, and it exists because band 1 needed a third trial: with only two,
 * the picker had nothing left for the third lock of an easy road and fell
 * through to a harder one — which escapeTrials.test.js caught as "short dealt
 * lockpick".
 *
 * It earns its place rather than filling a gap, though. Every other trial
 * rewards tapping the thing you are looking at; this one asks for the
 * OPPOSITE of what is shown, which is the one instruction a hurrying player
 * gets wrong. Easy to understand, easy to fumble, over in a second.
 */
import { useState } from 'react';
import { dodgeSide } from '../../../../utils/turtle/escapeTrials';

export default function Dodge({ hardness, onDone }) {
  const [look] = useState(() => dodgeSide(hardness, Math.random()));
  const [gone, setGone] = useState(false);

  const tap = (side) => {
    if (gone) return;
    setGone(true);
    onDone(side !== look);
  };

  return (
    <>
      <div className="tt-trial-say">
        He is looking {look === 'left' ? 'left' : 'right'} — go the other way!
      </div>
      <div className="tt-trial-dodge">
        <span className={`tt-trial-watcher ${look}`}>{look === 'left' ? '👈' : '👉'}</span>
      </div>
      <div className="tt-trial-answers">
        <button className="tt-btn tt-trial-answer" onPointerDown={() => tap('left')}>
          ← Left
        </button>
        <button className="tt-btn tt-trial-answer" onPointerDown={() => tap('right')}>
          Right →
        </button>
      </div>
    </>
  );
}
