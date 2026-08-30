/**
 * dailyGolfTour.js — the script the Daily Golf walkthrough reads from.
 *
 * ── WHAT DAILY GOLF ACTUALLY NEEDS EXPLAINED ───────────────────────────────
 *
 * Not the aiming. You drag from the ball and it goes that way; nobody is
 * confused for more than one shot. What ruins a first round is entirely the
 * SWING METER, and specifically three things about it:
 *
 *   1. RELEASING IS THE SWING. The meter appears while you are pulled back
 *      with a needle sweeping across it, and letting go LOCKS THE NEEDLE. It
 *      reads as a loading bar you are waiting on, or as something you confirm
 *      with a second tap, and either misreading means every early shot is
 *      released wherever the needle happened to be.
 *   2. THE HARDER YOU PULL, THE SMALLER THE TARGET — and by an amount nobody
 *      would guess. A gentle tap holds the needle in the green for about a
 *      second. A full-power driver off the deck gives you under a tenth of
 *      one. That is not a difficulty curve people can feel out; it needs
 *      saying.
 *   3. THE PUTTER HAS NO METER AT ALL. On the green it is pure touch, and
 *      waiting for a meter that is never coming is a wasted stroke.
 *
 * ── EVERY NUMBER HERE IS COMPUTED, NOT TYPED ────────────────────────────────
 *
 * The figures on screen come from meterProfile — the same function the game
 * uses to judge the shot — so the tutorial cannot quote a sweet spot the
 * physics does not use. A test checks greenSeconds against a simulated needle
 * sweep rather than against the formula, so the two cannot be wrong together.
 */
import { meterProfile } from './physics';

/**
 * How long the needle spends inside the green band, per sweep, in seconds.
 *
 * This is the honest unit for "how hard is this swing". A half-width is
 * meaningless to a player; a number of seconds is the thing their thumb has to
 * hit. The needle is a triangle wave covering 4 units of travel per cycle of
 * 1/speed seconds, and the green band is 2*green of that travel — so the time
 * inside it is (2*green / 4) * (1/speed) * 2, which reduces to green/speed.
 */
export function greenSeconds(profile) {
  return profile.green / profile.speed;
}

/** The three swings the walkthrough compares, easiest to hardest. */
export const SWINGS = [
  {
    id: 'tap', club: 'iron', power: 0, strokes: 1,
    label: 'A gentle iron',
    note: 'Barely pulled back',
  },
  {
    id: 'full', club: 'iron', power: 1, strokes: 1,
    label: 'A full iron',
    note: 'Pulled all the way',
  },
  {
    id: 'deck', club: 'driver', power: 1, strokes: 1,
    label: 'A driver off the deck',
    note: 'Any drive after the tee shot',
  },
];

export const PROFILES = SWINGS.map(s => ({
  ...s,
  profile: meterProfile(s.club, s.power, s.strokes),
}));

/** Seconds in the green for the easiest and hardest swings, for the body text. */
export const EASIEST_SECONDS = greenSeconds(PROFILES[0].profile);
export const HARDEST_SECONDS = greenSeconds(PROFILES[2].profile);
/** How many times smaller the hardest window is than the easiest. */
export const WINDOW_RATIO = Math.round(EASIEST_SECONDS / HARDEST_SECONDS);

/** A tee-shot driver is not penalised; the same swing off the deck is. This
 *  is the trap, so the scene quotes both. */
export const TEE_DRIVER = meterProfile('driver', 1, 0);
export const DECK_DRIVER = meterProfile('driver', 1, 1);

const secs = (n) => `${n.toFixed(n < 1 ? 2 : 1)}s`;

export const SCENES = [
  {
    id: 'release', art: 'release',
    title: 'Letting go IS the swing',
    body: 'Pull back from the ball and a meter appears with a needle sweeping across it. '
        + 'There is no second tap and nothing to wait for — the moment you lift your '
        + 'finger, the needle stops where it is and that is your shot. Dead centre goes '
        + 'exactly where you aimed.',
    action: 'What happens if I miss?',
  },
  {
    id: 'miss', art: 'miss',
    title: 'A miss bends the shot, and a bad one robs it',
    body: 'Yellow pushes the ball a couple of degrees off line. Orange is a real push. '
        + 'Red is a shank — up to 18 degrees away and it comes off the club slow as well, '
        + 'so you lose the line AND the distance.',
    action: 'How big is the green bit?',
  },
  {
    id: 'power', art: 'windows',
    title: `The harder you pull, the smaller the target — ${WINDOW_RATIO}× smaller`,
    body: `A barely-pulled iron keeps the needle in the green for about ${secs(EASIEST_SECONDS)}. `
        + `A full-power driver off the deck gives you ${secs(HARDEST_SECONDS)} — and any drive `
        + `after the tee shot counts as off the deck. It is the hardest swing in the game, `
        + `and the club is auto-picked for you, so it arrives without warning.`,
    action: 'Let me try it',
  },
  {
    id: 'play', art: null,
    title: 'Three swings, hardest last',
    body: 'The real meter, the real bands and the real scoring — tap to stop the needle. '
        + 'Nothing is aimed at anything and no ball is hit; this is only about the timing.',
    // No action: all three swings have to be taken.
    action: null,
  },
  {
    id: 'done', art: 'putter',
    title: 'That is the swing',
    body: 'One last thing: THE PUTTER HAS NO METER. On the green there is no needle and no '
        + 'timing — how far you drag is the whole shot. Everyone plays the same five holes '
        + 'each day, and you get one official round.',
    action: 'Play for real',
  },
];

export function ready(scene, { swingsTaken = 0 } = {}) {
  if (scene.id === 'play') return swingsTaken >= SWINGS.length;
  return true;
}
