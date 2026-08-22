/**
 * warfareTour.js — the script the Turtle Warfare walkthrough reads from.
 *
 * Separated from the component that renders it for the same two reasons the
 * turtle's is: a file exporting both a component and data breaks fast refresh,
 * and this IS the tutorial — the wording, the order, and what each scene asks
 * the player to do — which should be editable without opening a file full of
 * JSX.
 *
 * ── WHAT A NEW WARFARE PLAYER ACTUALLY NEEDS TOLD ───────────────────────────
 *
 * Not the building list. The four things that are frightening or invisible:
 *
 *   1. WHAT IS AT STAKE. People assume a raid can empty their account. It
 *      cannot touch anything but the treasury, and it leaves half of that.
 *      Somebody who does not know this plays the whole game scared.
 *   2. THAT THE BASE FIGHTS WITHOUT THEM. The defences work while the app is
 *      shut. Nothing on the screen says so until it has already happened.
 *   3. THE HEADQUARTERS IS THE CEILING. One rule explains every "why can't I
 *      build this" the game will ever give them.
 *   4. HOW A RAID ACTUALLY GOES. Which is not readable — it has to be played,
 *      and the first time should not be with real coins on the line.
 *
 * The raid scene is the real RaidScreen running the real sim against a real
 * generated base. A tutorial that teaches a mockup of the raid is a tutorial
 * that has taught nothing.
 */

/**
 * THE SCENES.
 *
 * `body` is the teaching. `action` is the button that moves on — `null` where
 * the scene's own thing has to happen first (choosing an army, fighting the
 * raid), which is what stops this being eight taps of Next.
 *
 * `art` picks what is drawn above the text.
 */
export const SCENES = [
  {
    id: 'base', art: 'base',
    title: 'This is a base',
    body: 'Yours will be one of these. Mines make coins into the treasury while you are '
        + 'away, walls slow people down, and the towers shoot at whoever comes over them.',
    action: 'What is a treasury?',
  },
  {
    id: 'treasury', art: 'vault',
    title: 'The treasury fills while you are gone',
    body: 'Every mine adds to it, all day, whether the app is open or not. It fills up '
        + 'and then stops — so a treasury you never empty is a base that has stopped '
        + 'earning. Collect it and it is yours for good.',
    action: 'So what can they take?',
  },
  {
    id: 'stake', art: 'stake',
    title: 'Only ever the treasury',
    body: 'A raider takes from there and nowhere else. Your coins from golf, the tables '
        + 'and the road are not in this game at all and cannot be touched. And even a '
        + 'perfect raid leaves you HALF of what is in it.',
    action: 'And if I get beaten?',
  },
  {
    id: 'shield', art: 'shield',
    title: 'Losing buys you a shield',
    body: 'Get beaten and nobody can touch you for hours. It is there for whoever has '
        + 'the weakest base — who would otherwise be raided by everybody, all day, for '
        + 'ever. The worse your day goes, the more protected you are.',
    action: 'How do I get stronger?',
  },
  {
    id: 'hq', art: 'hq',
    title: 'The Headquarters is the ceiling',
    body: 'One rule, and it explains every "you cannot build that" you will ever see: '
        + 'how many of each building you may own, how far anything upgrades, and which '
        + 'troops you have at all are ALL capped by your Headquarters level. When you '
        + 'are stuck, upgrade it.',
    action: 'Now let me attack somebody',
  },
  {
    id: 'army', art: 'army',
    title: 'Pick who goes in',
    body: 'Your camp holds a fixed amount, and every troop takes up room. Footsoldiers '
        + 'hit whatever is nearest, walls included. Scouts are fast and made of paper. '
        + 'Take a mix — you are about to need both.',
    action: null,      // choosing the army is the action
  },
  {
    id: 'raid', art: 'raid',
    title: 'Two minutes, and they do not come back',
    body: 'Tap the grid to drop troops. They pick their own targets from there — you '
        + 'choose WHERE and WHEN, never what they hit. Break half of it and you have '
        + 'done well. This is the real thing, against a real base, for nothing.',
    action: null,      // the raid itself is the action
  },
  {
    id: 'done', art: 'result',
    title: 'That is the whole game',
    body: 'Build it, fill it, defend it while you sleep, and go and take somebody '
        + "else's. Your base starts empty and safe — nobody can raid you until you have "
        + 'something worth raiding.',
    action: 'Found my base',
  },
];

/**
 * Is this scene finished with, so its button may appear?
 *
 * Scenes with an `action` and no gate are always ready. The two that ask for
 * something — an army and a raid — are not, and a Next button appearing before
 * they are done is the whole reason this exists as data rather than a chain of
 * conditionals in the JSX.
 */
export function ready(scene, { army = {}, raided = false } = {}) {
  if (!scene) return false;
  if (scene.id === 'army') return Object.values(army).some(n => n > 0);
  if (scene.id === 'raid') return raided;
  return true;
}

/** The scene ids, in order — for a test that walks every one of them. A scene
 *  nobody can reach is the same bug this tutorial exists to prevent. */
export const SCENE_IDS = SCENES.map(s => s.id);
