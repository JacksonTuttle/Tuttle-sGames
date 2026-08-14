/**
 * turtleTour.js — the script the interactive tutorial reads from.
 *
 * Separated from the component that renders it for two reasons. The mechanical
 * one is that a file exporting both a component and data breaks fast refresh.
 * The better one is that this IS the tutorial — the wording, the order, and
 * what each scene asks the player to do — and it should be editable without
 * opening a file full of JSX.
 */

/**
 * THE SCENES.
 *
 * `body` is the teaching. `action` is what the player has to DO to move on —
 * every scene has one, because a tutorial you can tap Next through eleven
 * times is a tutorial nobody read. `art` picks what is shown above the text.
 */
export const SCENES = [
  {
    id: 'meet', art: 'turtle', mood: 'idle',
    title: 'This is your turtle',
    body: 'He works for you. He finds coins on his own, all day, whether this app is '
        + 'open or not — and the better you look after him, the more he finds.',
    action: 'Hello, Shelly',
  },
  {
    id: 'satchel', art: 'satchel', mood: 'idle',
    title: 'He fills a satchel',
    body: 'Every hour he is at home, coins go in the bag. But it only holds so much — '
        + 'and a full satchel is a turtle who has stopped earning. Come back and empty it.',
    action: 'Collect 1,240 coins',
  },
  {
    id: 'board', art: 'board', mood: 'idle',
    title: 'Or send him out',
    body: 'A quest pays far more than the trickle ever will. Two hours, six, twelve, or a '
        + 'whole day — and the long roads pay the most and go wrong the most. Pick one.',
    action: null,   // the board itself is the action
  },
  {
    id: 'waiting', art: 'turtle', mood: 'walking',
    title: 'Now you wait. Really wait.',
    body: 'That is a real clock, kept by the server, and nothing can hurry it — not '
        + 'closing the app, not changing your phone’s time. Go and do something else. '
        + 'He will be there when you get back.',
    action: 'Skip ahead (just this once)',
  },
  {
    id: 'caught', art: 'turtle', mood: 'sad',
    title: 'Trappers!',
    body: 'It happens. Everything he was carrying is theirs now — unless you go and get '
        + 'him out. You get ONE attempt, and walking away counts as failing.',
    action: 'Go and get him',
  },
  {
    id: 'escape', art: 'escape',
    title: 'Three locks, three lives',
    body: 'Tap while the needle is in the green. The green sits somewhere different on '
        + 'every lock, so watch it — you cannot do this on rhythm. This is the real '
        + 'minigame, the one you will be playing when it counts.',
    // No button until it has been PLAYED. The result is the teaching here, and
    // advancing straight off the last lock would skip past it.
    action: 'On we go',
  },
  {
    id: 'battle', art: 'battle', mood: 'happy',
    title: 'Turtles meet on the road',
    body: 'When yours runs into somebody else’s, they fight over what they are '
        + 'carrying. Shell decides it, Speed helps, and only the SATCHEL is ever at '
        + 'stake — never your balance.',
    action: 'Watch the fight',
  },
  {
    id: 'upgrade', art: 'tracks', mood: 'happy',
    title: 'Spend it on him',
    body: 'Four tracks, ten ranks each. Fortune finds more, Speed travels faster, Shell '
        + 'survives more, Satchel carries more. A new turtle is worth a couple of '
        + 'thousand a day; a maxed one is worth about a hundred thousand.',
    action: 'Makes sense',
  },
  {
    id: 'tiger', art: 'hunt',
    title: 'A tiger hunts beside him',
    body: 'Same game, same coins — the opposite clock. The turtle pays you for being '
        + 'patient; the tiger pays you for being here. He swings on his own, and every '
        + 'tap of yours lands on top of that. Knock this one down.',
    // Gated on the creature actually falling. Reading that the tiger swings by
    // himself teaches nothing; watching his hits land between yours is the
    // entire point of the scene.
    action: 'Good hit',
  },
  {
    id: 'claws', art: 'claws', mood: 'happy',
    title: 'Three claws, and prey that keeps up',
    body: 'Power is your tap. Speed is how fast he swings alone. Fury is how often he '
        + 'tears something open. Rank them up and the creatures grow too — a kill always '
        + 'takes about as long, what changes is what it pays.',
    action: 'Got it',
  },
  {
    id: 'limits', art: 'hunt-limits',
    title: 'He hunts while you sleep',
    body: 'Away from the app he keeps going, banking up to twelve hours of it for you to '
        + 'collect. And there is a ceiling each day — the hunt is a good reason to open '
        + 'the app, not a second job.',
    action: 'Fair enough',
  },
  {
    id: 'rewards', art: 'rewards', mood: 'happy',
    title: 'Milestones and chests',
    body: 'Everything he brings home counts towards five landmarks, and each one pays a '
        + 'free rank. And now and then he finds a chest on the road with a rare look '
        + 'inside — coins cannot buy those.',
    action: 'Good',
  },
  {
    id: 'wheel', art: 'wheel',
    title: 'And a spin, every day',
    body: 'Once a day, while he is out, spin for hours off his trip. The slices are sized '
        + 'by their real odds, so the big ones look exactly as rare as they are.',
    action: 'Right',
  },
  {
    id: 'done', art: 'turtle', mood: 'happy',
    title: 'That is the whole game',
    body: 'Collect, send him out, bring him home, spend it on him. Everything else — '
        + 'captures, fights, milestones, prestige — happens along the way. The ? button '
        + 'has the details whenever you want them.',
    action: 'Let me at it',
  },
];

/**
 * Whether the scene's Next button should be showing yet.
 *
 * The three interactive scenes have to be PLAYED before they can be left, and
 * the two that produce a result have to show it: advancing straight off the
 * last lock, or the moment the wheel starts turning, skips the only part of
 * those scenes that teaches anything.
 */
export function ready(scene, { escaped, spin, spinning, felled }) {
  // Truthy rather than non-null: EscapeGame reports a LOSS as onFinish(null),
  // so the caller wraps it — see TurtleTutorial. Testing against null here was
  // what dead-ended anybody who lost the lockpick.
  if (scene.id === 'escape') return !!escaped;
  if (scene.id === 'wheel') return !!spin && !spinning;
  if (scene.id === 'tiger') return !!felled;
  return true;
}
