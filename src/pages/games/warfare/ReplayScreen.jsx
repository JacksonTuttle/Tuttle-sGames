/**
 * ReplayScreen — watch the raid that happened to you.
 *
 * NOTHING IS STORED FRAME BY FRAME. The sim is a pure function of a state and
 * a tick, and every raid a generated attacker makes is derived from one seed —
 * so a replay is not a recording, it is the same battle run again. What the
 * receipt carries is the seed, the difficulty, and the layout AS IT WAS: a
 * base you have rebuilt since would otherwise replay as a battle that never
 * happened, on a board that no longer exists.
 *
 * The battle is drawn with the SAME BaseGrid the live raid uses, including the
 * beams that show what shot whom — which is the whole point of watching. It is
 * how a defender finds out that their Sky Piercer never fired because nothing
 * that came at them could fly.
 */
import { useEffect, useRef, useState } from 'react';
import BaseGrid from './BaseGrid';
import { startRaid, step, deployDue, destruction, stars, TICK_MS } from '../../../utils/warfare/raid';
import { replayFrom } from '../../../utils/warfare/aiBases';

import { coinText } from '../../../utils/coinText';
const MAX_CATCHUP_MS = 1000;

export default function ReplayScreen({ raid, onDone }) {
  const [sim] = useState(() => {
    const { base, attack } = replayFrom(raid);
    return { s: startRaid(base, attack.army, attack.seed, attack.levels), script: attack.script };
  });
  const [, setFrame] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [over, setOver] = useState(false);
  const nextRef = useRef(0);
  // Held in a ref so changing the speed does not restart the battle, and
  // WRITTEN IN AN EFFECT rather than in the render body — a ref assigned
  // during render is a side effect React is free to run twice, and it is the
  // one thing this screen must not do while a battle is mid-flight.
  const speedRef = useRef(1);
  useEffect(() => { speedRef.current = speed; }, [speed]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let carry = 0;
    const loop = (now) => {
      carry += Math.min(MAX_CATCHUP_MS, now - last) * speedRef.current;
      last = now;
      while (carry >= TICK_MS && !sim.s.over) {
        // The script is played back on the same clock the battle runs on, so
        // the replay lands its troops at the moments the raid did. The cursor
        // and the rounding both live in deployDue, which is also what the
        // tests run — one implementation, or the replay drifts from the battle
        // by exactly the amount nobody is watching for.
        nextRef.current = deployDue(sim.s, sim.script, nextRef.current);
        step(sim.s);
        carry -= TICK_MS;
      }
      setFrame(f => f + 1);
      if (sim.s.over) { setOver(true); return; }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [sim]);

  const pct = destruction(sim.s);

  return (
    <>
      <div className="wf-row">
        <span className="wf-stat">▶︎ Replay</span>
        <span className="wf-stat">{Math.round(pct * 100)}%<span> destroyed</span></span>
        <span className="wf-spacer" />
        {[1, 2, 4].map(x => (
          <button key={x} className={`tt-btn${speed === x ? ' tt-btn-go' : ''}`}
            onClick={() => setSpeed(x)}>{x}×</button>
        ))}
      </div>

      {/* NOT concealed. The traps are yours — this is your base, and finding
          out that your Pit Trap took out half a flight is the reward for
          having bought one. */}
      <BaseGrid
        layout={sim.s.buildings}
        troops={sim.s.troops}
        shots={sim.s.shots}
        now={sim.s.t}
        label={`${raid?.attackerName || 'A raiding party'} — ${Math.round(pct * 100)}% of your base`}
      />

      <div className="wf-legend">
        <span className="g">Shooting ground</span>
        <span className="a">Shooting air</span>
        <span className="b">Shoots both</span>
      </div>

      <div className="wf-row">
        <span style={{ fontSize: '0.72rem', opacity: 0.75 }}>
          {coinText(over
            ? `They finished with ${'⭐'.repeat(stars(sim.s)) || 'no stars'} and took ${(raid?.loot || 0).toLocaleString()} 🪙.`
            : 'Your defences fought this on their own while you were away.')}
        </span>
        <span className="wf-spacer" />
        <button className="tt-btn" onClick={onDone}>Done</button>
      </div>
    </>
  );
}
