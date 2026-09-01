import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TutorialShell from '../../../components/TutorialShell';
import {
  SCENES, ready, TOUR_TRACK_INDEX, TOUR_LAPS, TOUR_AI_DIFFICULTY,
  DRAFT_PCT, DRAFT_TOP_SPEED, PLAIN_TOP_SPEED,
  VICTIM_LOSES_PCT, ATTACKER_DROP, VICTIM_MAX_SPEED_LOSS, VICTIM_SPIN_DEG,
  CATCHUP_LAST_PCT, CATCHUP_THIRD_PCT, CATCHUP_SECOND_PCT, CATCHUP_TOP_SPEED,
} from './utils/grandPrixTour';
import {
  createGpCarState, stepGpCar, resolveCarCollisions, computeGpAIInput,
  updateRaceBoosts, DRAFT_RANGE, DRAFT_LATERAL, WALL_HIT_SPEED_CAP,
} from './utils/physics';
import { startingGridPosition } from './utils/roomLogic';
import { TRACKS } from '../dailyRacer/utils/tracks';
import { formatRaceTime } from '../dailyRacer/utils/physics';
import GrandPrixScene from './GrandPrixScene';
import { useRacerJoystick } from '../../../hooks/useRacerJoystick';
import './css/GrandPrix.css';
import '../dailyRacer/css/DailyRacer.css';

const TRACK = TRACKS[TOUR_TRACK_INDEX];
const ME = 'you';
const RIVAL = 'ai-1';

/** Lights already out — the same reasoning as the Daily Racer walkthrough:
 *  a tutorial should not run a reaction test before it has taught anything. */
const LIGHTS_OUT = { current: { lit: 5, out: true } };

/** How long the practice race may run before it gives up on itself. */
const RACE_LIMIT_MS = 180000;

/**
 * GrandPrixTutorial — the three things that make racing a person different
 * from racing a clock, then a real race against one AI.
 *
 * ── THE SLIPSTREAM IS THE WHOLE REASON THIS EXISTS ──────────────────────────
 *
 * Grand Prix has a +15% top-speed tow for sitting behind somebody on a
 * straight, and NOTHING says so — not the rules card, not the HUD until it is
 * already happening. It is the entire overtaking game and it is completely
 * undiscoverable. Somebody who never learns it will never pass anybody on a
 * straight and will never work out why the AI keeps reeling them back in.
 *
 * ── AND ONE THING HAS TO BE UNLEARNED ───────────────────────────────────────
 *
 * The Daily Racer walkthrough teaches, correctly, that the sixth wall breaks
 * the car and ends the run. That is false here — Grand Prix has no crashes at
 * all. Carrying the Daily Racer lesson across makes people drive far more
 * carefully than the game requires, so the first scene spends itself undoing
 * a lesson this app taught them on purpose.
 *
 * ── THE PRACTICE IS THE REAL SCREEN ─────────────────────────────────────────
 *
 * GrandPrixScene, useRacerJoystick and the real physics loop — the same
 * updateRaceBoosts → stepGpCar → resolveCarCollisions the live race runs, and
 * the same computeGpAIInput driving the rival. Learned the hard way on the
 * racing walkthrough, which shipped a top-down lookalike and was told, fairly,
 * that it was "nothing like the actual game".
 */
export default function GrandPrixTutorial({ onClose }) {
  const [result, setResult] = useState(null);

  return (
    <TutorialShell
      scenes={SCENES}
      onClose={onClose}
      ready={(scene) => ready(scene, { raced: !!result })}
      renderArt={(scene) => <Art scene={scene} />}
      afterBody={(scene) => (scene.id === 'done' && result ? (
        <div className="tut-note">
          {result.timeMs
            ? <>You went round in <b>{formatRaceTime(result.timeMs)}</b>
              {result.won ? ', ahead of the AI.' : '.'}
              {result.drafted
                ? ' You caught the tow at least once — that is the bit that wins races.'
                : ' You never picked up the slipstream — next time, tuck in behind on the straight.'}</>
            : 'No time recorded — nothing here counts for anything anyway.'}
        </div>
      ) : null)}
      takeover={(scene, { next }) => (scene.id === 'play' ? (
        <PracticeRace
          onDone={(r) => { setResult(r); next(); }}
          onSkip={() => { setResult({ timeMs: null }); next(); }}
        />
      ) : null)}
    />
  );
}

function Art({ scene }) {
  if (scene.art === 'nocrash') {
    return (
      <div style={{ textAlign: 'center' }}>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 18, marginBottom: 10 }}>
          <div>
            <div style={{ fontSize: '1.8rem' }}>💥</div>
            <div style={{ fontSize: '0.68rem', opacity: 0.7, marginTop: 2 }}>Daily Racer</div>
            <div style={{ fontSize: '0.72rem', color: '#f87171', fontWeight: 800 }}>6th wall = DNF</div>
          </div>
          <div>
            <div style={{ fontSize: '1.8rem' }}>🧱</div>
            <div style={{ fontSize: '0.68rem', opacity: 0.7, marginTop: 2 }}>Grand Prix</div>
            <div style={{ fontSize: '0.72rem', color: '#4ade80', fontWeight: 800 }}>
              capped at {WALL_HIT_SPEED_CAP}
            </div>
          </div>
        </div>
        <div style={{ fontSize: '0.76rem', opacity: 0.8 }}>
          Same car, opposite rule
        </div>
      </div>
    );
  }

  if (scene.art === 'bump') {
    /**
     * Side by side, because the whole point is that the deal runs the OTHER
     * way from what people assume. Seeing "−25" next to "−18 at most" is the
     * only way that lands; said in a sentence it reads as a detail.
     */
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
        {[
          ['You drove in', `−${ATTACKER_DROP} speed, flat — you keep your line`, '#f87171'],
          ['They got hit', `−${VICTIM_LOSES_PCT}% (never more than ${VICTIM_MAX_SPEED_LOSS}), `
            + `but spun up to ${VICTIM_SPIN_DEG}° off line`, '#facc15'],
        ].map(([who, what, colour]) => (
          <div key={who} style={{
            display: 'flex', alignItems: 'center', gap: 10,
            padding: '9px 13px', borderRadius: 10, background: 'rgba(255,255,255,0.06)',
          }}>
            <span style={{ width: 96, fontWeight: 900, fontSize: '0.78rem', color: colour }}>
              {who}
            </span>
            <span style={{ flex: 1, fontSize: '0.8rem' }}>{what}</span>
          </div>
        ))}
      </div>
    );
  }

  if (scene.art === 'draft') {
    /**
     * The tow drawn as the box it actually is: a car ahead, and the zone
     * behind it you have to be inside. Dimensions come from DRAFT_RANGE and
     * DRAFT_LATERAL, so the picture is the real shape rather than a suggestion
     * of one — being "roughly behind" is not enough and the narrowness is the
     * point.
     */
    /**
     * DRAWN TO TRUE SCALE, and the first version was not.
     *
     * It scaled the width by 3.2 and left the length alone, which made the tow
     * zone look roughly square. The real one is 8 units across and 32 long —
     * four times longer than wide — and being narrow is the entire point: a
     * player who thinks "roughly behind them" is enough will keep losing the
     * tow and never know why. Same units on both axes, so the picture argues
     * for itself.
     */
    const halfW = DRAFT_LATERAL;
    const len = DRAFT_RANGE;
    const carW = 3.2;
    const pad = 3;
    const vw = halfW * 2 + pad * 2;
    const vh = len + 12 + pad * 2;
    const cx = vw / 2;
    return (
      <div style={{ width: '100%', textAlign: 'center' }}>
        <svg viewBox={`0 0 ${vw} ${vh}`}
          style={{ width: '100%', maxHeight: 250, display: 'block' }} aria-hidden="true">
          {/* the car ahead, at its real width relative to the zone */}
          <rect x={cx - carW / 2} y={pad} width={carW} height={9} rx="1" fill="#facc15" />
          {/* the tow zone directly behind it */}
          <rect
            x={cx - halfW} y={pad + 11} width={halfW * 2} height={len} rx="1"
            fill="rgba(74,222,128,0.16)" stroke="#4ade80"
            strokeDasharray="2 1.5" strokeWidth="0.5"
          />
          <text x={cx} y={pad + 11 + len / 2} textAnchor="middle"
            fill="#4ade80" fontSize="4" fontWeight="700">+{DRAFT_PCT}%</text>
        </svg>
        <div style={{ fontSize: '0.74rem', opacity: 0.85, marginTop: 6 }}>
          {PLAIN_TOP_SPEED} → <b style={{ color: '#4ade80' }}>{DRAFT_TOP_SPEED}</b> top speed,
          on straights only
        </div>
      </div>
    );
  }

  if (scene.art === 'catchup') {
    /**
     * The whole table at once, as four bars, because the shape of it IS the
     * lesson: the help does not arrive gradually, it is nothing at all in the
     * lead and a big step at the back.
     *
     * Bars sized off the same constants the sentence quotes, so a retune of
     * the boost table moves the picture with it. The Daily Racer walkthrough
     * shipped twice with art that contradicted its own caption — a demo word
     * with no diagonals under a paragraph about diagonals, and a bump scene
     * drawn the wrong way round — and both times the cause was a picture drawn
     * from what the author believed rather than from the numbers.
     */
    const rows = [
      { place: '1st', pct: 0 },
      { place: '2nd', pct: CATCHUP_SECOND_PCT },
      { place: '3rd', pct: CATCHUP_THIRD_PCT },
      { place: 'Last', pct: CATCHUP_LAST_PCT },
    ];
    const max = CATCHUP_LAST_PCT;
    return (
      <div style={{ width: '100%', maxWidth: 300, margin: '0 auto' }}>
        {rows.map(({ place, pct }) => (
          <div key={place} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 7 }}>
            <span style={{
              width: 38, textAlign: 'right', fontSize: '0.76rem', fontWeight: 700,
              opacity: pct ? 1 : 0.5,
            }}>{place}</span>
            <div style={{ flex: 1, height: 18, background: 'rgba(255,255,255,0.06)', borderRadius: 4 }}>
              <div style={{
                width: `${(pct / max) * 100}%`, height: '100%', borderRadius: 4,
                background: pct === max ? '#4ade80' : 'rgba(74,222,128,0.5)',
              }} />
            </div>
            <span style={{
              width: 40, fontSize: '0.74rem', fontWeight: 700,
              color: pct ? '#4ade80' : 'rgba(255,255,255,0.4)',
            }}>{pct ? `+${pct}%` : '—'}</span>
          </div>
        ))}
        <div style={{ fontSize: '0.72rem', opacity: 0.85, marginTop: 8, textAlign: 'center' }}>
          last place, in a tow: <b style={{ color: '#4ade80' }}>{CATCHUP_TOP_SPEED}</b>
          {' '}vs the leader's {PLAIN_TOP_SPEED}
        </div>
      </div>
    );
  }

  return null;
}

/**
 * ── A REAL RACE, TWO CARS, ONE LAP ──────────────────────────────────────────
 *
 * Deliberately not GrandPrixAIGame — that screen owns the lobby, the results
 * table and the coin payout. What this shares is everything that decides the
 * racing: the scene, the joystick, stepGpCar, updateRaceBoosts,
 * resolveCarCollisions and computeGpAIInput.
 *
 * THE AI STARTS ON POLE, on purpose. The slipstream is the thing this whole
 * walkthrough is for, and you cannot draft a car that is behind you — starting
 * second means the tow is available in the first few seconds rather than
 * something that might never come up.
 */
function PracticeRace({ onDone, onSkip }) {
  const wrapRef = useRef(null);
  const joyBaseRef = useRef(null);
  const joyKnobRef = useRef(null);
  const carsRef = useRef(null);
  const doneRef = useRef(false);
  const startedAtRef = useRef(0);
  const draftedRef = useRef(false);

  if (carsRef.current == null) {
    const cars = {};
    // Grid slot 0 is pole and goes to the AI — see the note above.
    for (const [uid, slot] of [[RIVAL, 0], [ME, 1]]) {
      const rs = createGpCarState(TRACK, TOUR_LAPS);
      const g = startingGridPosition(TRACK, slot);
      rs.car.x = g.x; rs.car.z = g.z; rs.car.heading = g.heading;
      cars[uid] = rs;
    }
    carsRef.current = cars;
  }

  const [started, setStarted] = useState(false);
  const [hud, setHud] = useState({ speed: 0, ms: 0, slip: false });

  /**
   * A stable rsRef view onto "my" car for the shared joystick hook, which
   * wants `.current` while the cars live in a map. useMemo rather than a ref
   * written during render — the getter runs inside event handlers, never while
   * rendering, which is what keeps `react-hooks/refs` happy and honest.
   */
  const myCarRef = useMemo(() => ({ get current() { return carsRef.current?.[ME]; } }), []);
  useRacerJoystick({ active: started, wrapRef, rsRef: myCarRef, joyBaseRef, joyKnobRef });

  /**
   * The frame loop, run from the scene's own render callback so the sim ticks
   * on the same clock the camera does. Same order as the live race: tow first
   * (it needs every car's position before anybody moves), then the cars, then
   * push apart whatever ended up overlapping.
   */
  const onFrame = useCallback((dt) => {
    const cars = carsRef.current;
    const mine = cars[ME];
    if (!mine || !startedAtRef.current) return;

    updateRaceBoosts(Object.values(cars));
    stepGpCar(mine, dt);
    if (mine.draftBoost) draftedRef.current = true;

    const all = Object.values(cars);
    const rival = cars[RIVAL];
    if (rival) {
      const { throttle, steer } = computeGpAIInput(rival, TOUR_AI_DIFFICULTY, all);
      rival.throttle = throttle; rival.steer = steer;
      stepGpCar(rival, dt);
    }
    resolveCarCollisions(all);

    const elapsed = performance.now() - startedAtRef.current;
    setHud({
      speed: Math.round(Math.abs(mine.car.speed)),
      ms: mine.phase === 'finished' && mine.timeMs != null ? mine.timeMs : elapsed,
      slip: !!mine.draftBoost,
    });

    if (!doneRef.current && (mine.phase === 'finished' || elapsed > RACE_LIMIT_MS)) {
      doneRef.current = true;
      onDone({
        timeMs: mine.timeMs,
        drafted: draftedRef.current,
        won: !!(rival && rival.phase !== 'finished'),
      });
    }
  }, [onDone]);

  const start = () => {
    for (const rs of Object.values(carsRef.current)) {
      rs.phase = 'racing';
      rs.startedAt = performance.now();
    }
    startedAtRef.current = performance.now();
    setStarted(true);
  };

  useEffect(() => () => { doneRef.current = true; }, []);

  // isAI on the rival so the scene draws no name tag over it — the walkthrough
  // is one person against one computer, and a floating "Player" label would be
  // the first thing a new player ever saw.
  const players = [
    { uid: RIVAL, bodyColor: '#f87171', isAI: true },
    { uid: ME, bodyColor: '#4ade80' },
  ];

  return (
    <div className="tut-wrap">
      <div className="tut tut-full">
        <div className="tut-head">
          <span className="tut-n">
            {started ? `${hud.speed} km/h` : 'Practice race'}
          </span>
          <button className="tut-skip" onClick={onSkip}>Skip the race</button>
        </div>

        <div className="dr-canvas-wrap tut-canvas" ref={wrapRef}>
          <GrandPrixScene
            carsRef={carsRef}
            players={players}
            myUid={ME}
            track={TRACK}
            lightsRef={LIGHTS_OUT}
            crashInfoRef={NO_CRASHES}
            onFrame={onFrame}
          />
          <div className="dr-timer">{formatRaceTime(started ? hud.ms : 0)}</div>
          <div className="dr-speed">{hud.speed} <span>km/h</span></div>
          {/* The game's own badge. Seeing it light up IS the lesson — the
              scene before this one is only there to explain what it means. */}
          {hud.slip && <div className="gp-slipstream">⚡ SLIPSTREAM</div>}

          <div className="dr-joystick" ref={joyBaseRef}>
            <div className="dr-joy-knob" ref={joyKnobRef} />
          </div>

          {!started && (
            <div className="tut-overlay">
              <button className="golf-btn primary tut-go" onClick={start}>Go</button>
              <div className="tut-overlay-note">
                You start second. Catch the red car on the straight and sit right
                behind it — watch for ⚡ SLIPSTREAM and your speed going past {PLAIN_TOP_SPEED}.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Grand Prix has no crashes, so the shared Explosion never fires — but the
 *  scene expects the ref to exist. */
const NO_CRASHES = { current: null };
