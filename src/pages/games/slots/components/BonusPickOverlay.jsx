/**
 * BonusPickOverlay — the COIN BONUS: a full-screen pick-em triggered by
 * 3+ coin scatters on a spin. All 9 prizes are pre-rolled by the parent
 * at trigger time (rollBonusPrizes) — tapping coins only REVEALS them,
 * same fairness stance as DiceRollOverlay/WheelSpinOverlay.
 *
 * Mounted with a `key` per trigger (see SlotsGame.jsx) so each bonus gets
 * a fresh instance, and reports back via onDone(pickedIndexes) — the
 * resolved picks passed as an argument, never read from stale state (the
 * StrictMode-safe callback pattern shared by the other reveal overlays).
 */
import { useEffect, useRef, useState } from 'react';

const PICKS_ALLOWED = 3;
const DONE_HOLD_MS = 2200;

export default function BonusPickOverlay({ prizes, onDone }) {
  const [picked, setPicked] = useState([]); // shell indexes, in pick order
  const onDoneRef = useRef(onDone);
  useEffect(() => { onDoneRef.current = onDone; }, [onDone]);

  const done = picked.length >= PICKS_ALLOWED;

  useEffect(() => {
    if (!done) return undefined;
    const t = setTimeout(() => onDoneRef.current?.(picked), DONE_HOLD_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  const handlePick = (i) => {
    if (done || picked.includes(i)) return;
    setPicked(p => [...p, i]);
  };

  const total = picked.reduce((sum, i) => sum + prizes[i], 0);

  return (
    <div className="slots-bonus-overlay">
      <div className="slots-bonus-title">🪙 COIN BONUS</div>
      <div className="slots-bonus-sub">
        {done ? 'Nice picks!' : `Pick ${PICKS_ALLOWED - picked.length} coin${PICKS_ALLOWED - picked.length === 1 ? '' : 's'} to reveal prizes!`}
      </div>
      <div className="slots-bonus-grid">
        {prizes.map((prize, i) => {
          const revealed = picked.includes(i);
          return (
            <button
              key={i}
              className={`slots-bonus-shell${revealed ? ' revealed' : ''}${done && !revealed ? ' dimmed' : ''}`}
              onClick={() => handlePick(i)}
              disabled={done || revealed}
            >
              {revealed ? <span className="slots-bonus-prize">+{prize} 🪙</span> : '🪙'}
            </button>
          );
        })}
      </div>
      {done && (
        <div className="slots-bonus-total">
          BONUS WIN: <strong>+{total} 🪙</strong>
        </div>
      )}
    </div>
  );
}
