import { useEffect, useRef, useState } from 'react';
import TutorialShell from '../../../components/TutorialShell';
import {
  SCENES, ready, TOUR_TRACK_INDEX, CORNER_SLICE, FREE_HITS, lapEnded,
  TOP_SPEED_RADIUS, CORNER_RADIUS, CORNER_THROTTLE_PCT,
} from './utils/racerTour';
import { TRACKS } from './utils/tracks';
import DailyRacerScene from './DailyRacerScene';
import { useRacerJoystick } from '../../../hooks/useRacerJoystick';
import { createRaceState, formatRaceTime, MAX_WALL_HITS_BEFORE_CRASH } from './utils/physics';
import './css/DailyRacer.css';

const TRACK = TRACKS[TOUR_TRACK_INDEX];

/**
 * The start gantry, permanently green.
 *
 * The real game runs a five-light sequence with a random hold, because that is
 * a reaction test worth points. A tutorial that made somebody sit through it —
 * and could fail them for a jump start — would be testing before it had
 * taught, so the practice lap simply begins with the lights already out.
 */
const LIGHTS_OUT = { current: { lit: 5, out: true } };

/**
 * DailyRacerTutorial — three things nobody can see from inside the car, then a
 * lap of the actual game.
 *
 * ── THE PRACTICE IS THE REAL SCREEN ─────────────────────────────────────────
 *
 * It was not, at first, and that is the note worth keeping. Version one drove a
 * top-down SVG map with three tap buttons, reasoning that from above you can
 * see the line you took. The owner played it and said it "is nothing like the
 * actual game" — which was the correct verdict. It now renders DailyRacerScene
 * with useRacerJoystick: the same chase camera, the same car, the same control.
 *
 * ── THE DIAGRAMS ARE STILL DIAGRAMS, AND THAT IS FINE ───────────────────────
 *
 * The teaching scenes before the lap still draw a map and a pair of circles.
 * That is not the same mistake: nobody mistakes a diagram of two turning
 * circles for gameplay, and the circles make an argument the 3D view cannot —
 * you genuinely cannot see, from behind the car, that its turning circle is
 * more than twice the width of the corner ahead. What was wrong was the thing
 * you PLAY being a different game.
 */
export default function DailyRacerTutorial({ onClose }) {
  const [lap, setLap] = useState(null);

  return (
    <TutorialShell
      scenes={SCENES}
      onClose={onClose}
      ready={(scene) => ready(scene, { driven: !!lap })}
      renderArt={(scene) => <Art scene={scene} />}
      afterBody={(scene) => (scene.id === 'done' && lap ? (
        <div className="tut-note">
          {lap.timeMs
            ? <>You went round in <b>{formatRaceTime(lap.timeMs)}</b>
              {lap.wallHits > 0 && <> with {lap.wallHits} scrape{lap.wallHits === 1 ? '' : 's'}</>}.</>
            : lap.crashed
              // Said plainly, because the scene before this one promised it
              // would happen and a vague "no lap recorded" would read as the
              // tutorial having broken rather than as the rule being kept.
              ? <>That was {lap.wallHits} scrapes — the car broke and the lap did not count.
                It works exactly the same way in the real one.</>
              : 'No lap recorded — the real one is not timed against anybody either.'}
        </div>
      ) : null)}
      takeover={(scene, { next }) => (scene.id === 'play' ? (
        <PracticeLap
          onDone={(r) => { setLap(r); next(); }}
          onSkip={() => { setLap({ timeMs: null }); next(); }}
        />
      ) : null)}
    />
  );
}

/**
 * The track drawn from its own centreline points — a MAP, and nothing more.
 *
 * It used to also plot the car and the line it had driven, because the
 * practice lap was played on it. The lap is the real 3D scene now, so all that
 * is left is the two jobs a map is actually good at: showing the shape of the
 * circuit, and framing one corner (`slice`) for the turning-circle diagram.
 */
function TrackMap({ slice, height = 210 }) {
  const pts = TRACK.points;
  const from = slice ? Math.floor(pts.length * slice[0]) : 0;
  const to = slice ? Math.floor(pts.length * slice[1]) : pts.length;
  const shown = pts.slice(from, to);
  if (!shown.length) return null;

  const xs = shown.map(p => p.x), zs = shown.map(p => p.z);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const pad = 14;
  const w = Math.max(1, maxX - minX) + pad * 2;
  const h = Math.max(1, maxZ - minZ) + pad * 2;
  const map = (p) => `${p.x - minX + pad},${p.z - minZ + pad}`;

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      style={{ width: '100%', height, display: 'block' }}
      aria-hidden="true"
    >
      {/* The road: one thick stroke down the centreline at the track's own
          width, which is what the car is actually constrained by. */}
      <polyline
        points={shown.map(map).join(' ')}
        fill="none" stroke="rgba(255,255,255,0.13)"
        strokeWidth={TRACK.widths?.[from] ?? 15}
        strokeLinecap="round" strokeLinejoin="round"
      />
      <polyline
        points={shown.map(map).join(' ')}
        fill="none" stroke="rgba(255,255,255,0.28)"
        strokeWidth="1" strokeDasharray="3 5" vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Art({ scene }) {
  if (scene.art === 'corner') {
    /**
     * The two circles, AT THE SAME SCALE, over the corner in question.
     *
     * This is the one piece of art here that has to argue rather than
     * illustrate. Told "the car cannot turn tightly enough" people nod and
     * carry on holding the throttle down; shown a circle more than twice the
     * width of the bend it is supposed to fit inside, there is nothing left to
     * argue with. Both radii come from the same functions the body text prints
     * its numbers from, so the picture and the sentence cannot disagree.
     *
     * TANGENT TO A COMMON BASELINE, not concentric.
     *
     * Concentric was the first attempt and it was wrong twice over: the
     * viewBox was shorter than the circles, so both came out clipped into
     * arcs, and even uncut a pair of rings sharing a centre reads as a target
     * rather than as two turns. Sitting them both on one line is the driving
     * situation — same point on the road, two very different sweeps — and it
     * is the reason the size difference lands without a caption.
     */
    const pad = 10;
    const box = TOP_SPEED_RADIUS * 2 + pad * 2;
    const base = box - pad;
    return (
      <div style={{ width: '100%' }}>
        <TrackMap slice={CORNER_SLICE} height={130} />
        <svg viewBox={`0 0 ${box} ${box}`}
          style={{ width: '100%', maxHeight: 168, display: 'block' }} aria-hidden="true">
          <line x1={pad} y1={base} x2={box - pad} y2={base}
            stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />
          <circle cx={box / 2} cy={base - TOP_SPEED_RADIUS} r={TOP_SPEED_RADIUS}
            fill="none" stroke="#f87171" strokeWidth="2" strokeDasharray="5 4" />
          <circle cx={box / 2} cy={base - CORNER_RADIUS} r={CORNER_RADIUS}
            fill="none" stroke="#4ade80" strokeWidth="2.4" />
        </svg>
        <div style={{
          display: 'flex', justifyContent: 'center', gap: 14,
          fontSize: '0.72rem', marginTop: 4,
        }}>
          <span style={{ color: '#f87171' }}>flat out ({TOP_SPEED_RADIUS})</span>
          <span style={{ color: '#4ade80' }}>the corner ({CORNER_RADIUS})</span>
        </div>
      </div>
    );
  }

  if (scene.art === 'wall') {
    /**
     * The damage track, drawn as the counter the game keeps.
     *
     * Shown rather than described because "you get five" is a number people
     * nod at and forget, while five amber marks and one red one is a thing
     * they recognise the moment the counter in the corner of the practice lap
     * starts filling up.
     */
    return (
      <div style={{ textAlign: 'center' }}>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 6, marginBottom: 8 }}>
          {Array.from({ length: MAX_WALL_HITS_BEFORE_CRASH }, (_, i) => (
            <span key={i} style={{ fontSize: '1.5rem', opacity: i === FREE_HITS ? 1 : 0.85 }}>
              {i === FREE_HITS ? '💥' : '🧱'}
            </span>
          ))}
        </div>
        <div style={{ fontWeight: 900, color: '#fbbf24' }}>
          {FREE_HITS} scrapes cost you speed
        </div>
        <div style={{ fontSize: '0.74rem', opacity: 0.8 }}>the next one ends the run</div>
      </div>
    );
  }

  // map / done — the whole circuit, with its real name and length.
  return (
    <div style={{ width: '100%' }}>
      <TrackMap />
      <div style={{ textAlign: 'center', fontSize: '0.74rem', opacity: 0.8 }}>
        {TRACK.name} · {TRACK.length}m
      </div>
    </div>
  );
}


/**
 * ── THE PRACTICE LAP IS THE ACTUAL GAME SCREEN ──────────────────────────────
 *
 * It was not, and that is the note worth keeping. The first version drove a
 * top-down SVG map with three tap buttons, on the reasoning that from above
 * you can see the line you took and the 3D scene is 868kB of
 * react-three-fiber.
 * The owner played it and said it "is nothing like the actual game", which was
 * exactly right: every other walkthrough in this app practises on the real
 * thing — the real dealer, the real dictionary, the real board — and this one
 * had swapped in a different game that happened to share a physics module.
 *
 * So it renders DailyRacerScene, the same chase camera and car the game uses,
 * driven by useRacerJoystick, the same control. Not a lookalike of either: the
 * same components, so they cannot drift apart.
 *
 * The bundle argument turned out to be backwards as well. DailyRacerGame
 * imports DailyRacerScene at the top of the file, and the tutorial is only ever
 * opened FROM that screen — so by the time anybody can reach this, three.js is
 * already loaded. It costs nothing and it never was going to.
 *
 * WHAT IS LEFT OUT is only what would make it count: no lights sequence, no
 * ghost car, no leaderboard, no coins, no daily track. The lap starts in
 * 'racing' immediately, and nothing is written anywhere.
 */
function PracticeLap({ onDone, onSkip }) {
  const wrapRef = useRef(null);
  const joyBaseRef = useRef(null);
  const joyKnobRef = useRef(null);
  const rsRef = useRef(null);
  const doneRef = useRef(false);
  if (rsRef.current == null) rsRef.current = createRaceState(TRACK);

  const [hud, setHud] = useState({ speed: 0, hits: 0, ms: 0 });
  const [started, setStarted] = useState(false);

  useRacerJoystick({ active: started, wrapRef, rsRef, joyBaseRef, joyKnobRef });

  /**
   * A DISPLAY loop, and only a display loop.
   *
   * The scene owns the driving — ChaseRig calls stepCar from its own useFrame —
   * so there is no second copy of the simulation here to drift from the game's.
   * This reads the numbers out for the HUD and asks whether the lap is over,
   * which is exactly what DailyRacerGame's own HUD state does.
   */
  useEffect(() => {
    if (!started) return undefined;
    let raf = 0;
    const tick = () => {
      const rs = rsRef.current;
      if (rs) {
        const ms = rs.startedAt ? performance.now() - rs.startedAt : 0;
        setHud({ speed: Math.round(Math.abs(rs.car.speed)), hits: rs.wallHits, ms });
        if (!doneRef.current && lapEnded(rs.phase, ms)) {
          doneRef.current = true;
          onDone({ timeMs: rs.timeMs, wallHits: rs.wallHits, crashed: rs.phase === 'crashed' });
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [started, onDone]);

  const start = () => {
    const rs = rsRef.current;
    rs.startedAt = performance.now();
    rs.phase = 'racing';
    setStarted(true);
  };

  return (
    <div className="tut-wrap">
      <div className="tut tut-full">
        <div className="tut-head">
          <span className="tut-n" style={hud.hits >= FREE_HITS - 1 ? { color: '#f87171' } : undefined}>
            {started ? `${hud.speed} km/h · ${hud.hits}/${FREE_HITS} damage` : 'Practice lap'}
          </span>
          <button className="tut-skip" onClick={onSkip}>Skip the lap</button>
        </div>

        <div className="dr-canvas-wrap tut-canvas" ref={wrapRef}>
          <DailyRacerScene
            rsRef={rsRef}
            track={TRACK}
            lightsRef={LIGHTS_OUT}
            ghostTrajectory={null}
          />
          <div className="dr-timer">{formatRaceTime(started ? hud.ms : 0)}</div>
          <div className="dr-speed">{hud.speed} <span>km/h</span></div>

          {/* The same drag-anywhere stick as the game, from the same hook. */}
          <div className="dr-joystick" ref={joyBaseRef}>
            <div className="dr-joy-knob" ref={joyKnobRef} />
          </div>

          {!started && (
            <div className="tut-overlay">
              <button className="golf-btn primary tut-go" onClick={start}>Go</button>
              <div className="tut-overlay-note">
                Drag anywhere: up to accelerate, sideways to steer, down to brake.
                Ease off before the corners.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
