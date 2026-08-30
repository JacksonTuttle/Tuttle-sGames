import { useEffect, useRef, useState } from 'react';
import TutorialShell from '../../../components/TutorialShell';
import {
  SCENES, ready, TOUR_TRACK_INDEX, CORNER_SLICE, FREE_HITS, lapEnded,
  TOP_SPEED_RADIUS, CORNER_RADIUS, CORNER_THROTTLE_PCT,
} from './utils/racerTour';
import { TRACKS } from './utils/tracks';
import {
  createRaceState, stepCar, formatRaceTime, MAX_WALL_HITS_BEFORE_CRASH,
} from './utils/physics';
import './css/DailyRacer.css';

const TRACK = TRACKS[TOUR_TRACK_INDEX];

/**
 * DailyRacerTutorial — one real lap, seen from above.
 *
 * ── WHY OVERHEAD, WHEN THE GAME IS A CHASE CAMERA ───────────────────────────
 *
 * This is the one tutorial that deliberately shows the game from an angle the
 * game never uses, and it is the whole reason it teaches anything.
 *
 * What costs a new driver their first three attempts is the LINE — that flat
 * out the car's turning circle is more than twice as wide as the corner, so it
 * has to be slowed BEFORE the corner rather than in it. From inside the car you
 * cannot see the line you took; you see a wall arriving. From above you can
 * watch yourself run wide, and the lesson is obvious without anybody writing it
 * down.
 *
 * ── IT IS STILL THE REAL CAR ────────────────────────────────────────────────
 *
 * createRaceState, stepCar and the track come from the live game — same
 * understeer, same wall scrape, same checkpoints, same clock. Only the camera
 * is different. A tutorial with hand-written "physics" would teach a car that
 * does not exist, and the first real lap would undo all of it.
 *
 * It also means no Three.js: the racing game's 3D scene is 868kB of
 * react-three-fiber, and rendering a path from track.points as an SVG costs
 * nothing and shows more.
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
 * The track drawn from its own centreline points.
 *
 * `slice` shows only part of it, for the corner illustration. `car` puts a dot
 * where the car is; `trail` draws where it has been, which is the entire point
 * of looking from above.
 */
function TrackMap({ slice, car, trail, height = 210 }) {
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
      {/**
        * ── EVERYTHING BELOW IS SIZED IN SCREEN PIXELS, NOT TRACK UNITS ───────
        *
        * The road above scales, because road width is a real distance the car
        * is constrained by and it should shrink with the map. The car and its
        * line are not distances — they are annotations, and they were sized in
        * track units like everything else.
        *
        * Measured: the whole circuit is 831 units across, drawn into a 390px
        * column. That is 0.31 px per unit, so the 2.6-unit car dot came out
        * 0.8px across and the 1.6-unit racing line came out a 0.5px hairline.
        * The scene's own instruction is "watch the green line: that is your
        * racing line", and the green line was invisible.
        *
        * `vector-effect="non-scaling-stroke"` pins a stroke to screen pixels
        * whatever the viewBox does. The car is a zero-length round-capped line
        * for the same reason — `r` has no non-scaling equivalent, but a round
        * cap on a point is a dot of exactly the stroke's width.
        */}
      <polyline
        points={shown.map(map).join(' ')}
        fill="none" stroke="rgba(255,255,255,0.28)"
        strokeWidth="1" strokeDasharray="3 5" vectorEffect="non-scaling-stroke"
      />
      {trail && trail.length > 1 && (
        <polyline
          points={trail.map(map).join(' ')}
          fill="none" stroke="#4ade80" strokeWidth="3"
          strokeLinecap="round" strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {car && (
        <line
          x1={car.x - minX + pad} y1={car.z - minZ + pad}
          x2={car.x - minX + pad} y2={car.z - minZ + pad}
          stroke="#fbbf24" strokeWidth="10" strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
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
 * Starting and running a lap, OUTSIDE the component.
 *
 * Not a stylistic choice: `performance.now()` inside a component body is
 * `react-hooks` "Cannot call impure function during render", even when the only
 * caller is an onClick. The rule cannot tell an event handler from render, and
 * this repo's lint gate is a ratchet — so the loop lives out here, where it is
 * plainly not render code, rather than being silenced with a disable comment.
 */
function beginLap() {
  const rs = createRaceState(TRACK);
  rs.phase = 'racing';
  rs.startedAt = performance.now();
  rs.throttle = 1;
  return rs;
}

/** What the throttle drops to while Lift is held — the figure the corner scene
 *  told them they needed, so practising it is practising that sentence. */
export const LIFT_THROTTLE = CORNER_THROTTLE_PCT / 100;

function runLap({ rs, steerRef, throttleRef, onFrame, onFinish, setRaf }) {
  let last = performance.now();
  const frame = () => {
    const now = performance.now();
    // CLAMPED. A backgrounded tab hands back a dt of several seconds, and a
    // single step that large teleports the car through a wall — the clamp is
    // what stops "I switched apps" from ending the lap in a hedge.
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    rs.steer = steerRef.current;
    rs.throttle = throttleRef.current;
    stepCar(rs, dt);
    onFrame();

    if (lapEnded(rs.phase, now - rs.startedAt)) {
      onFinish({ timeMs: rs.timeMs, wallHits: rs.wallHits, crashed: rs.phase === 'crashed' });
      return;
    }
    setRaf(requestAnimationFrame(frame));
  };
  return requestAnimationFrame(frame);
}

/**
 * ── A REAL LAP, DRIVEN WITH THE REAL PHYSICS ────────────────────────────────
 *
 * Deliberately NOT DailyRacerGame. That screen owns the 3D scene, the ghost
 * car, the daily track, the leaderboard write and the coin payout. What this
 * shares is stepCar — so the understeer, the wall scrape, the checkpoints and
 * the clock are all the ones that will decide the first real lap.
 *
 * THREE BUTTONS, HELD DOWN, rather than a joystick. A thumb-stick needs to be
 * under a thumb on a real screen, and a tutorial that spends its practice lap
 * teaching somebody to find the joystick has taught them the wrong thing.
 *
 * ── LIFT IS NOT OPTIONAL, AND IT WAS MISSING ────────────────────────────────
 *
 * This started as two buttons — left and right, with the throttle welded open,
 * on the theory that the car washing wide IS the lesson so the power should
 * stay on. Simulated, that is what a practice lap actually did: full throttle
 * down the opening straight, into the wall at the first hairpin at ~90, and
 * then PINNED there at 35 for the rest of the lap, the nearest track index
 * never advancing again.
 *
 * Which makes it the worst kind of tutorial. The scene immediately before this
 * one says, with a number taken from the physics, that getting down to roughly
 * half throttle BEFORE the corner is the whole skill — and then handed over a
 * car on which that skill was not expressible. Teaching something and then
 * withholding the control that practises it is the same failure as a test that
 * passes with the fix removed.
 *
 * So: left, LIFT, right. The lift drops to exactly the figure the previous
 * scene quoted.
 */
function PracticeLap({ onDone, onSkip }) {
  const rafRef = useRef(0);
  const steerRef = useRef(0);
  const throttleRef = useRef(1);
  const doneRef = useRef(false);
  const [phase, setPhase] = useState('ready');   // ready | racing | done
  /**
   * A SNAPSHOT PER FRAME, IN STATE — not the race state read out of a ref.
   *
   * The loop mutates one long-lived object sixty times a second, so the
   * instinct is to keep it in a ref and read it while rendering. That is
   * `react-hooks` "Cannot access refs during render", and the rule is right:
   * a ref read during render is a value React has not been told changed, so
   * what is on screen and what is in the ref can disagree.
   *
   * The loop copies out the three things the screen actually needs instead.
   * It also removes the forced re-render this used to need, because the
   * snapshot IS the re-render.
   */
  const [snap, setSnap] = useState(null);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const start = () => {
    const rs = beginLap();
    setPhase('racing');
    rafRef.current = runLap({
      rs,
      steerRef,
      throttleRef,
      onFrame: () => setSnap({
        car: { x: rs.car.x, z: rs.car.z },
        speed: Math.round(Math.abs(rs.car.speed)),
        lifting: rs.throttle < 1,
        wallHits: rs.wallHits,
        // Sliced so the array identity changes, which is what tells React the
        // trail grew — mutating one in place would render the old line.
        trail: rs.trajectory.slice(),
      }),
      onFinish: (result) => {
        if (doneRef.current) return;
        doneRef.current = true;
        setPhase(result.crashed ? 'crashed' : 'done');
        onDone(result);
      },
      setRaf: (id) => { rafRef.current = id; },
    });
  };

  return (
    <div className="tut-wrap">
      <div className="tut">
        <div className="tut-head">
          {/* The scrape count is shown AS A LIMIT — "3/5" rather than "3" —
              because a bare number does not tell anybody they are two away
              from the run ending, which is the only reason to show it. */}
          <span
            className="tut-n"
            style={snap && snap.wallHits >= FREE_HITS - 1 ? { color: '#f87171' } : undefined}
          >
            {phase === 'racing' && snap
              ? `${snap.speed} · ${snap.wallHits}/${FREE_HITS} scrapes`
              : 'Practice lap'}
          </span>
          <button className="tut-skip" onClick={onSkip}>Skip the lap</button>
        </div>

        <TrackMap
          car={snap?.car}
          trail={snap?.trail?.length > 1 ? snap.trail : null}
          height={240}
        />

        <div className="tut-body" style={{ minHeight: '2.4em' }}>
          {phase === 'ready'
            ? 'The throttle is on unless you hold LIFT. Steer with the arrows, and lift '
              + 'BEFORE the corners rather than in them.'
            : phase === 'crashed'
              ? `That was ${MAX_WALL_HITS_BEFORE_CRASH} walls — the car is broken and the lap is over.`
              : phase === 'done'
                ? 'Lap done.'
                : `Hold LIFT before a corner — it drops you to ${CORNER_THROTTLE_PCT}%, which is `
              + 'what fits. Watch the green line: that is your racing line.'}
        </div>

        {phase === 'ready' && (
          <button className="golf-btn primary tut-go" onClick={start}>Go</button>
        )}

        {/**
         * THE HANDLERS ARE WRITTEN OUT ON EACH BUTTON, four times over,
         * rather than produced by a `hold(ref, on, off)` helper.
         *
         * The helper is the obvious way to write this and it is a lint
         * error: `react-hooks/refs` reports "passing a ref to a function may
         * read its value during render" for `hold(steerRef, ...)`, and
         * hiding the ref behind a setter closure does not help — the rule
         * follows the closure. It cannot tell a helper that only ever WRITES
         * from an event apart from one that reads during render, and this
         * repo's lint gate is a ratchet, so the repetition is the price of
         * not adding a disable comment.
         */}
        {phase === 'racing' && (
          <div className="tut-choices">
            <button
              className="tut-choice" style={{ fontSize: '1.4rem' }}
              aria-label="Steer left"
              onPointerDown={(e) => { e.preventDefault(); steerRef.current = -1; }}
              onPointerUp={() => { steerRef.current = 0; }}
              onPointerLeave={() => { steerRef.current = 0; }}
              onPointerCancel={() => { steerRef.current = 0; }}
            >◀</button>
            <button
              className="tut-choice"
              style={{
                fontWeight: 900,
                // Lit while it is doing something, because a held button that
                // looks identical held and released teaches nothing about what
                // it did to the car.
                color: snap?.lifting ? '#4ade80' : undefined,
              }}
              onPointerDown={(e) => { e.preventDefault(); throttleRef.current = LIFT_THROTTLE; }}
              onPointerUp={() => { throttleRef.current = 1; }}
              onPointerLeave={() => { throttleRef.current = 1; }}
              onPointerCancel={() => { throttleRef.current = 1; }}
            >
              LIFT
            </button>
            <button
              className="tut-choice" style={{ fontSize: '1.4rem' }}
              aria-label="Steer right"
              onPointerDown={(e) => { e.preventDefault(); steerRef.current = 1; }}
              onPointerUp={() => { steerRef.current = 0; }}
              onPointerLeave={() => { steerRef.current = 0; }}
              onPointerCancel={() => { steerRef.current = 0; }}
            >▶</button>
          </div>
        )}
      </div>
    </div>
  );
}
