import { useEffect, useRef, useState } from 'react';
import TutorialShell from '../../../components/TutorialShell';
import {
  SCENES, ready, SWINGS, PROFILES, greenSeconds,
} from './utils/dailyGolfTour';
import { meterProfile, meterNeedlePos, meterResult } from './utils/physics';
import { meterGradient } from './utils/meterLook';
import './css/DailyGolf.css';

/**
 * DailyGolfTutorial — the swing meter, which is the whole game.
 *
 * ── IT IS THE REAL METER, NOT A DRAWING OF ONE ──────────────────────────────
 *
 * meterProfile decides the bands, meterNeedlePos moves the needle and
 * meterResult judges the release — the same three functions the 3D game calls,
 * and meterGradient paints the same colours from the same profile. A tutorial
 * with a hand-drawn sweet spot would teach a timing that does not exist, and
 * the failure would be invisible: a green band in the middle of a track looks
 * completely normal wherever you put it.
 *
 * ── AND NOT THE 3D COURSE ───────────────────────────────────────────────────
 *
 * Unlike the racing walkthrough, which practises on the real scene because the
 * camera IS the difficulty, none of Daily Golf's difficulty is in the view. The
 * meter is a bar at the top of the screen and it decides every shot. Putting a
 * course under it would add a hole to aim at, a club to pick and a wind to
 * read — three things that teach themselves — on top of the one thing that
 * does not.
 */
export default function DailyGolfTutorial({ onClose }) {
  const [taken, setTaken] = useState([]);

  return (
    <TutorialShell
      scenes={SCENES}
      onClose={onClose}
      ready={(scene) => ready(scene, { swingsTaken: taken.length })}
      renderArt={(scene) => <Art scene={scene} />}
      afterBody={(scene) => (scene.id === 'done' && taken.length ? (
        <div className="tut-note">
          {taken.filter(t => t.zone === 'green').length} of {taken.length} dead centre.
          {taken[taken.length - 1]?.zone !== 'green'
            && ' The hard one catches everybody — that is why it is worth easing off.'}
        </div>
      ) : null)}
      takeover={(scene, { next }) => (scene.id === 'play' ? (
        <SwingPractice
          onDone={(results) => { setTaken(results); next(); }}
          onSkip={() => { setTaken([{ zone: 'skipped' }]); next(); }}
        />
      ) : null)}
    />
  );
}

/**
 * A meter drawn exactly as the game draws it: the shared gradient for the
 * bands, and a needle at a given position. `pos` is -1..1 like the real one.
 */
function Meter({ profile, pos = null, height = 26 }) {
  return (
    <div
      className="dg-meter-track"
      style={{ height, background: meterGradient(profile), width: '100%' }}
    >
      {pos != null && (
        <div className="dg-meter-needle" style={{ left: `${((pos + 1) / 2) * 100}%` }} />
      )}
    </div>
  );
}

/** A needle that sweeps on its own, for the scenes that only describe it. */
function LiveMeter({ profile, height = 26 }) {
  const [pos, setPos] = useState(-1);
  useEffect(() => {
    let raf = 0;
    const t0 = startSwing();
    const tick = () => {
      setPos(needleAt(t0, profile.speed));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [profile.speed]);
  return <Meter profile={profile} pos={pos} height={height} />;
}

const secs = (n) => `${n.toFixed(n < 1 ? 2 : 1)}s`;

function Art({ scene }) {
  if (scene.art === 'release') {
    // A meter that is actually sweeping, because the entire point of the scene
    // is that the needle does not wait for you.
    return (
      <div style={{ width: '100%' }}>
        <LiveMeter profile={PROFILES[1].profile} height={30} />
        <div style={{ textAlign: 'center', marginTop: 10, fontWeight: 900, color: '#4ade80' }}>
          Let go on the green
        </div>
      </div>
    );
  }

  if (scene.art === 'miss') {
    /**
     * The four outcomes as the numbers meterResult actually returns, read out
     * of the middle of each band rather than typed in. "A shank goes wide" is
     * a thing people nod at; 18° and 13% of the power is a reason to wait.
     */
    const p = PROFILES[1].profile;
    const at = { green: 0, yellow: (p.green + p.yellow) / 2, orange: (p.yellow + p.orange) / 2, red: 1 };
    const rows = ['green', 'yellow', 'orange', 'red'].map((zone) => {
      const r = meterResult(at[zone], p);
      return { zone, ...r };
    });
    const colour = { green: '#4ade80', yellow: '#facc15', orange: '#f97316', red: '#f87171' };
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, width: '100%' }}>
        {rows.map(r => (
          <div key={r.zone} style={{
            display: 'flex', alignItems: 'center', gap: 10,
            padding: '6px 12px', borderRadius: 10, background: 'rgba(255,255,255,0.06)',
          }}>
            <span style={{ width: 62, fontWeight: 900, color: colour[r.zone], fontSize: '0.8rem' }}>
              {r.zone.toUpperCase()}
            </span>
            <span style={{ flex: 1, fontSize: '0.8rem' }}>
              {r.angleDeg === 0 ? 'straight' : `${Math.round(Math.abs(r.angleDeg))}° off line`}
            </span>
            <span style={{ fontSize: '0.78rem', opacity: r.powerMult < 1 ? 1 : 0.45 }}>
              {r.powerMult < 1 ? `−${Math.round((1 - r.powerMult) * 100)}% power` : 'full power'}
            </span>
          </div>
        ))}
      </div>
    );
  }

  if (scene.art === 'windows') {
    /**
     * The three meters at the same width, so the green bands can be compared
     * by eye, with the time each one gives you underneath. Drawn from the real
     * profiles — this IS how wide those bands are in the game.
     */
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: '100%' }}>
        {PROFILES.map(s => (
          <div key={s.id}>
            <div style={{
              display: 'flex', justifyContent: 'space-between',
              fontSize: '0.74rem', marginBottom: 4, opacity: 0.85,
            }}>
              <span>{s.label}</span>
              <b style={{ color: greenSeconds(s.profile) < 0.2 ? '#f87171' : '#e8d5a9' }}>
                {secs(greenSeconds(s.profile))}
              </b>
            </div>
            <Meter profile={s.profile} height={18} />
          </div>
        ))}
      </div>
    );
  }

  if (scene.art === 'putter') {
    return (
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: '2.6rem' }}>⛳</div>
        <div style={{ marginTop: 6, fontWeight: 900, color: '#60a5fa' }}>
          No meter on the green
        </div>
        <div style={{ fontSize: '0.74rem', opacity: 0.8 }}>putting is all touch</div>
      </div>
    );
  }

  return null;
}

/**
 * Starting a swing, OUTSIDE the component.
 *
 * `performance.now()` in a component body is `react-hooks` "Cannot call impure
 * function during render" even when the only caller is an onClick — the rule
 * cannot tell a handler from render, and this repo's lint gate is a ratchet.
 * Same reason the racing walkthrough's lap loop lives at module scope.
 */
function startSwing() {
  return performance.now();
}

/** Where the needle is right now, for a swing that began at `startedAt`. */
function needleAt(startedAt, speed) {
  return meterNeedlePos((performance.now() - startedAt) / 1000, speed);
}

/**
 * ── THREE REAL SWINGS, HARDEST LAST ─────────────────────────────────────────
 *
 * Deliberately NOT the golf course. There is no ball, no hole and no club
 * selection here, because none of those is what a first round goes wrong on.
 * What it shares is every function that decides the shot: meterProfile for the
 * bands, meterNeedlePos for the needle and meterResult for the verdict.
 *
 * The order matters more than it looks. Handed the hardest swing first,
 * everybody misses and concludes the game is a reflex test. Handed the gentle
 * one first they hit it, and then FEEL the window closing — which is the whole
 * lesson and is not a thing that can be read.
 */
function SwingPractice({ onDone, onSkip }) {
  const [i, setI] = useState(0);
  const [results, setResults] = useState([]);
  const [locked, setLocked] = useState(null);   // the shot just taken
  const startRef = useRef(0);
  const rafRef = useRef(0);
  const [pos, setPos] = useState(-1);
  /**
   * STATE, not `startRef.current > 0`.
   *
   * Deriving it from the ref is the obvious version and it is `react-hooks`
   * "Cannot access refs during render" — rightly, because a ref is a value
   * React has not been told changed, so the button on screen and the swing
   * actually in progress could disagree. The ref still holds the start TIME,
   * which only the animation frame and the release handler read.
   */
  const [swinging, setSwinging] = useState(false);

  const swing = SWINGS[Math.min(i, SWINGS.length - 1)];
  const profile = meterProfile(swing.club, swing.power, swing.strokes);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const begin = () => {
    startRef.current = startSwing();
    setLocked(null);
    setSwinging(true);
    const tick = () => {
      setPos(needleAt(startRef.current, profile.speed));
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const release = () => {
    if (!swinging) return;
    cancelAnimationFrame(rafRef.current);
    const at = needleAt(startRef.current, profile.speed);
    const result = meterResult(at, profile);
    setPos(at);
    setLocked({ ...result, at });
    setSwinging(false);
    startRef.current = 0;
  };

  const nextSwing = () => {
    const all = [...results, { swing: swing.id, ...locked }];
    setResults(all);
    setLocked(null);
    setPos(-1);
    if (all.length >= SWINGS.length) { onDone(all); return; }
    setI(i + 1);
  };

  const label = { green: 'PERFECT!', yellow: 'GOOD', orange: 'OFF-LINE!', red: 'SHANK!' };

  return (
    <div className="tut-wrap">
      <div className="tut">
        <div className="tut-head">
          <span className="tut-n">Swing {Math.min(i + 1, SWINGS.length)} of {SWINGS.length}</span>
          <button className="tut-skip" onClick={onSkip}>Skip the swings</button>
        </div>

        <div style={{ textAlign: 'center' }}>
          <div style={{ fontWeight: 900 }}>{swing.label}</div>
          <div style={{ fontSize: '0.74rem', opacity: 0.75 }}>
            {swing.note} · {secs(greenSeconds(profile))} in the green
          </div>
        </div>

        <Meter profile={profile} pos={pos} height={30} />

        <div className="tut-body" style={{ minHeight: '3.2em' }}>
          {locked
            ? <>
              <b style={{
                color: { green: '#4ade80', yellow: '#facc15', orange: '#f97316', red: '#f87171' }[locked.zone],
              }}>{label[locked.zone]}</b>
              {' '}
              {locked.angleDeg === 0
                ? 'Straight where you aimed.'
                : `${Math.round(Math.abs(locked.angleDeg))}° off line`}
              {locked.powerMult < 1 && ` and ${Math.round((1 - locked.powerMult) * 100)}% of the power gone`}
              {locked.angleDeg !== 0 && '.'}
            </>
            : swinging
              ? 'Tap Release the moment it crosses the green.'
              : 'Tap Swing to set the needle going.'}
        </div>

        {!swinging && !locked && (
          <button className="golf-btn primary tut-go" onClick={begin}>Swing</button>
        )}
        {swinging && (
          <button className="golf-btn primary tut-go" onClick={release}>Release</button>
        )}
        {locked && (
          <button className="golf-btn primary tut-go" onClick={nextSwing}>
            {results.length + 1 >= SWINGS.length ? 'Done' : 'Next swing'}
          </button>
        )}
      </div>
    </div>
  );
}
