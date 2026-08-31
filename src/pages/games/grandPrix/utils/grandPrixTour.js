/**
 * grandPrixTour.js — the script the Grand Prix walkthrough reads from.
 *
 * ── WHAT GRAND PRIX ACTUALLY NEEDS EXPLAINED ───────────────────────────────
 *
 * Everybody arriving here has driven Daily Racer, so the car, the stick and
 * the track are all known. What is NOT known is the three things that make
 * racing somebody different from racing a clock — and one of them is invisible:
 *
 *   1. THE SLIPSTREAM, which nothing on any screen explains. Tuck in close
 *      behind another car on a STRAIGHT and your top speed goes up by 15%.
 *      That is the whole overtaking game and it is completely undiscoverable:
 *      there is no button, no meter and no mention of it in the rules card.
 *      A player who does not know will never once pass anybody on a straight,
 *      and will never understand why the AI keeps reeling them in.
 *   2. NOTHING CRASHES HERE — and this one has to be UNLEARNED, because the
 *      Daily Racer walkthrough teaches, correctly, that the sixth wall ends
 *      your run. In Grand Prix a wall never ends anything. Somebody carrying
 *      the Daily Racer lesson across will drive far more carefully than the
 *      game requires and lose places for nothing.
 *   3. CARS ARE SOLID, and the bump economics are the opposite of the obvious
 *      guess. The attacker pays a FLAT speed drop; the victim loses only a
 *      percentage, which at this game's top speed is always less. Barging
 *      costs you more speed than it costs them — what it takes from them is
 *      their LINE. Measured, after the scene was first drafted the other way
 *      round; see VICTIM_MAX_SPEED_LOSS.
 *
 * Laps, the grace window and finished cars staying on track all explain
 * themselves the first time they happen.
 *
 * ── EVERY FIGURE IS READ FROM THE PHYSICS ───────────────────────────────────
 *
 * Nothing here is typed in. The scenes interpolate the same constants
 * stepGpCar and resolveCarCollisions use, so a retune moves the tutorial with
 * it. The Daily Racer walkthrough had to learn this twice — it shipped saying
 * a wall could not end a run, and that full throttle was not the fastest way
 * round, and both were simply false about the car.
 */
import {
  DRAFT_BOOST, DRAFT_RANGE, DRAFT_LATERAL, DRAFT_LINGER_MS,
  BUMP_SPEED_SCRUB, BUMP_ATTACKER_SPEED_DROP, BUMP_HEADING_KICK,
  WALL_HIT_SPEED_CAP, MAX_SPEED,
  CATCHUP_LAST_BOOST, CATCHUP_BOOST_BY_PLACE,
} from './physics';

/** +15% as a whole number, for the sentence. */
export const DRAFT_PCT = Math.round(DRAFT_BOOST * 100);
/** What the tow is actually worth at full throttle, in the HUD's own units. */
export const DRAFT_TOP_SPEED = Math.round(MAX_SPEED * (1 + DRAFT_BOOST));
export const PLAIN_TOP_SPEED = Math.round(MAX_SPEED);
/** How much of their speed a bumped car keeps. */
export const VICTIM_KEEPS_PCT = Math.round(BUMP_SPEED_SCRUB * 100);
export const VICTIM_LOSES_PCT = 100 - VICTIM_KEEPS_PCT;
export const ATTACKER_DROP = BUMP_ATTACKER_SPEED_DROP;
/**
 * The MOST speed a bumped car can ever lose — 20% of a car already at the
 * game's top speed.
 *
 * This number is the reason the bump scene had to be rewritten. It was
 * drafted saying the driver who goes in "wins", which is standard racing-game
 * advice and false here: the attacker pays a FLAT 25 while the victim can
 * never lose more than this. In raw speed, barging always costs you more than
 * it costs them. What the victim actually loses is their LINE.
 */
export const VICTIM_MAX_SPEED_LOSS = Math.round(MAX_SPEED * (1 - BUMP_SPEED_SCRUB) * 10) / 10;
/** How far a full-speed hit can spin the car that got hit, in degrees. */
export const VICTIM_SPIN_DEG = Math.round(BUMP_HEADING_KICK * (180 / Math.PI));
export const DRAFT_LINGER_SEC = (DRAFT_LINGER_MS / 1000).toFixed(1);

/** The catch-up table as whole percentages, straight off the physics. */
export const CATCHUP_LAST_PCT = Math.round(CATCHUP_LAST_BOOST * 100);
export const CATCHUP_THIRD_PCT = Math.round(CATCHUP_BOOST_BY_PLACE[3] * 100);
export const CATCHUP_SECOND_PCT = Math.round(CATCHUP_BOOST_BY_PLACE[2] * 100);
/** Last place, in a tow, flat out — the fastest a car can legally be moving. */
export const CATCHUP_TOP_SPEED =
  Math.round(MAX_SPEED * (1 + DRAFT_BOOST + CATCHUP_LAST_BOOST));

export const SCENES = [
  {
    id: 'nocrash', art: 'nocrash',
    title: 'Nothing you do here ends your race',
    body: `Forget the Daily Racer rule about the sixth wall breaking the car — there `
        + `are no crashes and no DNFs in a Grand Prix. Hit a barrier flat out and it caps `
        + `you at ${WALL_HIT_SPEED_CAP} and slides you along it. It costs you time and `
        + `places, never the race, so racing somebody hard is worth it here in a way it `
        + `never is against the clock.`,
    action: 'What about touching cars?',
  },
  {
    id: 'bump', art: 'bump',
    title: 'Barging costs you more speed than it costs them',
    body: `Cars are solid, and a contact is not even — but not in the direction you would `
        + `guess. Drive into somebody and YOU pay a flat ${ATTACKER_DROP} off your speed, `
        + `while they lose only ${VICTIM_LOSES_PCT}% of theirs — at most `
        + `${VICTIM_MAX_SPEED_LOSS}, even flat out. What they DO lose is their line: `
        + `shoved sideways and spun up to ${VICTIM_SPIN_DEG}°. So it is a way to take `
        + `somebody's corner away, not a shortcut to speed, and you pay for it.`,
    action: 'How do I actually catch anyone?',
  },
  {
    id: 'draft', art: 'draft',
    title: `The slipstream: +${DRAFT_PCT}% top speed, and nothing tells you it exists`,
    body: `This is the whole overtaking game. Sit within ${DRAFT_RANGE} car-lengths `
        + `DIRECTLY behind someone on a STRAIGHT — no more than ${DRAFT_LATERAL} off their `
        + `line — and your top speed climbs from ${PLAIN_TOP_SPEED} to `
        + `${DRAFT_TOP_SPEED}. It does not work in corners and it does not work at crawling `
        + `pace. Best part: the tow carries for ${DRAFT_LINGER_SEC}s AFTER you pull out, `
        + `which is exactly enough to complete the pass.`,
    action: 'What if I fall behind?',
  },
  {
    id: 'catchup', art: 'catchup',
    title: `Last place is ${CATCHUP_LAST_PCT}% faster than the leader`,
    body: `Drop back and the car gives some of it back: last place gets `
        + `+${CATCHUP_LAST_PCT}% top speed, third +${CATCHUP_THIRD_PCT}%, second `
        + `+${CATCHUP_SECOND_PCT}%, and whoever is leading gets nothing. Everybody is `
        + `on the same table, so it is not the game being kind to you — it is the same `
        + `help the car behind you is getting. It STACKS with the slipstream: last `
        + `place, tucked in on a straight, is ${CATCHUP_TOP_SPEED} against the `
        + `leader's ${PLAIN_TOP_SPEED}. A bad first lap is not the end of the race, `
        + `and a good one is not the end of it either. It can be switched off in the race setup if you would rather nobody got any help.`,
    action: 'Let me race one',
  },
  {
    id: 'play', art: null,
    title: 'One race, against one AI',
    body: 'The real cars, the real track and the real slipstream — get behind it on the '
        + 'straight and watch your speed climb past ' + PLAIN_TOP_SPEED + '. Nothing is '
        + 'recorded and no coins are at stake.',
    // No action: the race has to be run, or given up on.
    action: null,
  },
  {
    id: 'done', art: 'done',
    title: 'That is a Grand Prix',
    body: 'A real one is up to four cars over 3–10 laps, hosted with a room code or straight '
        + 'against AI. Once the leader finishes, everyone else gets a few seconds to cross '
        + 'the line — and cars that have already finished stay on track as obstacles.',
    action: 'Race for real',
  },
];

export function ready(scene, { raced = false } = {}) {
  if (scene.id === 'play') return raced;
  return true;
}

/**
 * Which track the practice race uses, and how long.
 *
 * ONE LAP, and an easy circuit. The real thing is 3–10 laps, but a walkthrough
 * that holds somebody for five laps before letting them out is a walkthrough
 * they will skip. One lap is enough to get a tow once, which is the only thing
 * this needs to leave them with.
 */
export const TOUR_TRACK_INDEX = 0;
export const TOUR_LAPS = 1;
/** Easy, because the point is to feel the slipstream, not to be beaten by it. */
export const TOUR_AI_DIFFICULTY = 'easy';
