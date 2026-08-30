/**
 * fiveCrownsTour.js — the script the Five Crowns walkthrough reads from.
 *
 * Separated from the component for the same reasons the others are: a file
 * exporting both a component and data breaks fast refresh, and this IS the
 * tutorial — the wording and the order — which should be editable without
 * opening a file of JSX.
 *
 * ── WHAT A NEW FIVE CROWNS PLAYER ACTUALLY NEEDS TOLD ───────────────────────
 *
 * Golf's problem was that its strategy is invisible. Five Crowns has the
 * opposite problem: the RULES are the obstacle. The card says 116 cards, five
 * suits, eleven rounds, a table of wild ranks and a scoring list, and every
 * line of it is true and none of it tells you what to do on your turn.
 *
 * Four things, and only four:
 *
 *   1. LOWEST WINS, and the score is what you are STUCK WITH. Points are a
 *      punishment here, not a prize — the opposite of most games with a score,
 *      and the single most common thing to have backwards.
 *   2. EVERY CARD HAS TO JOIN A GROUP. Three or more of the same rank, or
 *      three or more in a row in one suit. That is the entire object of a turn.
 *   3. THE WILD RANK CHANGES EVERY ROUND. Round 1 the 3s are wild, round 2 the
 *      4s, all the way up. Nothing else in the game surprises people this
 *      much, and it is the rule that makes an impossible hand suddenly work.
 *   4. GOING OUT ENDS IT FOR EVERYBODY, and everyone else gets one last turn.
 *
 * The deck's size, the five suits and the eleven-round arc are all things you
 * absorb by playing. They are deliberately not taught here.
 *
 * Then they play round one — three cards, 3s wild — which is the shortest real
 * hand the game has and therefore the best one to meet it in.
 */

export const SCENES = [
  {
    id: 'goal', art: 'goal',
    title: 'The LOWEST score wins',
    body: 'Points are a punishment here, not a prize. At the end of each round you are '
        + 'stuck with whatever you could not fit into a group — so the whole game is '
        + 'about getting rid of cards, not collecting them.',
    action: 'A group?',
  },
  {
    id: 'groups', art: 'groups',
    title: 'Every card has to join a group',
    body: 'A group is three or more of the SAME NUMBER in any suits, or three or more '
        + 'IN A ROW in one suit. Those are the only two, and any card left over at the '
        + 'end of the round is points against you.',
    action: 'What if I cannot?',
  },
  {
    id: 'wild', art: 'wild',
    title: 'One whole rank is wild — and it changes',
    body: 'In round 1 every 3 is wild. In round 2 every 4. It climbs each round, all '
        + 'the way to Kings in round 11. A wild card stands in for anything at all, '
        + 'which is what turns a hopeless hand into a finished one.',
    action: 'Anything else wild?',
  },
  {
    id: 'jokers', art: 'jokers',
    title: 'And Jokers are always wild',
    body: 'Every round, no exceptions. They are the best card in the deck to play and '
        + 'the worst to be caught holding — a Joker you are stuck with at the end is '
        + 'worth 50 against you, and the round’s wild rank is worth 20.',
    action: 'How does a round end?',
  },
  {
    id: 'out', art: 'out',
    title: 'Going out ends it for everybody',
    body: 'The moment your whole hand is in groups, you go out. Everybody else gets ONE '
        + 'more turn to tidy up, and then scores whatever they are still holding. '
        + 'Going out first is how you score nothing.',
    action: 'Let me try a round',
  },
  {
    id: 'play', art: null,
    title: 'Round one',
    body: 'Three cards, and the 3s are wild. The shortest round the game has. Nothing '
        + 'here is worth any coins and nothing is recorded.',
    // No action: the round has to actually be played. See TutorialShell.
    action: null,
  },
  {
    id: 'done', art: 'done',
    title: 'That is Five Crowns',
    body: 'It grows from there — round 2 deals four cards with the 4s wild, and so on up '
        + 'to thirteen cards in round 11. The rules never change again; only the size '
        + 'of the puzzle does.',
    action: 'Play for real',
  },
];

/**
 * May this scene be left yet?
 *
 * Only the playing scene gates, and on the round being over rather than on a
 * tap. A tutorial that can be walked past without doing the thing is one nobody
 * has done.
 */
export function ready(scene, { roundOver = false } = {}) {
  if (scene.id === 'play') return roundOver;
  return true;
}

/**
 * The hands used in the teaching scenes.
 *
 * Hand-built rather than dealt, because these scenes have to show something
 * SPECIFIC — a book, a run, a wild rescuing a hand — and a shuffled deal shows
 * whatever it feels like. The round played at the end is dealt for real.
 */
const c = (value, suit) => ({ value, suit, faceUp: true });

/** Three of the same number, in different suits. */
export const DEMO_BOOK = [c('7', '♥'), c('7', '♠'), c('7', '♦')];

/** Three in a row, all one suit. */
export const DEMO_RUN = [c('8', '★'), c('9', '★'), c('10', '★')];

/**
 * A hand that does NOT work, and the same hand with the round's wild in it.
 *
 * Round 1, so the 3s are wild. 9♥ 9♠ K♦ is two of a kind and a stray king —
 * nothing. Swap the king for a 3 and the 3 becomes the third nine.
 */
export const WILD_ROUND = 1;
export const DEMO_STUCK = [c('9', '♥'), c('9', '♠'), c('K', '♦')];
export const DEMO_RESCUED = [c('9', '♥'), c('9', '♠'), c('3', '♣')];

/** What each round makes wild, for the strip in the wild scene. */
export const WILD_BY_ROUND = [
  { round: 1, wild: '3' },
  { round: 2, wild: '4' },
  { round: 3, wild: '5' },
  { round: 11, wild: 'K' },
];
