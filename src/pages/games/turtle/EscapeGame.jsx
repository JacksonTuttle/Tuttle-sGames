/**
 * EscapeGame — three locks, three lives, one attempt.
 *
 * A needle sweeps across a bar; tap while it is in the green and a lock
 * springs. The zone shrinks and the needle quickens with each lock, and a miss
 * costs a life. Open all three and he is free, and what that pays depends on
 * how cleanly you did it — see escapeReward.
 *
 * WHY A TIMING BAR. It had to be playable one-handed in under half a minute by
 * somebody who has just woken up and found their turtle in a net, and it had
 * to be SKILL — a coin flip dressed as a minigame makes a big win feel
 * unearned and a loss feel arbitrary. It is also the swing meter from Golf in
 * spirit, so it is a shape half the players here already know.
 *
 * THE NEEDLE IS DRIVEN IMPERATIVELY, on purpose. A 60fps position in React
 * state re-renders the whole screen sixty times a second and drops frames on
 * an older phone, which in a game about tapping at the right moment is not a
 * performance nit — it is the game being wrong. The same pattern the golf
 * power bar and swing meter use: rAF writes a transform straight to the node,
 * and React only ever hears about the outcome of a tap.
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import Turtle from '../../../components/Turtle';
import {
  ESCAPE_LOCKS, ESCAPE_LIVES, ESCAPE_MULT, escapeZoneAt, escapeSpeed, escapeReward,
  ranks, tierById,
} from '../../../utils/turtle';
import './TurtleTycoon.css';

const n = (x) => Math.round(x).toLocaleString();

export default function EscapeGame({ turtle, onFinish, onGiveUp, equipped }) {
  const tier = tierById(turtle?.quest?.tier);
  const shell = ranks(turtle).shell;

  const [lock, setLock] = useState(0);        // which lock we are on
  const [misses, setMisses] = useState(0);
  const [flash, setFlash] = useState(null);   // 'hit' | 'miss', for the shake
  const [done, setDone] = useState(null);     // 'free' | 'lost'

  const needleRef = useRef(null);
  const posRef = useRef(0);                   // 0..1 across the bar
  const dirRef = useRef(1);
  const rafRef = useRef(0);
  const lastRef = useRef(0);
  const lockRef = useRef(0);
  const liveRef = useRef(true);

  // Every lock's target is placed ONCE, up front, and held in a ref.
  //
  // It has to be a ref rather than anything recomputed during render, because
  // two different things read it and they must agree exactly: the div that
  // draws the green, and the tap that judges whether you were in it. A zone
  // rerolled between those two is a game that scores you against a target it
  // did not show you — which is far worse than the easy version this replaces.
  //
  // Placing all three at the start (rather than each as it arrives) also means
  // a re-render can never disturb a lock already in progress.
  // A lazy state initialiser rather than a ref filled in during render: it runs
  // exactly once per attempt, which is what this needs, and it keeps the roll
  // out of the render body — where an impure call is free to be re-run at any
  // time React feels like it, and would silently move the target.
  const [zones] = useState(() => Array.from(
    { length: ESCAPE_LOCKS },
    // The grand roads pass a lockScale, which narrows every target. Read off
    // the tier the same way the reward is, so a road cannot be hard to escape
    // and cheap to escape from at the same time.
    (_, i) => escapeZoneAt(i, shell, Math.random(), equipped, tier?.lockScale),
  ));
  const zoneOf = (i) => zones[Math.min(i, ESCAPE_LOCKS - 1)];
  const zone = zoneOf(lock);

  // The sweep. One loop for the whole game — restarted only when the lock
  // changes, because the speed does.
  useEffect(() => {
    lockRef.current = lock;
    lastRef.current = 0;
    // Re-arm the liveness latch every time the sweep starts. It is a ref so a
    // tap can stop the loop from outside, but a latch that is only ever set
    // false outlives the loop it was meant to stop: React mounts, tears down
    // and remounts effects (StrictMode does exactly this), the teardown lowers
    // the flag, and the remounted loop then returns on its first frame
    // forever. The needle parks at zero and the minigame cannot be played.
    liveRef.current = true;
    const step = (t) => {
      if (!liveRef.current) return;
      if (!lastRef.current) lastRef.current = t;
      const dt = Math.min(64, t - lastRef.current) / 1000;   // clamped, so a
      lastRef.current = t;                                   // backgrounded tab
      const speed = escapeSpeed(lockRef.current);            // cannot teleport
      posRef.current += dirRef.current * speed * dt;         // the needle
      if (posRef.current >= 1) { posRef.current = 1; dirRef.current = -1; }
      if (posRef.current <= 0) { posRef.current = 0; dirRef.current = 1; }
      if (needleRef.current) {
        needleRef.current.style.transform = `translateX(${posRef.current * 100}%)`;
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [lock]);

  useEffect(() => () => { liveRef.current = false; }, []);

  const stop = useCallback(() => {
    liveRef.current = false;
    cancelAnimationFrame(rafRef.current);
  }, []);

  const tap = () => {
    if (done) return;
    const at = posRef.current;
    const z = zoneOf(lockRef.current);
    const hit = at >= z.lo && at <= z.hi;

    if (hit) {
      const next = lock + 1;
      setFlash('hit');
      setTimeout(() => setFlash(null), 260);
      if (next >= ESCAPE_LOCKS) { stop(); setDone('free'); onFinish(misses); }
      else setLock(next);
      return;
    }

    const m = misses + 1;
    setMisses(m);
    setFlash('miss');
    setTimeout(() => setFlash(null), 260);
    if (m >= ESCAPE_LIVES) { stop(); setDone('lost'); onFinish(null); }
  };

  if (done) {
    const freed = done === 'free';
    return (
      <div className="tt-escape">
        <Turtle color={turtle.color} pattern={turtle.pattern}
          mood={freed ? 'happy' : 'sad'} size={150} gear="plain" />
        <div className={`tt-modal-title ${freed ? 'good' : 'bad'}`}>
          {freed ? 'He is free!' : 'They kept him'}
        </div>
        {freed ? (
          <>
            <div className="tt-modal-coins">+{n(escapeReward(tier, turtle, misses))} 🪙</div>
            <div className="tt-modal-sub">
              {misses === 0
                ? `A clean escape — the full ${ESCAPE_MULT[tier.id]}× on everything he was carrying.`
                : `${misses === 1 ? 'One slip' : 'Two slips'}, but he made it out with far more than the haul.`}
            </div>
          </>
        ) : (
          <div className="tt-modal-sub">
            The whole haul is gone, but he is home and unharmed. A better Shell means
            fewer captures and a wider gap to aim at when one happens.
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`tt-escape ${flash ? `tt-flash-${flash}` : ''}`}>
      <div className="tt-escape-head">
        <div className="tt-modal-title bad">{turtle.name} has been taken!</div>
        <div className="tt-modal-sub">
          Trappers on the {tier.name}. Spring all {ESCAPE_LOCKS} locks and everything he
          is carrying pays <b>{ESCAPE_MULT[tier.id]}×</b> — up to{' '}
          <b>{n(escapeReward(tier, turtle, 0))} coins</b>.
        </div>
      </div>

      <div className="tt-escape-meta">
        <span>Lock {lock + 1} / {ESCAPE_LOCKS}</span>
        <span className="tt-lives">
          {Array.from({ length: ESCAPE_LIVES }, (_, i) => (
            <b key={i} className={i < ESCAPE_LIVES - misses ? 'on' : ''}>♥</b>
          ))}
        </span>
      </div>

      <div className="tt-bar-track">
        <div className="tt-bar-zone" style={{ left: `${zone.lo * 100}%`, width: `${zone.width * 100}%` }} />
        <div className="tt-bar-needle" ref={needleRef} />
      </div>

      <button className="tt-btn tt-primary tt-escape-tap" onClick={tap}>
        Pick the lock
      </button>
      <button className="tt-btn tt-give-up" onClick={onGiveUp}>
        Give up — he comes home with nothing
      </button>
    </div>
  );
}
