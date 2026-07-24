/**
 * DiceRollOverlay — full-screen dice-roll takeover.
 *
 * The actual outcome (d1/d2, events, netPayout, next game state) is already
 * decided by the time this mounts — CrapsGame.jsx calls resolveRoll()
 * immediately on tapping Roll, same fairness as the tick-based reveal this
 * replaces, just applied to state after the reveal instead of before it.
 * This component is purely the dramatic reveal: dice tumble/bounce across
 * the whole viewport, settle on the real faces, hold on a result badge, then
 * call onDone() once so the caller can apply the resolved state and unmount
 * this overlay.
 */
import { useEffect, useRef, useState } from 'react';
import { NUMBER_NICKNAMES } from '../utils/gameLogic';

const PIP_PATTERNS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const HARD_NUMS = new Set([4, 6, 8, 10]);

function pips(value) {
  const active = new Set(PIP_PATTERNS[value] || []);
  return Array.from({ length: 9 }, (_, i) => <span key={i} className={`craps-pip${active.has(i) ? ' on' : ''}`} />);
}

const TUMBLE_MS = 3100;
const HOLD_MS = 700;

/**
 * @param {object} props
 * @param {{d1:number, d2:number, netPayout:number}|null} props.roll - the
 *   resolved outcome to reveal, or null to render nothing
 * @param {(roll: object) => void} props.onDone - called once, after the
 *   tumble + hold, with the same `roll` object passed back (so the caller
 *   never needs a stale-closure workaround to apply it)
 */
export default function DiceRollOverlay({ roll, onDone }) {
  const [stage, setStage] = useState('tumble'); // 'tumble' | 'settled'
  const [faces, setFaces] = useState([1, 1]);
  const dieARef = useRef(null);
  const dieBRef = useRef(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => { onDoneRef.current = onDone; }, [onDone]);

  useEffect(() => {
    if (!roll) return undefined;

    const tick = setInterval(() => {
      setFaces([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]);
      const jitter = () => `translate(${(Math.random() - 0.5) * 220}px, ${(Math.random() - 0.5) * 260}px) rotate(${Math.random() * 720 - 360}deg)`;
      if (dieARef.current) dieARef.current.style.transform = jitter();
      if (dieBRef.current) dieBRef.current.style.transform = jitter();
    }, 70);

    const settleTimer = setTimeout(() => {
      clearInterval(tick);
      setFaces([roll.d1, roll.d2]);
      if (dieARef.current) dieARef.current.style.transform = 'translate(-14px, 0) rotate(0deg)';
      if (dieBRef.current) dieBRef.current.style.transform = 'translate(14px, 0) rotate(0deg)';
      setStage('settled');
    }, TUMBLE_MS);

    const doneTimer = setTimeout(() => onDoneRef.current?.(roll), TUMBLE_MS + HOLD_MS);

    return () => {
      clearInterval(tick);
      clearTimeout(settleTimer);
      clearTimeout(doneTimer);
    };
  }, [roll]);

  if (!roll) return null;

  const total = roll.d1 + roll.d2;
  const nickname = NUMBER_NICKNAMES[total];
  const qualifier = HARD_NUMS.has(total) ? (roll.d1 === roll.d2 ? ' (Hard)' : ' (Easy)') : '';
  const resultClass = roll.netPayout > 0 ? 'win' : roll.netPayout < 0 ? 'lose' : 'neutral';

  return (
    <div className="craps-roll-overlay">
      <div className="craps-overlay-dice">
        <div ref={dieARef} className={`craps-overlay-die${stage === 'settled' ? ' settled' : ''}`}>{pips(faces[0])}</div>
        <div ref={dieBRef} className={`craps-overlay-die${stage === 'settled' ? ' settled' : ''}`}>{pips(faces[1])}</div>
      </div>
      {stage === 'settled' && (
        <div className={`craps-total-badge ${resultClass}`}>
          <span className="craps-total-num">{total}</span>
          <span className="craps-total-name">{nickname}{qualifier}</span>
        </div>
      )}
    </div>
  );
}
