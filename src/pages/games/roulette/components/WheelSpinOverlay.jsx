/**
 * WheelSpinOverlay — full-screen spin takeover, mirroring Craps'
 * DiceRollOverlay lifecycle exactly.
 *
 * The outcome (winning pocket, net payout, next state) is already decided
 * by the time this mounts — RouletteGame.jsx calls resolveSpin()
 * immediately on tapping Spin. This component is purely the dramatic
 * reveal: the wheel spins and decelerates to land the winning pocket at
 * the pointer, the ball spins the other way and settles at the same
 * moment, then a result badge holds before onDone(roll) fires once so the
 * caller can apply the resolved state and unmount this.
 *
 * Uses a `key` remount per spin (see RouletteGame.jsx) instead of
 * resetting state inside an effect — same fix already applied to
 * DiceRollOverlay for the pattern React Compiler flags (avoid synchronous
 * setState at the top of an effect body).
 */
import { useEffect, useRef, useState } from 'react';
import { numberColor } from '../utils/gameLogic';

// Standard American double-zero wheel pocket order, clockwise from 0.
const WHEEL_ORDER = [
  '0', '28', '9', '26', '30', '11', '7', '20', '32', '17', '5', '22', '34', '15', '3', '24', '36', '13', '1', '00',
  '27', '10', '25', '29', '12', '8', '19', '31', '18', '6', '21', '33', '16', '4', '23', '35', '14', '2',
];
const POCKET_COUNT = WHEEL_ORDER.length;
const STEP_DEG = 360 / POCKET_COUNT;

function pocketColorHex(pocket) {
  if (pocket === '0' || pocket === '00') return '#15803d';
  return numberColor(pocket) === 'red' ? '#dc2626' : '#15181e';
}

function wheelGradient() {
  const stops = WHEEL_ORDER.map((pocket, i) => {
    const color = pocketColorHex(pocket);
    return `${color} ${(i * STEP_DEG).toFixed(3)}deg ${((i + 1) * STEP_DEG).toFixed(3)}deg`;
  });
  return `conic-gradient(${stops.join(', ')})`;
}
const WHEEL_BG = wheelGradient();

const SPIN_MS = 4000;
const HOLD_MS = 800;
const WHEEL_SPINS = 6;
const BALL_SPINS = 8;

/**
 * @param {object} props
 * @param {{pocket:string, netPayout:number}|null} props.roll - the
 *   resolved outcome to reveal, or null to render nothing
 * @param {(roll: object) => void} props.onDone - called once, after the
 *   spin + hold, with the same `roll` object passed back
 */
export default function WheelSpinOverlay({ roll, onDone }) {
  const [stage, setStage] = useState('spin'); // 'spin' | 'settled'
  const wheelRef = useRef(null);
  const ballRef = useRef(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => { onDoneRef.current = onDone; }, [onDone]);

  useEffect(() => {
    if (!roll) return undefined;
    const idx = WHEEL_ORDER.indexOf(roll.pocket);
    const targetAngle = idx * STEP_DEG + STEP_DEG * (0.5 + (Math.random() - 0.5) * 0.5);
    const wheelFinal = 360 * WHEEL_SPINS + (360 - targetAngle);
    const ballFinal = -360 * BALL_SPINS;

    // Start the transition on the next frame so the 0deg initial state
    // paints first — starting it in the same tick can get coalesced away.
    const raf = requestAnimationFrame(() => {
      if (wheelRef.current) wheelRef.current.style.transform = `rotate(${wheelFinal}deg)`;
      if (ballRef.current) ballRef.current.style.transform = `rotate(${ballFinal}deg)`;
    });

    const settleTimer = setTimeout(() => setStage('settled'), SPIN_MS);
    const doneTimer = setTimeout(() => onDoneRef.current?.(roll), SPIN_MS + HOLD_MS);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(settleTimer);
      clearTimeout(doneTimer);
    };
  }, [roll]);

  if (!roll) return null;

  const color = numberColor(roll.pocket);
  const label = roll.pocket === '00' ? '00' : roll.pocket;
  const resultClass = roll.netPayout > 0 ? 'win' : roll.netPayout < 0 ? 'lose' : 'neutral';

  return (
    <div className="roulette-spin-overlay">
      <div className="roulette-wheel-frame">
        <div className="roulette-wheel-pointer" />
        <div ref={wheelRef} className="roulette-wheel" style={{ background: WHEEL_BG }}>
          {WHEEL_ORDER.map((pocket, i) => (
            <span
              key={pocket + i}
              className="roulette-wheel-num"
              style={{ transform: `rotate(${i * STEP_DEG + STEP_DEG / 2}deg) translate(-50%, -104px)` }}
            >
              {pocket}
            </span>
          ))}
        </div>
        <div ref={ballRef} className="roulette-ball-orbit">
          <div className="roulette-ball" />
        </div>
      </div>
      {stage === 'settled' && (
        <div className={`roulette-total-badge ${resultClass}`}>
          <span className={`roulette-total-num ${color}`}>{label}</span>
          <span className="roulette-total-name">{color.toUpperCase()}</span>
        </div>
      )}
    </div>
  );
}
