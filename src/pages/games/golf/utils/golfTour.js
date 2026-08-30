/**
 * golfTour.js — the script the Golf walkthrough reads from.
 *
 * Separated from the component that renders it for the two reasons the turtle's
 * and warfare's are: a file exporting both a component and data breaks fast
 * refresh (react-refresh/only-export-components, which is most of this repo's
 * lint baseline), and this IS the tutorial — the wording, the order, and what
 * each scene asks for — which should be editable without opening a file of JSX.
 *
 * ── WHAT A NEW GOLF PLAYER ACTUALLY NEEDS TOLD ──────────────────────────────
 *
 * Not the deck. Golf is unusual among card games in that the rules are simple
 * and the STRATEGY is invisible, and people who arrive cold lose four rounds
 * before the shape of it appears. Four things, in this order:
 *
 *   1. LOW WINS. Everybody assumes high, because most card games are high.
 *      Getting this wrong for one round is how somebody decides they hate it.
 *   2. A COLUMN THAT MATCHES IS WORTH NOTHING. This is the whole game. It is
 *      the difference between a score of 40 and a score of 6, it is not
 *      guessable, and the rules card states it in one line among nine others.
 *   3. QUEENS ARE 13 AND KINGS ARE 10. The one genuinely surprising bit of
 *      scoring — everywhere else a King is the big one.
 *   4. WHAT A TURN IS. Draw or take the discard; keep it or throw it. That is
 *      the whole loop and it takes ten seconds to show and a paragraph to say.
 *
 * Then they play a hand, because the first real hand should not be the first
 * hand. Everything before this scene exists to make that one go well.
 */

export const SCENES = [
  {
    id: 'grid', art: 'grid',
    title: 'Six cards, face down',
    body: 'That is your hand — three columns of two. At the start you get to look at '
        + 'two of them and the rest stay a mystery until you turn them over.',
    action: 'How do I win?',
  },
  {
    id: 'low', art: 'score',
    title: 'The LOWEST score wins',
    body: 'Not the highest. This is the one thing worth remembering before anything '
        + 'else, because almost every other card game is the other way round and a '
        + 'round spent collecting big cards is a round thrown away.',
    action: 'What is a card worth?',
  },
  {
    id: 'values', art: 'values',
    title: 'Queens are the worst card in the deck',
    body: 'Numbers are worth their number. An ace is 1. Jacks and Kings are 10 — and a '
        + 'QUEEN is 13, which catches everybody, because everywhere else the king is '
        + 'the big one. So a queen is the card you most want out of your hand.',
    action: 'Show me the trick',
  },
  {
    id: 'pairs', art: 'pairs',
    title: 'A matching column is worth NOTHING',
    body: 'Two cards of the same value, one above the other, cancel each other out — '
        + 'the whole column scores zero, however big the cards are. Two queens in a '
        + 'column go from 26 points to none. This is the entire game: you are not '
        + 'really collecting low cards, you are collecting pairs.',
    action: 'And a turn?',
  },
  {
    id: 'turn', art: 'turn',
    title: 'Draw, or take what was thrown away',
    body: 'On your turn you either take the top card of the deck or the top of the '
        + 'discard pile. Then you swap it into your grid — face up, in place of any '
        + 'card — or throw it away and turn one of your own cards over instead.',
    action: 'Let me try it',
  },
  {
    id: 'play', art: null,
    title: 'Your turn',
    body: 'A real hand, against one opponent. Nothing here is worth any coins and '
        + 'nothing is recorded — play it badly on purpose if you like.',
    // No action: the hand has to actually be played. See TutorialShell.
    action: null,
  },
  {
    id: 'done', art: 'done',
    title: 'That is Golf',
    body: 'Match columns, dump your queens, and knock when you think you are lower '
        + 'than everybody else. The real game plays three rounds and adds them up.',
    action: 'Play for real',
  },
];

/**
 * May this scene be left yet?
 *
 * Only the playing scene gates, and it gates on the hand being over rather than
 * on a timer or a tap. A tutorial that can be tapped through without doing the
 * thing is a tutorial nobody has done.
 */
export function ready(scene, { handOver = false } = {}) {
  if (scene.id === 'play') return handOver;
  return true;
}

/**
 * The hand used in the teaching scenes.
 *
 * Hand-built rather than dealt, because these scenes have to SHOW something
 * specific — a matched column, a queen — and a shuffled deal shows whatever it
 * feels like. The played hand at the end is dealt for real; this is the
 * blackboard, and a blackboard is allowed to be arranged.
 */
/**
 * THE TWO QUEENS ARE DELIBERATELY IN DIFFERENT COLUMNS.
 *
 * Row-major: indices 0,1,2 are the top row and 3,4,5 the bottom, so a column is
 * `i` and `i + 3`. The first version of this hand had the queens at 0 and 3 —
 * already a matched column — so the scene that exists to show a hand going from
 * 51 to 25 rendered two identical grids both scoring 25, and the one rule the
 * whole tutorial is built around was demonstrated by showing nothing happening.
 *
 * Nothing failed. The words were right, the arithmetic was right, and the
 * picture proved the opposite of the point. Found by screenshotting it, which
 * is the only thing that could have found it.
 */
export const DEMO_CARDS = [
  { value: 'Q', suit: '♠', faceUp: true },
  { value: '4', suit: '♥', faceUp: true },
  { value: 'K', suit: '♦', faceUp: false },
  { value: '9', suit: '♣', faceUp: false },
  { value: 'Q', suit: '♦', faceUp: false },
  { value: '2', suit: '♠', faceUp: false },
];

/** Where the two queens sit in DEMO_CARDS, and where they have to move to end
 *  up in one column. The pairs scene swaps these two. */
export const PAIR_SWAP = [3, 4];

/** The same hand with everything showing, for the scenes that do the maths. */
export const DEMO_OPEN = DEMO_CARDS.map(c => ({ ...c, faceUp: true }));

/** What each scene turns face up, so the grid opens as the words explain it. */
export const REVEALED = {
  grid: [0, 1],
  score: [0, 1, 2, 3, 4, 5],
  values: [0, 1, 2, 3, 4, 5],
  pairs: [0, 1, 2, 3, 4, 5],
  turn: [0, 1, 4],
  done: [0, 1, 2, 3, 4, 5],
};
