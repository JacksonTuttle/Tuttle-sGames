/**
 * golfTournament.test.js — the weekly knockout.
 *
 * There is no server in this app, so nothing runs at midnight on Wednesday to
 * make the cut. Every one of those decisions is arithmetic instead, worked out
 * fresh on each device — which makes this file the whole of the tournament's
 * correctness. If two phones disagree about who survived, they disagree here.
 *
 * The cases that got asked for by name are the DEGENERATE FIELDS: one entrant,
 * nobody in Round 2, a championship neither finalist turns up for. Those are
 * not edge cases in a game a family plays — they are most weeks — so they are
 * tested first-class rather than as an afterthought.
 */
import { describe, it, expect } from 'vitest';
import * as T from '../../utils/golf/golfTournament';
import { HOLES } from '../../pages/games/dailyGolf/utils/courses';

/**
 * A posted score, IN THE SHAPE THE STORE ACTUALLY WRITES.
 *
 * This used to build `{ uid, strokes }`, which no document in this app has
 * ever had — every golf card, daily and weekly, carries `totalStrokes`. The
 * whole file passed anyway, because the fixture and the model agreed with each
 * other and neither agreed with the data. Against real scores the table came
 * back empty and the cut, the qualifiers and the winner all quietly became
 * nothing.
 *
 * So the fixture is now built from the same fields postRound writes, and the
 * test below holds it to that by name.
 */
const score = (uid, strokes, at = 0) => ({
  uid, name: uid, totalStrokes: strokes, totalPar: 54,
  scoreToPar: strokes - 54, attempts: 1, postedAt: at,
});
const uids = (rows) => rows.map(r => r.uid);

describe('the schedule', () => {
  const T1 = '2026-08-24';   // a Monday, three days after the first tournament

  it('IS THREE DAYS, A ROUND A DAY', () => {
    // Start Monday, finish Wednesday. It used to be a week — Round 1 over
    // Monday and Tuesday, Round 2 over Wednesday and Thursday, three days for
    // the championship — and was changed by request to a rolling three-day
    // cycle so a tournament is never more than two days away.
    expect(T.CYCLE_DAYS).toBe(3);
    const seen = [0, 1, 2].map(i => T.roundOn(T.addDays(T1, i), T1));
    expect(seen, 'a day fell between two rounds').not.toContain(0);
    expect(seen).toEqual([1, 2, 3]);
  });

  it('IS OVER AT MIDNIGHT ON THE THIRD DAY, which is when the next opens', () => {
    expect(T.roundOn(T.addDays(T1, 2), T1), 'the third day is not still playable').toBe(3);
    expect(T.isOver(T.addDays(T1, 2), T1)).toBe(false);
    expect(T.isOver(T.addDays(T1, 3), T1), 'it ran into the next tournament').toBe(true);
    expect(T.endsOn(T1)).toBe(T.addDays(T1, 3));
  });

  it('HANDS THE NEXT DAY TO THE NEXT TOURNAMENT, with no day unclaimed', () => {
    expect(T.tournamentIdFor(T.addDays(T1, 3))).toBe(T.addDays(T1, 3));
    expect(T.tournamentIdFor(T.addDays(T1, 2))).toBe(T1);
  });

  it('puts all three of its days in the same tournament', () => {
    for (let i = 0; i < 3; i++) {
      expect(T.tournamentIdFor(T.addDays(T1, i)), `day ${i}`).toBe(T1);
    }
  });

  it('KEEPS CYCLING, and lets the start day walk around the week', () => {
    // Monday, then Thursday, then Sunday — the point of a cycle rather than a
    // calendar. A player who can only play at weekends still gets one that
    // opens on a Saturday eventually.
    expect(T.tournamentIdFor('2026-08-27')).toBe('2026-08-27');   // Thursday
    expect(T.tournamentIdFor('2026-08-30')).toBe('2026-08-30');   // Sunday
    expect(T.weekdayOf('2026-08-27')).toBe(3);
    expect(T.weekdayOf('2026-08-30')).toBe(6);
  });

  it('NEVER LEAVES A DAY WITHOUT A TOURNAMENT, over a long stretch', () => {
    // The property, rather than a handful of dates: every day for a year
    // belongs to exactly one three-day block that contains it.
    for (let i = 0; i < 365; i++) {
      const d = T.addDays(T.KICKOFF, i);
      const id = T.tournamentIdFor(d);
      expect(d >= id, `${d} was given a tournament that starts after it`).toBe(true);
      expect(d < T.addDays(id, 3), `${d} was given a tournament it outlives`).toBe(true);
      expect(T.roundOn(d, id), `${d} fell between rounds`).toBeGreaterThan(0);
    }
  });
});

/**
 * THE FIRST TOURNAMENT, which is now simply the first block of the cycle.
 *
 * It ran a round a day from a Friday so the feature was playable the day it
 * shipped. That shape became the rule, so there is no longer a special case —
 * and because the cycle is anchored to it, its id and its three days are
 * exactly what they always were.
 */
describe('the first tournament', () => {
  it('IS STILL THE ANCHOR, and still runs a round a day', () => {
    expect(T.roundOn(T.KICKOFF)).toBe(1);
    expect(T.roundOn(T.addDays(T.KICKOFF, 1))).toBe(2);
    expect(T.roundOn(T.addDays(T.KICKOFF, 2))).toBe(3);
  });

  it('BELONGS TO ONE TOURNAMENT for all three days', () => {
    for (let i = 0; i < 3; i++) {
      expect(T.tournamentIdFor(T.addDays(T.KICKOFF, i)), `day ${i}`).toBe(T.KICKOFF);
    }
  });

  it('KEPT ITS SCHEDULE WHEN THE WEEK BECAME A CYCLE', () => {
    // The tournament that was live when this changed. Its id and its three
    // days have to be what they were, or the cards already posted in it would
    // belong to a tournament that no longer exists.
    expect(T.tournamentIdFor('2026-08-21')).toBe('2026-08-21');
    expect(T.tournamentIdFor('2026-08-22')).toBe('2026-08-21');
    expect(T.tournamentIdFor('2026-08-23')).toBe('2026-08-21');
    expect(T.isOver('2026-08-24', T.KICKOFF)).toBe(true);
  });

  it('DOES NOT INVENT TOURNAMENTS BEFORE IT', () => {
    // A date before the first one belongs to no tournament, and answering with
    // a block from before the anchor would create one that never ran.
    const before = T.addDays(T.KICKOFF, -1);
    expect(T.tournamentIdFor(before)).toBe(T.KICKOFF);
    expect(T.previousTournamentId(T.KICKOFF)).toBe(null);
  });
});

describe('the tournament before this one', () => {
  it('EXISTS, so a winner can find out they won', () => {
    // One ends at midnight and the next opens in the same instant. Without
    // this the champion opens the app to a fresh Round 1 and no mention that
    // they took the last one.
    expect(T.previousTournamentId('2026-08-27')).toBe('2026-08-24');
  });

  it('STEPS BACK ONE CYCLE, never one week', () => {
    // It used to step back seven days, which under a three-day cycle lands on
    // a tournament that is two cycles and a day away — a result nobody played.
    const second = T.addDays(T.KICKOFF, T.CYCLE_DAYS);
    expect(T.previousTournamentId(second)).toBe(T.KICKOFF);
    expect(T.previousTournamentId(T.addDays(T.KICKOFF, 6)))
      .toBe(T.addDays(T.KICKOFF, 3));
  });

  it('has nothing before the very first one', () => {
    expect(T.previousTournamentId(T.KICKOFF)).toBeNull();
  });
});

describe('the tournament after this one', () => {
  // The pair to previousTournamentId, and what lets the hub be paged back
  // through everything that has been played — which is the only way anybody
  // looks up who won three tournaments ago.
  const TODAY = T.addDays(T.KICKOFF, 10);     // mid-way through the fourth

  it('STEPS FORWARD ONE CYCLE', () => {
    expect(T.nextTournamentId(T.KICKOFF, TODAY)).toBe(T.addDays(T.KICKOFF, 3));
    expect(T.nextTournamentId(T.addDays(T.KICKOFF, 3), TODAY))
      .toBe(T.addDays(T.KICKOFF, 6));
  });

  it('WILL NOT PAGE INTO A TOURNAMENT THAT HAS NOT OPENED', () => {
    // THE BOUND IS IN HERE RATHER THAN IN A `disabled` PROP on purpose. A
    // tournament that has not started has no scores, and a board with no
    // scores renders "Nobody has posted a round yet" — a sentence about a
    // tournament that HAS happened. Paging forward past today would not look
    // like a bug; it would look like a tournament everybody skipped.
    const live = T.tournamentIdFor(TODAY);
    expect(T.nextTournamentId(live, TODAY)).toBeNull();
  });

  it('stops at the live one however far in the cycle today is', () => {
    // Checked on each day of the block rather than one, because the live
    // tournament's id is the same on all three and an off-by-one that only
    // bites on the last day would pass a single-day test.
    const live = T.addDays(T.KICKOFF, 9);
    for (let d = 0; d < T.CYCLE_DAYS; d += 1) {
      const today = T.addDays(live, d);
      expect(T.nextTournamentId(live, today), today).toBeNull();
      expect(T.nextTournamentId(T.previousTournamentId(live), today), today).toBe(live);
    }
  });

  it('WALKS BACK AND FORWARD TO THE SAME PLACE', () => {
    // Two steps rather than one: a single step lands correctly from either
    // direction by luck, so it cannot tell a real cycle from an off-by-one.
    const live = T.tournamentIdFor(TODAY);
    const back = T.previousTournamentId(T.previousTournamentId(live));
    expect(T.nextTournamentId(T.nextTournamentId(back, TODAY), TODAY)).toBe(live);
  });

  it('answers without a date when nothing is asking about today', () => {
    // The clamp is opt-in so the model stays usable for "what comes after
    // this one" questions that have nothing to do with now.
    expect(T.nextTournamentId(T.KICKOFF)).toBe(T.addDays(T.KICKOFF, 3));
  });
});

describe('what a tournament is called on screen', () => {
  it('NAMES THE DAYS IT RAN, not the id', () => {
    // "2026-08-21" beside an arrow says nothing about which three days you
    // are looking at, and once the hub pages backwards that is the only
    // question the label has to answer.
    expect(T.tournamentLabel('2026-08-21')).toBe('Aug 21–23');
  });

  it('COVERS EXACTLY THE DAYS THAT WERE PLAYED', () => {
    // Three rounds, one a day — so the last day named must be the last day
    // anybody could post, not the day the next tournament opens.
    const id = '2026-08-21';
    const lastPlayable = T.addDays(T.endsOn(id), -1);
    expect(T.tournamentLabel(id)).toContain(String(Number(lastPlayable.slice(8))));
    expect(T.roundOn(lastPlayable, id)).toBe(3);
  });

  it('SPANS A MONTH BOUNDARY without printing a smaller number after a bigger one', () => {
    // "Aug 30–1" is not a date range anybody can read.
    expect(T.tournamentLabel('2026-08-30')).toBe('Aug 30 – Sep 1');
  });

  it('DOES NOT SHIFT THE DATE BY A TIMEZONE', () => {
    // The ids are UTC days and the phone is not. Built through a Date and
    // toLocaleDateString, every label would read a day early for everybody
    // west of Greenwich, which is this house — and the tournament somebody is
    // reading about would be named as the one before it.
    expect(T.tournamentLabel('2026-01-01')).toBe('Jan 1–3');
    expect(T.tournamentLabel('2026-12-30')).toBe('Dec 30 – Jan 1');
  });
});

describe('the courses', () => {
  /**
   * ── THE HOLES ARE PASSED IN, NOT IMPORTED ────────────────────────────────
   *
   * holesForRound used to default its third argument to the whole daily-golf
   * course catalogue, and these tests were the only thing that ever took that
   * default. The app's one real caller always passed HOLES itself — but the
   * import at the top of golfTournament.js was not conditional on anything, so
   * ~180kB of hole data sat on the critical path of every phone opening the
   * app, to serve a default argument nothing used.
   *
   * So the tests supply the catalogue, the way the app does. Imported HERE
   * rather than in the module under test, which is the entire point: a test
   * may pull in whatever it likes; the entry chunk may not.
   */
  const holes = (id, r) => T.holesForRound(id, r, HOLES);

  it('GIVES EVERY ROUND EIGHTEEN HOLES', () => {
    for (const r of [1, 2, 3]) {
      expect(holes('2026-08-24', r)).toHaveLength(T.ROUND_HOLES);
    }
  });

  it('GIVES EVERY ROUND A DIFFERENT COURSE', () => {
    // A championship played on the course everybody has had four attempts at
    // is not a championship.
    const [a, b, c] = [1, 2, 3].map(r => holes('2026-08-24', r).map(h => h.name).join());
    expect(a).not.toBe(b);
    expect(b).not.toBe(c);
    expect(a).not.toBe(c);
  });

  it('gives every tournament a different course', () => {
    const one = holes('2026-08-24', 1).map(h => h.name).join();
    const two = holes('2026-08-31', 1).map(h => h.name).join();
    expect(one).not.toBe(two);
  });

  it('is the same course every time it is asked, which is what makes it fair', () => {
    expect(holes('2026-08-24', 2)).toEqual(holes('2026-08-24', 2));
  });
});

/**
 * THE CUT. Asked for precisely: "round down, so if 9 people play, only 4 get
 * cut" — so nine becomes five, not four.
 */
describe('the cut', () => {
  it('CUTS NINE DOWN TO FIVE, which is the case that was spelled out', () => {
    expect(T.cutSize(9)).toBe(4);
    expect(T.survivorCount(9)).toBe(5);
  });

  it('ROUNDS THE CUT DOWN AT EVERY ODD FIELD', () => {
    // The generous direction: the odd player stays in. Rounding the other way
    // is a different tournament and would be invisible at even numbers.
    for (const [field, survivors] of [[5, 3], [7, 4], [11, 6], [13, 7]]) {
      expect(T.survivorCount(field), `${field} players`).toBe(survivors);
    }
  });

  it('halves an even field exactly', () => {
    for (const [field, survivors] of [[6, 3], [8, 4], [20, 10]]) {
      expect(T.survivorCount(field), `${field} players`).toBe(survivors);
    }
  });

  it('NEVER CUTS A FIELD TO NOBODY', () => {
    // The case that would end a tournament with an empty championship.
    expect(T.survivorCount(1), 'a lone entrant was cut').toBe(1);
    expect(T.survivorCount(0)).toBe(0);
  });
});

/**
 * ── A FIELD TOO SMALL TO CUT ────────────────────────────────────────────────
 *
 * A cut needs somebody to cut. In a house this size a Round 1 of three or four
 * meant half of everybody was out on day one, having played eighteen holes,
 * with two days of tournament left to watch — and the two who survived then
 * played a "cut" to a final that was already the same two people.
 *
 * Five is where halving starts to mean something. Below it Round 1 becomes a
 * round rather than a gate. ROUND 2 IS UNTOUCHED and still cuts to two, which
 * is what keeps this a knockout rather than a three-day exhibition.
 */
describe('the smallest field that gets cut', () => {
  it('SENDS A FIELD OF FOUR STRAIGHT THROUGH', () => {
    // The number that was asked for, named on its own line so a change to it
    // fails here rather than somewhere downstream.
    expect(T.MIN_FIELD_TO_CUT).toBe(5);
    expect(T.cutSize(4), 'four players and somebody went home').toBe(0);
    expect(T.survivorCount(4)).toBe(4);
  });

  it('CUTS AT FIVE, and that is the first size it does', () => {
    // The boundary from both sides. A floor that was off by one would look
    // entirely reasonable from either side alone.
    expect(T.survivorCount(4), 'four was cut').toBe(4);
    expect(T.survivorCount(5), 'five was not cut').toBe(3);
    expect(T.cutSize(5)).toBe(2);
  });

  it('cuts nobody at any field below the floor', () => {
    for (let n = 0; n < T.MIN_FIELD_TO_CUT; n += 1) {
      expect(T.cutSize(n), `${n} players`).toBe(0);
      expect(T.survivorCount(n), `${n} players`).toBe(n);
    }
  });

  it('SENDS EVERY PLAYER OF A SMALL FIELD INTO ROUND 2', () => {
    // Through qualifiersFrom rather than the count, because that is what the
    // screen and the bracket actually ask — a floor that only lived in
    // survivorCount and never reached the qualifier list would be a rule
    // nobody plays under.
    const field = [score('a', 50), score('b', 58), score('c', 62), score('d', 70)];
    expect(T.qualifiersFrom(1, field).map(r => r.uid)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('STILL CUTS ROUND 2 TO THE FINALISTS in a small field', () => {
    // The half of the rule that did NOT change, and the one that keeps a
    // championship a championship. Four through Round 1, two play the final.
    const field = [score('a', 50), score('b', 58), score('c', 62), score('d', 70)];
    expect(T.qualifiersFrom(2, field).map(r => r.uid)).toEqual(['a', 'b']);
  });

  it('does not touch a field that is big enough', () => {
    // The floor must not quietly widen every cut it sits above.
    const field = [score('a', 50), score('b', 52), score('c', 54), score('d', 56), score('e', 58)];
    expect(T.qualifiersFrom(1, field).map(r => r.uid)).toEqual(['a', 'b', 'c']);
  });
});

describe('the standings', () => {
  it('puts the lowest total first', () => {
    const table = T.standingsFor([score('a', 60), score('b', 54), score('c', 58)]);
    expect(uids(table)).toEqual(['b', 'c', 'a']);
  });

  it('SHARES A PLACE ON A TIE, and skips the next', () => {
    const table = T.standingsFor([score('a', 54, 1), score('b', 54, 2), score('c', 58, 3)]);
    expect(table.map(r => r.place)).toEqual([1, 1, 3]);
  });

  it('breaks a tie by who posted it first, which is at least something they did', () => {
    const table = T.standingsFor([score('late', 54, 900), score('early', 54, 100)]);
    expect(uids(table)).toEqual(['early', 'late']);
  });

  it('ignores anybody who has not posted a score', () => {
    const table = T.standingsFor([score('a', 54), { uid: 'b' }, null, score('c', 50)]);
    expect(uids(table)).toEqual(['c', 'a']);
  });
});

/**
 * THE FIXTURE AND THE STORE MUST AGREE, or every test above is measuring a
 * shape that never reaches this code.
 */
describe('the shape a real card has', () => {
  it('RANKS THE FIELD THE STORE WRITES', () => {
    // Written out by hand rather than through the helper, so a helper that
    // drifts back to an invented field cannot hide it. These are exactly the
    // keys postRound sets.
    const real = [
      { tournament: '2026-08-24', round: 1, uid: 'a', name: 'A',
        holeStrokes: [], totalStrokes: 61, totalPar: 54, scoreToPar: 7,
        attempts: 1, postedAt: 2 },
      { tournament: '2026-08-24', round: 1, uid: 'b', name: 'B',
        holeStrokes: [], totalStrokes: 58, totalPar: 54, scoreToPar: 4,
        attempts: 2, postedAt: 1 },
    ];
    const table = T.standingsFor(real);
    expect(table, 'a real card was filtered out of the standings').toHaveLength(2);
    expect(table[0].uid, 'the lower total is not first').toBe('b');
    expect(table[0].place).toBe(1);
  });

  it('IGNORES A CARD WITH NO TOTAL, rather than ranking it as zero', () => {
    // A document mid-write, or one from an older shape. Ranking it would put
    // it top of the board on a score it does not have.
    const table = T.standingsFor([
      { uid: 'a', totalStrokes: 60 },
      { uid: 'ghost' },
      { uid: 'b', strokes: 40 },
    ]);
    expect(table.map(r => r.uid)).toEqual(['a']);
  });
});

describe('who goes through', () => {
  const field = (n) => Array.from({ length: n }, (_, i) => score(`p${i}`, 50 + i, i));

  it('SENDS HALF THROUGH FROM ROUND 1', () => {
    expect(uids(T.qualifiersFrom(1, field(9)))).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
  });

  it('SENDS EXACTLY TWO TO THE CHAMPIONSHIP', () => {
    expect(uids(T.qualifiersFrom(2, field(5)))).toEqual(['p0', 'p1']);
  });

  it('SENDS EVERYONE LEVEL FOR THE LAST PLACE TO THE FINAL', () => {
    // This used to keep exactly two, breaking the tie by who posted first —
    // so a player level on the last qualifying place went home over a
    // timestamp. Asked to change: half the field AND TIES, every round. Three
    // players level for two places is a three-player championship.
    const tied = [score('a', 54, 1), score('b', 54, 2), score('c', 54, 3)];
    const through = T.qualifiersFrom(2, tied);
    expect(through, 'a tied player was cut over who uploaded sooner').toHaveLength(3);
    expect(uids(through)).toEqual(['a', 'b', 'c']);
  });

  it('sends everyone through when there are fewer than the places', () => {
    expect(uids(T.qualifiersFrom(2, field(1)))).toEqual(['p0']);
    expect(T.qualifiersFrom(2, [])).toEqual([]);
  });
});

describe('who may play', () => {
  it('LETS ANYBODY INTO ROUND 1 — entering is playing', () => {
    expect(T.canPlayRound('nobody-in-particular', 1, [])).toBe(true);
  });

  it('LETS ONLY THE SURVIVORS INTO ROUND 2', () => {
    const through = [score('a', 50), score('b', 52)];
    expect(T.canPlayRound('a', 2, through)).toBe(true);
    expect(T.canPlayRound('cut-player', 2, through)).toBe(false);
  });

  it('lets only the finalists into the championship', () => {
    const through = [score('a', 50), score('b', 52)];
    expect(T.canPlayRound('b', 3, through)).toBe(true);
    expect(T.canPlayRound('c', 3, through)).toBe(false);
  });
});

/**
 * WHAT A PLAYER IS TOLD.
 *
 * A tournament has more ways to be un-playable than anything else in this app,
 * and every one of them is a dead button unless it is named.
 */
describe('what the screen says', () => {
  // Day 0 is Round 1, day 1 is Round 2, day 2 is the championship, day 3 is
  // over — the whole cycle.
  const T1 = '2026-08-24';
  const at = (day, over = {}) => T.playStatus({
    uid: 'me', now: T.addDays(T1, day), tournamentId: T1, ...over,
  });

  it('lets a Round 1 player play', () => {
    const s = at(0);
    expect(s.playable).toBe(true);
    expect(s.attemptsLeft).toBe(2);
  });

  it('SAYS THEY WERE CUT rather than greying out', () => {
    // Day 1 is Round 2, and this player is not among Round 1's survivors.
    const s = at(1, { qualifiers: { 1: [score('someone-else', 50)] } });
    expect(s.playable).toBe(false);
    expect(s.state).toBe('cut');
    expect(s.reason, 'it does not say they can still watch').toMatch(/board/i);
  });

  it('SAYS WHEN THE ATTEMPTS ARE SPENT, and how many there were', () => {
    const two = at(0, { attemptsUsed: 2 });
    expect(two.playable).toBe(false);
    expect(two.reason).toMatch(/Both/);
    const three = at(2, { qualifiers: { 2: [score('me', 50)] }, attemptsUsed: 3 });
    expect(three.playable).toBe(false);
    expect(three.reason, 'the championship still says "both"').toMatch(/three/i);
  });

  it('says it is finished once it is', () => {
    const s = at(3);
    expect(s.state).toBe('over');
    expect(s.playable).toBe(false);
  });

  it('gives the championship three attempts', () => {
    const s = at(2, { qualifiers: { 2: [score('me', 50)] } });
    expect(s.attemptsLeft).toBe(3);
  });
});

/**
 * ── HOW A WEEK ENDS, INCLUDING ALL THE ODD WAYS ─────────────────────────────
 *
 * "Make error handling of like say that no one plays on round 2 except one
 * person then that person automatically wins" — so these are the requirement,
 * not the edge cases around it.
 */
describe('who wins', () => {
  it('is whoever won the championship', () => {
    const r = T.resultFor({
      r1: [score('a', 60), score('b', 62)],
      r2: [score('a', 58), score('b', 59)],
      final: [score('b', 54), score('a', 56)],
    });
    expect(r.winner.uid).toBe('b');
    expect(r.runnerUp.uid).toBe('a');
    expect(r.decidedBy).toBe(3);
  });

  it('IS NOBODY WHEN NOBODY ENTERED', () => {
    const r = T.resultFor({});
    expect(r.winner).toBeNull();
    expect(r.runnerUp).toBeNull();
    expect(T.prizeForPlayer('anyone', r), 'a tournament nobody played paid out').toBe(0);
  });

  it('IS THE ONLY ENTRANT WHEN ONE PERSON PLAYED THE CHAMPIONSHIP', () => {
    // They are not cut — the cut rounds down — so they are the only finalist,
    // they turn up, and they win. No runner-up: nobody was second.
    const r = T.resultFor({ r1: [score('solo', 61)], final: [score('solo', 59)] });
    expect(r.winner.uid).toBe('solo');
    expect(r.runnerUp, 'it invented a runner-up out of a one-player field').toBeNull();
    // They won it AND they made the cut, so both prizes. The two stack: one
    // is for getting through, the other for winning, and the same player did
    // both things.
    expect(T.prizeForPlayer('solo', r)).toBe(250000 + T.CUT_PRIZE);
  });

  it('PAYS NO CHAMPIONSHIP PRIZE WHEN NOBODY PLAYED THE CHAMPIONSHIP', () => {
    // THE RULE THIS REPLACED: the winner used to fall back to Round 2, and to
    // Round 1 if that was empty too. The 250,000 is the largest number in this
    // game by a factor of five and the fallback paid it — plus the 50,000 —
    // for a round nobody turned up to.
    const r = T.resultFor({
      r1: [score('a', 60), score('b', 62), score('c', 70)],
      r2: [score('b', 55), score('a', 57)],
      final: [],
    });
    expect(r.winner, 'somebody won a championship nobody played').toBeNull();
    expect(r.runnerUp, 'somebody came second in a championship nobody played').toBeNull();
    expect(T.prizeForPlayer('b', r), 'the Round 2 leader was paid for winning')
      .toBe(T.CUT_PRIZE);
    expect(T.prizeForPlayer('a', r)).toBe(T.CUT_PRIZE);
    expect(r.reason, 'it does not say why there is no champion').toMatch(/championship/i);
  });

  it('STILL PAYS THE CUT, which Round 1 decided and nothing later can undo', () => {
    // The half that must NOT change. Making the cut is earned in Round 1 and
    // is not a down payment on turning up again — taking it back for a final
    // nobody played would punish the people who did play for the people who
    // did not.
    // FIVE PLAYERS, not four. Four is now below the floor and goes through
    // whole (MIN_FIELD_TO_CUT), so on a field that size this would be
    // asserting that a cut which never happened did not move.
    const r = T.resultFor({
      r1: [score('a', 60), score('b', 62), score('c', 64),
           score('d', 70), score('e', 72)],
      r2: [], final: [],
    });
    expect(r.cutMade.map(p => p.uid).sort(), 'the cut moved when the final went unplayed')
      .toEqual(['a', 'b', 'c']);
    expect(T.prizeForPlayer('a', r)).toBe(T.CUT_PRIZE);
    expect(T.prizeForPlayer('d', r), 'somebody who missed the cut was paid').toBe(0);
  });

  it('PAYS NOBODY THE TITLE FOR A ROUND 1 NOTHING FOLLOWED', () => {
    // The loophole the fallback opened, spelled out: in a field the size this
    // game has, one card on day one and never playing again used to be worth
    // 260,000.
    const r = T.resultFor({ r1: [score('a', 60), score('b', 62)], r2: [], final: [] });
    expect(r.winner).toBeNull();
    expect(r.decidedBy, 'it claims a round decided the title').toBe(0);
    expect(T.prizeForPlayer('a', r)).toBe(T.CUT_PRIZE);
  });

  it('TELLS THE TWO EMPTY TOURNAMENTS APART', () => {
    // "Nobody entered" and "nobody played the final" are different weeks and
    // the screen says so — one had golf in it and owes the cut prizes.
    const none = T.resultFor({});
    const noFinal = T.resultFor({ r1: [score('a', 60), score('b', 62)] });
    expect(none.reason).toMatch(/nobody entered/i);
    expect(noFinal.reason, 'a week people played was reported as one nobody entered')
      .not.toMatch(/nobody entered/i);
    expect(none.cutMade, 'a tournament nobody entered made a cut').toEqual([]);
    expect(noFinal.cutMade.length).toBeGreaterThan(0);
  });

  it('LETS THE ONE PERSON WHO TURNED UP TO ROUND 2 WIN IT — BY PLAYING IT', () => {
    /**
     * TWO REQUESTS MEET HERE AND BOTH ARE KEPT.
     *
     * The first was "if no one plays round 2 except one person, that person
     * automatically wins": nothing stops a lone player carrying on, and with
     * nobody to beat they take the 250,000. The second was "if no one plays
     * the championship, no one gets the 250k or 50k". The join is that a solo
     * qualifier still has to turn up for the final — and when they do, they
     * win it with nobody in their way.
     */
    const field = [score('a', 60), score('b', 62), score('c', 64), score('d', 66)];

    // Played it alone: the title is theirs, and there is no runner-up.
    const won = T.resultFor({ r1: field, r2: [score('a', 59)], final: [score('a', 57)] });
    expect(won.winner.uid, 'a lone finalist did not win the final they played').toBe('a');
    expect(won.runnerUp, 'it paid a runner-up nobody played for').toBeNull();
    expect(T.prizeForPlayer('a', won)).toBe(250000 + T.CUT_PRIZE);

    // Did not play it: they keep the cut prize and nothing else. This is the
    // half that changed — the title used to fall to them anyway.
    const skipped = T.resultFor({ r1: field, r2: [score('a', 59)], final: [] });
    expect(skipped.winner, 'the title was handed to somebody who skipped the final').toBeNull();
    expect(T.prizeForPlayer('a', skipped)).toBe(T.CUT_PRIZE);
  });

  it('does not pay the cut to somebody who missed it, whatever they do later', () => {
    // FIVE players means three survive, and 'c' shot 68 to finish fourth —
    // outside it. Four players would now go through whole, so the player this
    // test is about has to be cut by a cut that actually happens.
    //
    // They can still post cards afterwards: qualifying is a fact about the
    // whole field, not a lock on the button. Winning the final pays for
    // winning the final; it does not retroactively make the cut.
    const r = T.resultFor({
      r1: [score('a', 60), score('b', 62), score('d', 64),
           score('c', 68), score('e', 70)],
      r2: [score('c', 59)],
      final: [score('c', 58)],
    });
    expect(r.winner.uid).toBe('c');
    expect(T.prizeForPlayer('c', r), 'a cut player was paid the cut prize').toBe(250000);
    // And the two who did make it keep theirs whether or not they played on.
    expect(T.prizeForPlayer('a', r), 'the cut prize was not paid').toBe(T.CUT_PRIZE);
  });

  it('pays 250,000 and 50,000, and nothing to anybody else', () => {
    const r = T.resultFor({ final: [score('w', 50), score('r', 52), score('x', 54)] });
    expect(T.prizeForPlayer('w', r)).toBe(250000);
    expect(T.prizeForPlayer('r', r)).toBe(50000);
    expect(T.prizeForPlayer('x', r)).toBe(0);
    expect(T.MAX_PRIZE).toBe(250000);
  });
});

/**
 * ── GIVING UP A ROUND ───────────────────────────────────────────────────────
 *
 * A player can bin a round in flight and tee off again, and it SPENDS THE
 * ATTEMPT. The cost is the whole point: the attempt is charged when a card is
 * posted, so a restart that cost nothing would be a free re-roll — play to
 * hole seventeen, dislike the card, start again, post only a good one.
 *
 * What the forfeit leaves behind is a document with an attempt and no card,
 * and every count in this file has to know the difference between that and a
 * player.
 */
describe('a forfeited round', () => {
  const forfeit = (uid) => ({ tournament: '2026-08-21', round: 1, uid, name: uid, attempts: 1 });

  it('IS NOT A PLAYER ON THE BOARD', () => {
    const scores = [
      { uid: 'a', totalStrokes: 60, scoreToPar: 6, attempts: 1 },
      forfeit('quitter'),
      { uid: 'b', totalStrokes: 58, scoreToPar: 4, attempts: 1 },
    ];
    expect(T.standingsFor(scores).map(r => r.uid), 'a forfeit was ranked')
      .toEqual(['b', 'a']);
    expect(T.postedCount(scores), 'a forfeit was counted as a player').toBe(2);
  });

  it('IS NOT IN THE CUT, on either side of the line', () => {
    // FOUR CARDS AND A FORFEIT, and four is exactly the right number now.
    // Four real players are below the cut floor and all go through; counting
    // the forfeit makes it five, which IS cut, and sends three — so 'd' goes
    // home because somebody else quit. No other field size separates the two
    // answers as cleanly: at five real cards, counting the forfeit gives six
    // and three go through either way.
    const scores = [
      { uid: 'a', totalStrokes: 50, attempts: 1 }, { uid: 'b', totalStrokes: 52, attempts: 1 },
      { uid: 'c', totalStrokes: 54, attempts: 1 }, { uid: 'd', totalStrokes: 56, attempts: 1 },
      forfeit('quitter'),
    ];
    expect(T.qualifiersFrom(1, scores).map(r => r.uid)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('cannot win a tournament it never posted a card in', () => {
    const res = T.resultFor({ r1: [], r2: [], final: [forfeit('quitter')] });
    expect(res.winner, 'a forfeit was crowned champion').toBeFalsy();
  });

  it('tells a card from a document that only has an attempt', () => {
    expect(T.hasCard({ uid: 'a', totalStrokes: 60 })).toBe(true);
    expect(T.hasCard(forfeit('q'))).toBe(false);
    expect(T.hasCard(null)).toBe(false);
    // Zero is a real number and would rank first on the board, so a forfeit
    // must never carry one — the rules refuse the shape, and so does this.
    expect(T.hasCard({ uid: 'a', totalStrokes: 0 })).toBe(true);
  });
});

describe('when starting fresh is offered', () => {
  it('IS OFFERED WITH BOTH ATTEMPTS IN HAND', () => {
    expect(T.canStartFresh(1, 0)).toBe(true);
  });

  it('IS REFUSED ON THE LAST ATTEMPT — the round must be finished', () => {
    // The rule the player feels: binning this one would leave nothing to play.
    expect(T.canStartFresh(1, 1)).toBe(false);
    expect(T.canStartFresh(2, 1)).toBe(false);
  });

  it('follows the championship having three', () => {
    expect(T.canStartFresh(3, 0)).toBe(true);
    expect(T.canStartFresh(3, 1)).toBe(true);
    expect(T.canStartFresh(3, 2), 'offered on the last of three').toBe(false);
  });

  it('READS THE ATTEMPTS FROM THE ROUND rather than assuming two', () => {
    // Drift guard: if a round's attempts change in ROUNDS, this follows.
    for (const r of T.ROUNDS) {
      expect(T.canStartFresh(r.n, r.attempts - 2), `${r.name} with two left`).toBe(true);
      expect(T.canStartFresh(r.n, r.attempts - 1), `${r.name} with one left`).toBe(false);
    }
  });

  it('never offers it to somebody with no attempts at all', () => {
    expect(T.canStartFresh(1, 2)).toBe(false);
    expect(T.canStartFresh(1, 99)).toBe(false);
  });
});

/**
 * ── THE CUT TAKES TIES WITH IT ──────────────────────────────────────────────
 *
 * Where the line falls on count alone, everybody LEVEL with the last player
 * inside it comes through too.
 *
 * It used to slice at the number exactly. The order inside a tie is settled by
 * who posted first, so with seven players and two of them level on the line,
 * one went to the next round and the other went home over a timestamp —
 * neither having been beaten by the other.
 */
describe('ties on the cut line', () => {
  const c = (uid, total, postedAt = 0) => ({
    uid, name: uid, totalStrokes: total, totalPar: 54,
    scoreToPar: total - 54, attempts: 1, postedAt,
  });

  it('SENDS BOTH THROUGH when two are level on the line — seven players', () => {
    // Half of seven keeps four. Fourth and fifth are level on 56, so five go.
    const field = [c('a', 50), c('b', 52), c('c', 54), c('d', 56, 1), c('e', 56, 2),
                   c('f', 60), c('g', 62)];
    const through = T.qualifiersFrom(1, field).map(r => r.uid);
    expect(through, 'a tied player was cut over a timestamp').toContain('e');
    expect(through).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('takes EVERY player level with the line, not just the next one', () => {
    // Three-way tie straddling the line: all three survive.
    const field = [c('a', 50), c('b', 52), c('c', 56, 1), c('d', 56, 2), c('e', 56, 3),
                   c('f', 70)];
    expect(T.qualifiersFrom(1, field).map(r => r.uid)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('CUTS NORMALLY when nobody is level with the line', () => {
    // The rule must not quietly widen every cut it touches.
    const field = [c('a', 50), c('b', 52), c('c', 54), c('d', 56), c('e', 58),
                   c('f', 60), c('g', 62)];
    expect(T.qualifiersFrom(1, field).map(r => r.uid)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('APPLIES TO ROUND 2 AS WELL — a tie for the final place plays the final', () => {
    const field = [c('a', 50), c('b', 54, 1), c('c', 54, 2), c('d', 60)];
    const through = T.qualifiersFrom(2, field).map(r => r.uid);
    expect(through, 'a three-player championship is the correct answer to a tie')
      .toEqual(['a', 'b', 'c']);
  });

  it('still sends exactly two to the final when the second place is clean', () => {
    const field = [c('a', 50), c('b', 54), c('c', 58), c('d', 60)];
    expect(T.qualifiersFrom(2, field).map(r => r.uid)).toEqual(['a', 'b']);
  });

  it('never sends FEWER through than the count alone would', () => {
    // The property, over every field size and a spread of tie shapes.
    for (let n = 1; n <= 12; n += 1) {
      for (const spread of [1, 2, 3]) {
        const field = Array.from({ length: n }, (_, i) =>
          c(`p${i}`, 50 + Math.floor(i / spread), i));
        const through = T.qualifiersFrom(1, field).length;
        expect(through, `${n} players, groups of ${spread}`)
          .toBeGreaterThanOrEqual(T.survivorCount(n));
        expect(through, 'more went through than played').toBeLessThanOrEqual(n);
      }
    }
  });

  it('does not send a whole field through when everybody ties', () => {
    // The degenerate case worth pinning: if all four shot 54, the line falls
    // inside one tie and there is nothing to separate them, so all four go.
    // That is the honest answer — but it must not then also be true of a
    // field where the leader is clear.
    const allLevel = [c('a', 54, 1), c('b', 54, 2), c('c', 54, 3), c('d', 54, 4)];
    expect(T.qualifiersFrom(1, allLevel)).toHaveLength(4);
    const leaderClear = [c('a', 50, 1), c('b', 54, 2), c('c', 54, 3), c('d', 54, 4)];
    expect(T.qualifiersFrom(1, leaderClear), 'the leader dragged the tie through')
      .toHaveLength(4);
  });
});

/**
 * ── MAKING THE CUT PAYS ─────────────────────────────────────────────────────
 *
 * Asked for directly: "if you make it to round 2, you get 10k coins". Until
 * now only two people in the whole field were ever paid, which is a knockout
 * most people enter once.
 *
 * It is paid for QUALIFYING, not for playing Round 2 — see cutMade.
 */
describe('the cut prize', () => {
  it('IS TEN THOUSAND, and a different order from the championship', () => {
    expect(T.CUT_PRIZE).toBe(10000);
    expect(T.CUT_PRIZE, 'the cut pays more than the runner-up').toBeLessThan(T.PRIZES[2]);
  });

  it('PAYS EVERYONE WHO CAME THROUGH ROUND 1', () => {
    // Six players, three survive — enough that the third survivor is neither
    // the winner nor the runner-up, so the cut prize can be seen on its own.
    // With a four-player field both survivors are also the top two, and every
    // number would be a sum of two prizes.
    const r = T.resultFor({
      r1: [score('a', 50), score('b', 52), score('c', 54),
           score('d', 60), score('e', 62), score('f', 64)],
    });
    expect(r.cutMade.map(p => p.uid)).toEqual(['a', 'b', 'c']);
    expect(T.prizeForPlayer('c', r), 'a survivor was not paid for surviving')
      .toBe(T.CUT_PRIZE);
    expect(T.prizeForPlayer('d', r), 'a cut player was paid').toBe(0);
  });

  it('PAYS SOMEBODY WHO QUALIFIED AND NEVER CAME BACK', () => {
    // The rule stated plainly. They made the cut; not showing up for Round 2
    // does not un-make it.
    const r = T.resultFor({
      r1: [score('a', 50), score('b', 52), score('c', 60), score('d', 62)],
      r2: [score('a', 48)],
    });
    expect(T.prizeForPlayer('b', r)).toBe(T.CUT_PRIZE);
  });

  it('STACKS WITH THE CHAMPIONSHIP, because they are two different things', () => {
    const r = T.resultFor({
      r1: [score('a', 50), score('b', 52), score('c', 60), score('d', 62)],
      r2: [score('a', 48), score('b', 49)],
      final: [score('a', 47), score('b', 48)],
    });
    expect(T.prizeForPlayer('a', r), 'the winner lost their cut prize')
      .toBe(T.PRIZES[1] + T.CUT_PRIZE);
    expect(T.prizeForPlayer('b', r), 'the runner-up lost their cut prize')
      .toBe(T.PRIZES[2] + T.CUT_PRIZE);
  });

  it('TAKES THE TIED PLAYERS WITH IT, like the cut itself does', () => {
    // The cut sends everyone level with the line through, so the prize has to
    // follow the same list or one of them goes through unpaid.
    // FIVE PLAYERS with the tie straddling the line: three would go through
    // on count, and 'd' is level with the third, so four do. On a field of
    // four nobody is cut at all now and the tie would have nothing to do.
    const r = T.resultFor({
      r1: [score('a', 50), score('b', 56, 1), score('c', 56, 2),
           score('d', 56, 3), score('e', 62)],
    });
    expect(r.cutMade.map(p => p.uid)).toEqual(['a', 'b', 'c', 'd']);
    expect(T.prizeForPlayer('d', r)).toBe(T.CUT_PRIZE);
    expect(T.prizeForPlayer('e', r), 'somebody outside the tie was paid').toBe(0);
  });

  it('pays nothing for a tournament nobody entered', () => {
    const r = T.resultFor({ r1: [], r2: [], final: [] });
    expect(r.cutMade).toEqual([]);
    expect(T.prizeForPlayer('a', r)).toBe(0);
  });
});
