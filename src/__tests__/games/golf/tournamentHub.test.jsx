/**
 * tournamentHub.test.jsx — the tournament screen.
 *
 * The model is tested hard elsewhere. What is checked here is the wiring, and
 * one thing in particular that a unit test cannot see: THE BOARD HAS TO READ
 * THE DOCUMENTS THE STORE WRITES.
 *
 * It did not. standingsFor filtered on `strokes`, and every golf card in this
 * app carries `totalStrokes` — so against real scores the table came back
 * empty, the cut was nobody and the winner was null. Every model test passed,
 * because they all built rows the same wrong way. It was caught by rendering
 * the board and seeing "5 players" sitting above "nobody has posted a round
 * yet", which is why the fixtures below are the store's shape and nothing else.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';

const h = vi.hoisted(() => ({
  rounds: { 1: [], 2: [], 3: [] }, prev: { 1: [], 2: [], 3: [] },
  card: null, today: '2026-08-21',
}));
const T0 = await import('../../../utils/golf/golfTournament');

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@x.com' } },
}));
vi.mock('../../../utils/social/guest', async (io) => ({ ...(await io()), isGuest: () => false }));
vi.mock('../../../utils/golf/golfTournamentStore', async (io) => ({
  ...(await io()),
  // Two tournaments: the current one and the one before it, because the hub
  // reads both — the result of a finished week is only ever visible from the
  // week after.
  fetchRound: async (id, r) => (id === h.today || id === T0.tournamentIdFor(h.today)
    ? (h.rounds[r] || []) : (h.prev?.[r] || [])),
  fetchMyCard: async (id, r) => (r === h.cardRound ? h.card : null),
  todayStr: () => h.today,
}));

const { default: Hub } = await import('../../../pages/games/dailyGolf/GolfTournamentGame');
const T = await import('../../../utils/golf/golfTournament');

/** Exactly what postRound writes — no invented fields. */
const card = (uid, name, totalStrokes, postedAt = 0, attempts = 1) => ({
  tournament: '2026-08-21', round: 1, uid, name,
  holeStrokes: [], totalStrokes, totalPar: 54,
  scoreToPar: totalStrokes - 54, attempts, postedAt,
});

const draw = async () => (await drawEl()).textContent;
/** The container itself, for the assertions that are about markup rather than
 *  words — the dashed cut line has no text to match on. */
const drawEl = async () => {
  const out = render(<Hub />);
  await act(async () => {});
  return out.container;
};

beforeEach(() => {
  h.rounds = { 1: [], 2: [], 3: [] };
  h.prev = { 1: [], 2: [], 3: [] };
  h.card = null;
  h.cardRound = 1;
  h.today = T.KICKOFF;
});

describe('the board reads what the store writes', () => {
  it('RANKS A REAL FIELD rather than showing an empty round', () => {
    h.rounds[1] = [
      card('a', 'Jackson', 58, 1), card('me', 'Me', 61, 2), card('c', 'Dad', 63, 3),
      card('d', 'Mom', 66, 4), card('e', 'Sam', 70, 5),
    ];
    return draw().then((txt) => {
      expect(txt, 'the board is empty despite five cards').not.toMatch(/Nobody has posted/);
      for (const n of ['Jackson', 'Dad', 'Mom', 'Sam']) expect(txt).toMatch(new RegExp(n));
      expect(txt).toMatch(/5 players/);
    });
  });

  // ── A FIELD TOO SMALL TO CUT ─────────────────────────────────────────────
  //
  // A cut needs somebody to cut. Under MIN_FIELD_TO_CUT everybody goes through
  // — and the screen has to SAY so, because the caption is the only place a
  // player finds out whether they are still in.
  it('SAYS EVERYBODY GOES THROUGH WHEN THE FIELD IS TOO SMALL', () => {
    h.rounds[1] = [card('a', 'A', 58), card('b', 'B', 60),
                   card('c', 'C', 62), card('d', 'D', 64)];
    return draw().then((txt) => {
      expect(txt, 'four players were told half of them go home')
        .not.toMatch(/Half the field/);
      expect(txt).toMatch(/Everybody goes through/);
      // The arithmetic nonsense the old sentence produced, pinned so it
      // cannot come back: "Half the field goes through — 4 of 4."
      expect(txt).not.toMatch(/4 of 4/);
    });
  });

  it('DRAWS NO CUT LINE ON A FIELD TOO SMALL TO CUT', () => {
    // The caption and the line are separate code paths, and the dashed line is
    // the thing a player actually reads their own name against. A caption
    // saying "everybody goes through" above a line drawn under the second
    // player is the screen contradicting itself.
    h.rounds[1] = [card('a', 'A', 58), card('b', 'B', 60),
                   card('c', 'C', 62), card('d', 'D', 64)];
    return drawEl().then((el) => {
      const dashed = [...el.querySelectorAll('div')]
        .filter(d => /dashed/.test(d.getAttribute('style') || ''));
      expect(dashed, 'a cut line was drawn through a field nobody was cut from')
        .toHaveLength(0);
    });
  });

  it('STILL CUTS AT FIVE — the first field size that does', () => {
    // The boundary from the other side, on the screen rather than in the
    // model. A floor off by one would read as entirely reasonable from either
    // side alone.
    h.rounds[1] = [card('a', 'A', 58), card('b', 'B', 60), card('c', 'C', 62),
                   card('d', 'D', 64), card('e', 'E', 66)];
    return draw().then((txt) => {
      expect(txt).toMatch(/Half the field goes through — 3 of 5/);
      expect(txt).not.toMatch(/Everybody goes through/);
    });
  });

  it('DRAWS THE CUT WHERE IT ACTUALLY FALLS — three of five', () => {
    // The number that decides somebody's week. Five players cut two.
    h.rounds[1] = [card('a', 'A', 58), card('b', 'B', 60), card('c', 'C', 62),
                   card('d', 'D', 64), card('e', 'E', 66)];
    return draw().then(txt => expect(txt).toMatch(/Half the field goes through — 3 of 5/));
  });

  it('marks the player as themselves', () => {
    h.rounds[1] = [card('me', 'Me', 61)];
    return draw().then(txt => expect(txt).toMatch(/Me \(you\)/));
  });
});

describe('who is offered a round', () => {
  it('OFFERS ROUND 1 TO ANYBODY, with the attempts spelled out', () => {
    return draw().then((txt) => {
      expect(txt).toMatch(/Play Round 1/);
      expect(txt, 'it does not say how many attempts are left').toMatch(/2 attempts left/);
    });
  });

  it('COUNTS AN ATTEMPT THAT IS ALREADY SPENT', () => {
    h.card = card('me', 'Me', 61, 1, 1);
    return draw().then(txt => expect(txt).toMatch(/1 attempt left/));
  });

  it('STOPS OFFERING ONCE BOTH ARE IN, and says so', () => {
    h.card = card('me', 'Me', 61, 1, 2);
    return draw().then((txt) => {
      expect(txt, 'it still offered a third round').not.toMatch(/Play Round 1/);
      expect(txt).toMatch(/Your rounds are in/);
    });
  });

  it('TELLS A CUT PLAYER WHY, AND LEAVES THEM THE BOARD', () => {
    // The half of this feature that is not about playing: losing must not make
    // the tournament disappear.
    h.today = T.addDays(T.KICKOFF, 1);              // Round 2
    // FIVE, because four now goes through whole (MIN_FIELD_TO_CUT) and there
    // would be no cut for this player to have missed.
    h.rounds[1] = [card('a', 'Winner', 50), card('b', 'Second', 52),
                   card('c', 'Third', 54), card('me', 'Me', 80), card('d', 'D', 82)];
    return draw().then((txt) => {
      expect(txt, 'a cut player was offered a round').not.toMatch(/Play Round 2/);
      expect(txt).toMatch(/not in this round/i);
      expect(txt, 'it took the board away too').toMatch(/Winner/);
      expect(txt, 'it does not say they can still follow it').toMatch(/board/i);
    });
  });

  it('lets a survivor into Round 2', () => {
    h.today = T.addDays(T.KICKOFF, 1);
    h.rounds[1] = [card('me', 'Me', 50), card('b', 'B', 52),
                   card('c', 'C', 80), card('d', 'D', 82)];
    return draw().then(txt => expect(txt).toMatch(/Play Round 2/));
  });
});

describe('when a tournament is done', () => {
  it('NAMES THE WINNER AND WHAT THEY ARE OWED', () => {
    // On the day AFTER it ended, which is when a champion actually opens the
    // app. The next tournament has already started by then, so the result has
    // to come from the previous one or nobody ever sees it.
    h.today = T.addDays(T.KICKOFF, 3);
    h.prev = { 1: [], 2: [], 3: [card('a', 'Jackson', 54, 1), card('b', 'Dad', 57, 2)] };
    return draw().then((txt) => {
      expect(txt).toMatch(/Jackson took the last one/);
      expect(txt).toMatch(/250,000 coins/);
      expect(txt, 'the runner-up is not named or not paid').toMatch(/Dad/);
      expect(txt, 'no runner-up medal').toMatch(/🥈/);
      expect(txt, 'it does not say how the prize reaches them')
        .toMatch(/paid into your balance/i);
    });
  });

  it('SAYS NOTHING rather than inventing a winner for a week nobody played', () => {
    h.today = T.addDays(T.KICKOFF, 3);
    h.prev = { 1: [], 2: [], 3: [] };
    return draw().then((txt) => {
      expect(txt, 'it announced a champion of an empty tournament')
        .not.toMatch(/took the last one/);
      // The medals, not the prize numbers: the footer always quotes those, and
      // `/50,000 coins/` is a substring of "250,000 coins" anyway. Both of
      // those cost a test here before they were pinned this way.
      expect(txt, 'it paid somebody for a week nobody played').not.toMatch(/🥇/);
    });
  });

  it('PAYS A LONE ENTRANT WHO PLAYED THE FINAL, with no runner-up', () => {
    h.today = T.addDays(T.KICKOFF, 3);
    h.prev = { 1: [card('solo', 'Solo', 61)], 2: [], 3: [card('solo', 'Solo', 59)] };
    return draw().then((txt) => {
      expect(txt).toMatch(/Solo took the last one/);
      expect(txt, 'the winner is not paid').toMatch(/🥇/);
      expect(txt, 'it paid a runner-up who never existed').not.toMatch(/🥈/);
    });
  });

  it('CROWNS NOBODY WHEN THE CHAMPIONSHIP WENT UNPLAYED', () => {
    // The rule this screen has to reflect: no final, no 250,000 and no
    // 50,000. The cut prizes are a separate thing and still owed, which is
    // why this checks the medals rather than "is there a payout list".
    h.today = T.addDays(T.KICKOFF, 3);
    // FIVE in Round 1 so there is a real cut for Sam to have missed — at four
    // everybody goes through now, and the last line of this test ("somebody
    // who missed the cut was paid") would be about a player who did not.
    h.prev = {
      1: [card('a', 'Jackson', 54, 1), card('b', 'Dad', 57, 2),
          card('c', 'Mom', 60, 3), card('d', 'Sam', 70, 4),
          card('e', 'Pat', 74, 5)],
      2: [card('a', 'Jackson', 55, 1), card('b', 'Dad', 56, 2)],
      3: [],
    };
    return draw().then((txt) => {
      expect(txt, 'it crowned a champion of a final nobody played')
        .not.toMatch(/took the last one/);
      expect(txt, 'it paid the 250,000 for a round nobody played').not.toMatch(/🥇/);
      expect(txt, 'it paid a runner-up for a round nobody played').not.toMatch(/🥈/);
      // AND IT SAYS SO. Going quiet is what this screen used to do — the card
      // only appeared when there was a winner — so everybody owed a cut prize
      // opened the app to nothing at all about the week they had just played.
      expect(txt, 'the hub said nothing about a week people played')
        .toMatch(/Nobody played the last championship/);
      expect(txt, 'it does not say the cut prizes still stand')
        .toMatch(/Making the cut still pays/);
      // The people owed are still named and still paid.
      expect(txt, 'a player owed the cut prize is not on the list').toMatch(/Jackson/);
      expect(txt, 'the cut prize is not shown').toMatch(/10,000 coins/);
      expect(txt, 'somebody who missed the cut was paid').not.toMatch(/Sam/);
    });
  });


  it('TELLS THE WINNER IT IS THEM', () => {
    h.today = T.addDays(T.KICKOFF, 3);
    h.prev = { 1: [], 2: [], 3: [card('me', 'Me', 54, 1), card('b', 'B', 57, 2)] };
    return draw().then(txt => expect(txt).toMatch(/that is you/));
  });
});

/**
 * ── THE CUT PRIZE ON THE SCREEN ─────────────────────────────────────────────
 *
 * The model decides who is owed what; this is whether the hub says so. A prize
 * nobody is told about is a prize nobody claims — and it is an admin who hands
 * these over, so the list has to name every person and every reason.
 */
describe('what the payout list says', () => {
  it('NAMES EVERYONE WHO MADE THE CUT, not just the top two', () => {
    h.today = T.addDays(T.KICKOFF, 3);
    h.prev = {
      1: [card('a', 'Jackson', 54, 1), card('b', 'Dad', 57, 2),
          card('c', 'Mom', 60, 3), card('d', 'Sam', 70, 4),
          card('e', 'Alex', 72, 5), card('f', 'Chris', 74, 6)],
      2: [card('a', 'Jackson', 55, 1), card('b', 'Dad', 56, 2)],
      3: [card('a', 'Jackson', 53, 1), card('b', 'Dad', 55, 2)],
    };
    return draw().then((txt) => {
      expect(txt, 'a player who made the cut is not on the payout list').toMatch(/Mom/);
      expect(txt, 'the cut prize is not shown').toMatch(/10,000 coins/);
      expect(txt, 'a cut player was paid').not.toMatch(/Sam/);
    });
  });

  it('SAYS WHY EACH PLAYER IS OWED, since the champion is owed twice', () => {
    h.today = T.addDays(T.KICKOFF, 3);
    h.prev = {
      1: [card('a', 'Jackson', 54, 1), card('b', 'Dad', 57, 2)],
      2: [card('a', 'Jackson', 55, 1), card('b', 'Dad', 56, 2)],
      3: [card('a', 'Jackson', 53, 1), card('b', 'Dad', 55, 2)],
    };
    return draw().then((txt) => {
      expect(txt, 'the winner is not shown both prizes').toMatch(/260,000 coins/);
      expect(txt, 'nothing explains what the total is made of').toMatch(/won it \+ made the cut/);
    });
  });

  it('quotes the cut prize in the footer, where the stakes are listed', () => {
    return draw().then(txt => expect(txt).toMatch(/10,000 for everyone who makes the cut/));
  });
});
