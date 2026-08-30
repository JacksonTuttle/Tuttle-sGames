/**
 * blackjackTour.js — the script the Blackjack walkthrough reads from.
 *
 * ── WHAT A NEW BLACKJACK PLAYER ACTUALLY NEEDS TOLD ─────────────────────────
 *
 * Almost everybody arriving at this table has heard of blackjack, which makes
 * it a different teaching problem from the card games: the danger is not
 * bewilderment, it is CONFIDENT WRONGNESS. People know "get to 21" and stop
 * there, and the two things that actually decide whether you win are the two
 * nobody arrives knowing:
 *
 *   1. YOU ARE NOT RACING TO 21, you are beating the DEALER. Going over loses
 *      instantly even if the dealer would have gone over too — which is the
 *      whole reason standing on a bad hand is often right.
 *   2. THE DEALER HAS NO CHOICES. They hit to 16 and stand on 17, always. That
 *      single fact is what every decision at the table is actually against,
 *      and it turns "should I hit?" from a feeling into arithmetic.
 *
 * Then the two smaller ones that cost real coins here:
 *
 *   3. AN ACE IS 1 OR 11, whichever helps — so a hand can never bust just by
 *      taking an ace, and 16 is not the ceiling it looks like.
 *   4. BLACKJACK PAYS MORE. Twenty-one on the first two cards is a different,
 *      better result than reaching 21 later, and this is where the money is.
 *
 * Side bets, splitting and insurance are deliberately not taught. They are all
 * real and none of them belongs in the first five minutes; insurance in
 * particular is a bet you should almost never take, and explaining WHY takes
 * longer than everything above put together.
 */

export const SCENES = [
  {
    id: 'goal', art: 'goal',
    title: 'You are not racing to 21',
    body: 'You are beating the DEALER. Closest to 21 without going over wins — and if '
        + 'you go over, you lose straight away, even if the dealer would have gone over '
        + 'too. That is why standing on an ugly hand is often the right move.',
    action: 'What are the cards worth?',
  },
  {
    id: 'values', art: 'values',
    title: 'An ace is 1 or 11 — whichever helps',
    body: 'Number cards are their number. Jacks, Queens and Kings are all 10. An ace '
        + 'counts as 11 unless that would bust you, in which case it quietly becomes 1 '
        + '— so you can never go over just by taking an ace.',
    action: 'What does the dealer do?',
  },
  {
    id: 'dealer', art: 'dealer',
    title: 'The dealer has no choices at all',
    body: 'They take a card on 16 or less and stop on 17 or more. Every time, no '
        + 'judgement. That is the single most useful thing to know here: your decision '
        + 'is never against a person, it is against a rule you can see coming.',
    action: 'And blackjack?',
  },
  {
    id: 'blackjack', art: 'blackjack',
    title: 'Twenty-one on the first two cards pays more',
    body: 'An ace with any ten — that is blackjack, and it pays more than an ordinary '
        + 'win. Reaching 21 with three cards is still 21, but it is not blackjack and '
        + 'it does not pay the same.',
    action: 'Deal me in',
  },
  {
    id: 'play', art: null,
    title: 'Your hand',
    body: 'A real hand against a real dealer. No coins are staked and nothing is '
        + 'recorded — go bust on purpose if you want to see what it does.',
    // No action: the hand has to actually be played. See TutorialShell.
    action: null,
  },
  {
    id: 'done', art: 'done',
    title: 'That is Blackjack',
    body: 'The table also has side bets, splitting and insurance. None of them matter '
        + 'until this part is comfortable, and insurance is a bet worth learning to '
        + 'refuse. Beat the dealer first.',
    action: 'Play for real',
  },
];

export function ready(scene, { handOver = false } = {}) {
  if (scene.id === 'play') return handOver;
  return true;
}

const c = (value, suit) => ({ value, suit, faceUp: true });

/** A soft hand: ace counted high, and the same hand once it would bust. */
export const DEMO_SOFT = [c('A', '♠'), c('6', '♥')];          // 17, or 7
export const DEMO_SOFT_HIT = [c('A', '♠'), c('6', '♥'), c('9', '♦')]; // 16, ace forced low

/** What the dealer must do, shown as two hands rather than said as a rule. */
export const DEMO_DEALER_HITS = [c('10', '♣'), c('6', '♦')];  // 16 — must take one
export const DEMO_DEALER_STANDS = [c('10', '♣'), c('7', '♦')]; // 17 — must stop

/** Blackjack, versus an ordinary 21. */
export const DEMO_BLACKJACK = [c('A', '♥'), c('K', '♠')];
export const DEMO_PLAIN_21 = [c('7', '♥'), c('7', '♠'), c('7', '♦')];

/** The busting hand, for the goal scene. */
export const DEMO_BUST = [c('10', '♠'), c('8', '♥'), c('9', '♣')];
