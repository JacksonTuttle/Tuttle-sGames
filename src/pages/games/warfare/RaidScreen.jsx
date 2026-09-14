/**
 * RaidScreen — two minutes on somebody else's grid.
 *
 * ALL THIS COMPONENT DOES IS DRAW AND FORWARD TAPS. Every rule of the battle
 * lives in raid.js as pure functions, which is what lets a test run a whole
 * raid and check what happened rather than render one and squint at it.
 *
 * THE LOOP ACCUMULATES REAL TIME AND STEPS A WHOLE NUMBER OF FIXED TICKS.
 * Feeding a frame delta straight into the sim would make a stuttering phone
 * play a different battle from a smooth one — troops jumping a wall on a hitch,
 * or a defence getting a free second of fire while the tab was backgrounded.
 * The clamp is what handles a backgrounded tab: it returns after a minute away
 * and gets the one second it is owed, not sixty.
 */
import { useEffect, useRef, useState, useCallback } from 'react';
import TroopArt from './TroopArt';
import BaseGrid from './BaseGrid';
import {
  startRaid, step, deploy, destruction, stars, lootFor, scriptEntry, troopLevel,
  TROOPS, TROOP_IDS, TICK_MS, RAID_MS,
} from '../../../utils/warfare/raid';
import { lootAvailable, tierOf } from '../../../utils/warfare/base';
import { num as n } from '../../../utils/format';


import Coin from '../../../components/Coin';
/** The most sim time one frame may cover, however long the tab was hidden. */
const MAX_CATCHUP_MS = 1000;

export default function RaidScreen({ target, army, levels, onDone, onQuit, bankFailed }) {
  const [pick, setPick] = useState(() => TROOP_IDS.find(id => (army?.[id] || 0) > 0) || 'grunt');
  // The sim object is mutated in place a thousand times a raid — rebuilding
  // forty troops and thirty buildings every tick is work a phone does not need
  // to do to draw the same frame. `frame` is what actually asks React to
  // redraw, at whatever rate the browser is willing to give.
  //
  // A LAZY STATE INITIALISER, not a ref filled in during render. Building the
  // sim in the render body reads the clock, which React counts as impure and
  // is free to re-run at any time — quietly restarting the battle mid-raid.
  // The function form runs exactly once, at mount.
  // `levels` is read ONCE here, at mount, along with everything else about the
  // battle. Deliberately not a dependency of anything: a troop upgrade landing
  // mid-raid must not change the numbers of troops already on the field.
  //
  // THE SEED IS KEPT rather than thrown away into startRaid. It is half of
  // what makes this battle repeatable, and the defender is going to want to
  // watch it — see the script below.
  const [{ sim, seed, roster }] = useState(() => {
    const s = Date.now() & 0xffff;
    // Snapshotted alongside the sim, and for the same reason it is: the replay
    // has to be built from what the battle actually ran on, not from whatever
    // the props hold two minutes later.
    const roster = { army: { ...army }, levels: { ...levels } };
    return { sim: startRaid(target, roster.army, s, roster.levels), seed: s, roster };
  });
  const [, setFrame] = useState(0);
  const [finished, setFinished] = useState(null);
  const doneRef = useRef(false);

  // WHERE THIS PLAYER PUT THEIR TROOPS, AND WHEN. Nothing else about the
  // battle needs recording: the sim is a pure function of a state and a tick,
  // so the layout, the army, the levels and the seed fix everything except the
  // choices a person made. Those are the choices.
  const scriptRef = useRef([]);

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    const result = {
      destruction: destruction(sim),
      stars: stars(sim),
      loot: lootFor(sim, target),
      replay: { seed, script: scriptRef.current, army: roster.army, levels: roster.levels },
    };
    setFinished(result);
    onDone?.(result);
  }, [onDone, target, sim, seed, roster]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let carry = 0;
    const loop = (now) => {
      carry += Math.min(MAX_CATCHUP_MS, now - last);
      last = now;
      while (carry >= TICK_MS && !sim.over) { step(sim); carry -= TICK_MS; }
      setFrame(f => f + 1);
      if (sim.over) { finish(); return; }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [finish, sim]);

  const left = Math.max(0, RAID_MS - sim.t);
  const pct = destruction(sim);
  const onCell = (x, y) => {
    // Recorded only when the deploy ACTUALLY LANDED. A refused tap — too close
    // to the base, none of that troop left — changes nothing about the battle,
    // and a script holding one would replay as a troop out of nowhere.
    if (deploy(sim, pick, x, y).ok) {
      scriptRef.current.push(scriptEntry(sim, pick, x, y));
      setFrame(f => f + 1);
    }
  };

  if (finished) {
    return (
      <div className="wf-result">
        <div className="wf-stars">{'⭐'.repeat(finished.stars) || '—'}</div>
        <div style={{ fontSize: '0.8rem', opacity: 0.8, margin: '4px 0 8px' }}>
          {Math.round(finished.destruction * 100)}% destroyed
        </div>
        {/* THE NUMBER HAS TO STOP BEING A PROMISE THE MOMENT IT IS BROKEN.
            Banking the loot is a write to somebody else's base, and it can be
            refused — most often because another raider got to them first and
            the shield went up while this battle was being fought. The screen
            used to show `+1,100 🪙` regardless, with the failure passing by as
            a toast that is gone in a couple of seconds. Reported as coins
            simply not arriving, which from the player's side is exactly what
            it looked like. */}
        <div className={`wf-result-loot${bankFailed ? ' wf-result-loot-failed' : ''}`}>
          +{n(finished.loot)} <Coin />
        </div>
        <p style={{ fontSize: '0.74rem', opacity: 0.75, margin: '8px 0 12px' }}>
          {bankFailed
            ? bankFailed
            : finished.loot > 0
              ? 'Taken from their treasury — their own coins were never at stake.'
              : 'Nothing in their treasury to take. Find a fuller one.'}
        </p>
        <button className="tt-btn" onClick={onQuit}>Done</button>
      </div>
    );
  }

  return (
    <>
      <div className="wf-row">
        <span className="wf-timer">{Math.ceil(left / 1000)}s</span>
        <span className="wf-stat">{Math.round(pct * 100)}%<span> destroyed</span></span>
        <span className="wf-spacer" />
        <span className="wf-stat">
          up to <b>{n(Math.floor(lootAvailable(target) * pct))}</b> <Coin />
        </span>
      </div>

      <BaseGrid
        layout={sim.buildings}
        troops={sim.troops}
        shots={sim.shots}
        now={sim.t}
        onCell={onCell}
        conceal
        deployable
        label={`${target.name || 'Enemy base'} — tap clear ground to send ${TROOPS[pick].name}s in`}
      />

      <div className="wf-army">
        {TROOP_IDS.filter(id => (army?.[id] || 0) > 0).map(id => (
          <button key={id} type="button"
            className={`wf-army-btn${pick === id ? ' on' : ''}`}
            disabled={sim.reserve[id] <= 0}
            onClick={() => setPick(id)}>
            <span className="wf-army-icon">
              <TroopArt id={id} state="idle" tier={tierOf(troopLevel(levels, id))} />
            </span>
            <span>{TROOPS[id].name}</span>
            <span className="wf-army-left">{sim.reserve[id]} left</span>
          </button>
        ))}
      </div>

      {/* The key for the beams. Without it the colours are decoration; with it
          a player can see at a glance that the thing killing their fliers is
          the blue one, which is the question this was all for. */}
      <div className="wf-legend">
        <span className="g">Shooting ground</span>
        <span className="a">Shooting air</span>
        <span className="b">Shoots both</span>
      </div>

      <div className="wf-row">
        <span style={{ fontSize: '0.72rem', opacity: 0.75 }}>
          Beams show what is firing and at whom. Troops you do not send are
          wasted — the raid ends when the last one falls.
        </span>
        <span className="wf-spacer" />
        <button className="tt-btn" onClick={finish}>End raid</button>
      </div>
    </>
  );
}
