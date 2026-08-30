/**
 * racerTour.js — the script the Daily Racer walkthrough reads from.
 *
 * ── WHAT A NEW DRIVER ACTUALLY NEEDS TOLD ──────────────────────────────────
 *
 * Not the controls. There is a joystick and it does what a joystick does.
 * What costs people their first three attempts is entirely about SPEED, and
 * none of it is visible from inside the car:
 *
 *   1. THE CAR CANNOT TURN AT FULL SPEED. Not "should not" — cannot. Flat out
 *      its tightest possible circle is more than twice the radius of the
 *      tightest corner on the track, so arriving there at full throttle puts
 *      you in the wall no matter how hard you steer. See the long note further
 *      down: this replaced a scene that told people the opposite.
 *   2. A SCRAPE IS SURVIVABLE AND THE SIXTH ONE IS NOT. People treat the first
 *      scrape as a disaster and give up, and panicking after one costs more
 *      than the scrape did — but there IS a limit, and nothing on screen says
 *      what it is until the car stops dead.
 *   3. IT IS ONE LAP AGAINST THE CLOCK, not a race. There is nobody to
 *      overtake — the only opponent is the time, and everybody drives the same
 *      track that day.
 *
 * The ghost car, the sectors and the leaderboard all explain themselves the
 * moment they appear.
 *
 * ── THE WALL COUNT IS READ FROM THE PHYSICS, NOT TYPED IN ───────────────────
 *
 * The first draft of this file said a wall "costs you speed, not the run" and
 * that scraping "does not end anything". That was simply false: stepCar breaks
 * the car on the MAX_WALL_HITS_BEFORE_CRASH'th hit — a dead stop, timeMs null,
 * an instant DNF. A tutorial that promises the wall is harmless and then ends
 * somebody's run at the sixth one is worse than no tutorial, because they will
 * believe it was a bug.
 *
 * So the number in the sentence is interpolated from the constant the
 * simulation actually uses. If the limit is ever retuned, the sentence follows
 * it instead of quietly becoming a lie again.
 */
import { MAX_WALL_HITS_BEFORE_CRASH, MAX_SPEED, STEER_RATE } from './physics';
import { TRACKS } from './tracks';

/** How many scrapes you get away with — the last one is the one that ends it. */
export const FREE_HITS = MAX_WALL_HITS_BEFORE_CRASH - 1;

/** "6" → "sixth". Only ever asked for small numbers; falls back to "6th". */
function ordinal(n) {
  return ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth',
    'seventh', 'eighth', 'ninth', 'tenth'][n] ?? `${n}th`;
}

/**
 * Which track the walkthrough drives.
 *
 * The FIRST one in the catalogue, which is the easiest — a first lap on a
 * technical circuit teaches that the game is unfair rather than that the car
 * washes wide. Picked by index rather than by name so a renamed track cannot
 * silently leave this pointing at nothing.
 */
export const TOUR_TRACK_INDEX = 0;
const TOUR_TRACK = TRACKS[TOUR_TRACK_INDEX];

/**
 * ── THE TURNING CIRCLE, WHICH IS THE ACTUAL LESSON ──────────────────────────
 *
 * The corner scene originally said "full throttle is not the fastest way
 * round". That was received racing wisdom, not a fact about this car, and
 * simulating it said the opposite: a competent line at full throttle got round
 * Sunrise Speedway in 12 seconds LESS than lifting did, and never touched a
 * wall. Shipping it would have taught a lie on the same footing as the craps
 * screen that taught the wrong game.
 *
 * What IS true is sharper, and it is geometry rather than advice. stepCar turns
 * the car at
 *
 *     omega = steer * STEER_RATE * grip * min(1, speed / 12)
 *     grip  = 1 - 0.35 * min(1, speed / MAX_SPEED)
 *
 * so at full lock the radius it can draw is speed / omega — which is 10 units
 * at a crawl and 67 units flat out. The tightest corner on the tour track is 28
 * units. Arrive there at full speed and no amount of steering gets you round
 * it; you need to be at roughly half throttle before the car can physically fit.
 *
 * These are computed from the constants rather than typed in, and a test checks
 * the closed form against stepCar itself — they agreed to one decimal place at
 * every speed, which is what makes it safe to print a number on a screen.
 */
export function turnRadiusAt(speed) {
  const grip = 1 - 0.35 * Math.min(1, speed / MAX_SPEED);
  const omega = STEER_RATE * grip * Math.min(1, speed / 12);
  return omega > 0 ? speed / omega : Infinity;
}

/** The tightest bend on a track, as { radius, index }, from its own headings. */
export function tightestCorner(track) {
  let radius = Infinity, index = 0;
  for (let i = 4; i < track.points.length - 4; i++) {
    let turned = 0, dist = 0;
    for (let k = i - 2; k <= i + 3; k++) {
      let d = track.headings[k] - track.headings[k - 1];
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      turned += Math.abs(d);
      dist += Math.hypot(track.points[k].x - track.points[k - 1].x,
        track.points[k].z - track.points[k - 1].z);
    }
    const r = turned < 1e-4 ? Infinity : dist / turned;
    if (r < radius) { radius = r; index = i; }
  }
  return { radius, index };
}

/** The fastest the car can be going and still fit inside a corner of `radius`. */
export function speedThatFits(radius) {
  let s = MAX_SPEED;
  while (s > 6 && turnRadiusAt(s) > radius) s -= 0.5;
  return s;
}

export const TOP_SPEED_RADIUS = Math.round(turnRadiusAt(MAX_SPEED));
const TIGHTEST = tightestCorner(TOUR_TRACK);
export const CORNER_RADIUS = Math.round(TIGHTEST.radius);
/** As a percentage of the throttle, which is the only dial the player has. */
export const CORNER_THROTTLE_PCT = Math.round(speedThatFits(TIGHTEST.radius) / MAX_SPEED * 100);

/**
 * How much of the track the corner illustration shows.
 *
 * CENTRED ON THE CORNER THE SCENE IS TALKING ABOUT, rather than the hand-picked
 * [0.12, 0.34] it used to be. A pair of tuned fractions is one track edit away
 * from framing a straight while the caption talks about corners — which is the
 * decorative-art failure this repo keeps paying for. Derived, it cannot drift.
 */
const CORNER_FRAC = TIGHTEST.index / TOUR_TRACK.points.length;
const HALF_VIEW = 0.09;
export const CORNER_SLICE = [
  Math.max(0, CORNER_FRAC - HALF_VIEW),
  Math.min(1, CORNER_FRAC + HALF_VIEW),
];

export const SCENES = [
  {
    id: 'clock', art: 'map',
    title: 'One lap, against the clock',
    body: 'There is nobody to overtake. Everybody gets the same track on the same day, '
        + 'drives one lap, and the times go on a board — so the only thing you are '
        + 'racing is the clock and whatever you managed last time.',
    action: 'How do I go faster?',
  },
  {
    id: 'lift', art: 'corner',
    title: 'At full speed the car physically cannot turn tightly enough',
    body: `Flat out, the tightest circle it can draw has a radius of about `
        + `${TOP_SPEED_RADIUS}. The tightest corner on this track is ${CORNER_RADIUS}. `
        + `Steering harder does nothing — the wheel is already on the stop, so flat out `
        + `you WILL touch the wall there. About ${CORNER_THROTTLE_PCT}% is where the car `
        + `starts to fit, and getting there BEFORE the corner rather than in the middle `
        + `of it is the whole skill.`,
    action: 'What if I hit the wall?',
  },
  {
    id: 'wall', art: 'wall',
    title: `A scrape costs speed. The ${ordinal(MAX_WALL_HITS_BEFORE_CRASH)} one ends the run`,
    body: `You get ${FREE_HITS} away with. Each one bleeds speed while you are against the `
        + `wall and you carry on — so panicking after the first is the mistake, not the `
        + `scrape. But the ${ordinal(MAX_WALL_HITS_BEFORE_CRASH)} hit breaks the car: dead stop, `
        + 'no time, run over.',
    action: 'Let me drive',
  },
  {
    id: 'play', art: null,
    title: 'One lap, from above',
    body: 'The real car, the real track and the real physics — shown from overhead so you '
        + 'can see the line you are taking. Hold LIFT for the corners. Holding it the '
        + 'whole way round is clean and very slow, which is its own lesson. Nothing is '
        + 'timed against anybody and nothing is recorded.',
    // No action: the lap has to be finished (or given up on).
    action: null,
  },
  {
    id: 'done', art: 'done',
    title: 'That is the Daily Racer',
    body: 'In the real thing you sit in the car rather than above it, and a ghost of '
        + 'your best lap drives alongside you. Same track for everybody, one lap, once '
        + 'a day.',
    action: 'Drive for real',
  },
];

export function ready(scene, { driven = false } = {}) {
  if (scene.id === 'play') return driven;
  return true;
}


/** How long the practice lap may run before it gives up on itself. */
export const LAP_LIMIT_MS = 120000;

/**
 * Whether the practice lap is over — the animation loop's exit condition,
 * pulled out here so it can be tested at all.
 *
 * 'crashed' IS THE ONE THAT WAS MISSING. The loop originally waited for
 * 'finished' alone, and stepCar sets 'crashed' on the fatal wall hit: a dead
 * stop that never becomes 'finished'. The lap sat frozen with dead steering
 * buttons until the two-minute limit noticed. Inside a requestAnimationFrame
 * callback nothing could reach it; as a function of the phase, a test can.
 */
export function lapEnded(phase, elapsedMs) {
  return phase === 'finished' || phase === 'crashed' || elapsedMs > LAP_LIMIT_MS;
}
