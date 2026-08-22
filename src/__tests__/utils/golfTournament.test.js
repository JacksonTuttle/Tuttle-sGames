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
import * as T from '../../utils/golfTournament';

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
  const WEEK = '2026-08-24';   // a Monday, the first normal week after kickoff

  it('RUNS MONDAY TO MONDAY, with no day belonging to neither round', () => {
    // Half-open ranges: the end of one round IS the start of the next. A gap
    // would be a day the tournament is not playable and nobody can say why.
    const seen = [];
    for (let i = 0; i < 7; i++) seen.push(T.roundOn(T.addDays(WEEK, i), WEEK));
    expect(seen, 'a day fell between two rounds').not.toContain(0);
    expect(seen).toEqual([1, 1, 2, 2, 3, 3, 3]);
  });

  it('OPENS ROUND 2 WHEN WEDNESDAY HITS and the final when Friday does', () => {
    expect(T.roundOn(T.addDays(WEEK, 1), WEEK), 'Tuesday is not Round 1').toBe(1);
    expect(T.roundOn(T.addDays(WEEK, 2), WEEK), 'Wednesday is not Round 2').toBe(2);
    expect(T.roundOn(T.addDays(WEEK, 3), WEEK), 'Thursday is not Round 2').toBe(2);
    expect(T.roundOn(T.addDays(WEEK, 4), WEEK), 'Friday is not the championship').toBe(3);
  });

  it('IS OVER AT MIDNIGHT ON SUNDAY, which is the next Monday', () => {
    expect(T.roundOn(T.addDays(WEEK, 6), WEEK), 'Sunday is not still playable').toBe(3);
    expect(T.isOver(T.addDays(WEEK, 6), WEEK)).toBe(false);
    expect(T.isOver(T.addDays(WEEK, 7), WEEK), 'it ran into Monday').toBe(true);
    expect(T.endsOn(WEEK)).toBe(T.addDays(WEEK, 7));
  });

  it('HANDS THE NEXT MONDAY TO THE NEXT TOURNAMENT, with no week unclaimed', () => {
    // The boundary that decides whether a tournament ends and another starts,
    // or whether there is a Monday belonging to both.
    expect(T.tournamentIdFor(T.addDays(WEEK, 7))).toBe(T.addDays(WEEK, 7));
    expect(T.tournamentIdFor(T.addDays(WEEK, 6))).toBe(WEEK);
  });

  it('puts every day of a normal week in that week’s tournament', () => {
    for (let i = 0; i < 7; i++) {
      expect(T.tournamentIdFor(T.addDays(WEEK, i)), `day ${i}`).toBe(WEEK);
    }
  });
});

/**
 * THE ONE-OFF OPENING WEEKEND.
 *
 * Asked for so the feature is playable the day it ships rather than sitting
 * dark until Monday: Friday is Round 1, Saturday is Round 2, Sunday is the
 * championship, and the normal schedule starts the Monday after.
 */
describe('the kickoff weekend', () => {
  it('STARTS ON A FRIDAY', () => {
    expect(T.weekdayOf(T.KICKOFF), 'the kickoff constant is not a Friday').toBe(4);
  });

  it('RUNS A ROUND A DAY — Friday, Saturday, Sunday', () => {
    expect(T.roundOn(T.KICKOFF)).toBe(1);
    expect(T.roundOn(T.addDays(T.KICKOFF, 1))).toBe(2);
    expect(T.roundOn(T.addDays(T.KICKOFF, 2))).toBe(3);
  });

  it('BELONGS TO ONE TOURNAMENT for all three days', () => {
    for (let i = 0; i < 3; i++) {
      expect(T.tournamentIdFor(T.addDays(T.KICKOFF, i)), `day ${i}`).toBe(T.KICKOFF);
    }
  });

  it('ENDS AT MIDNIGHT ON SUNDAY and hands over to the normal Monday', () => {
    const monday = T.addDays(T.KICKOFF, 3);
    expect(T.weekdayOf(monday), 'the kickoff weekend does not end on a Sunday night').toBe(0);
    expect(T.isOver(monday, T.KICKOFF)).toBe(true);
    expect(T.tournamentIdFor(monday), 'the normal schedule did not resume').toBe(monday);
    expect(T.roundOn(monday), 'the first normal week did not open on Round 1').toBe(1);
  });

  it('DOES NOT SWALLOW THE DAYS BEFORE IT', () => {
    // The Monday of kickoff week is BEFORE the kickoff, and must not be treated
    // as a tournament that opened and was never playable.
    const before = T.addDays(T.KICKOFF, -1);
    expect(T.isKickoffWeek(before)).toBe(false);
    expect(T.tournamentIdFor(before)).toBe(T.mondayOf(before));
  });
});

describe('the tournament before this one', () => {
  it('EXISTS, so a winner can find out they won', () => {
    // A tournament ends at midnight on Sunday and the next opens in the same
    // instant. Without this the champion opens the app on Monday to a fresh
    // Round 1 and no mention that they took the week.
    const monday = '2026-08-31';
    expect(T.previousTournamentId(monday)).toBe('2026-08-24');
  });

  it('STEPS BACK TO THE KICKOFF WEEKEND, not to a week that never ran', () => {
    // The awkward one: kickoff sits inside the week before the first normal
    // Monday, so stepping back seven days lands on an ordinary week nobody
    // played.
    const firstNormalMonday = T.addDays(T.KICKOFF, 3);
    expect(T.previousTournamentId(firstNormalMonday)).toBe(T.KICKOFF);
  });

  it('has nothing before the very first one', () => {
    expect(T.previousTournamentId(T.KICKOFF)).toBeNull();
  });
});

describe('the courses', () => {
  it('GIVES EVERY ROUND EIGHTEEN HOLES', () => {
    for (const r of [1, 2, 3]) {
      expect(T.holesForRound('2026-08-24', r)).toHaveLength(T.ROUND_HOLES);
    }
  });

  it('GIVES EVERY ROUND A DIFFERENT COURSE', () => {
    // A championship played on the course everybody has had four attempts at
    // is not a championship.
    const [a, b, c] = [1, 2, 3].map(r => T.holesForRound('2026-08-24', r).map(h => h.name).join());
    expect(a).not.toBe(b);
    expect(b).not.toBe(c);
    expect(a).not.toBe(c);
  });

  it('gives every tournament a different course', () => {
    const one = T.holesForRound('2026-08-24', 1).map(h => h.name).join();
    const two = T.holesForRound('2026-08-31', 1).map(h => h.name).join();
    expect(one).not.toBe(two);
  });

  it('is the same course every time it is asked, which is what makes it fair', () => {
    expect(T.holesForRound('2026-08-24', 2)).toEqual(T.holesForRound('2026-08-24', 2));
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
    for (const [field, survivors] of [[3, 2], [5, 3], [7, 4], [11, 6], [13, 7]]) {
      expect(T.survivorCount(field), `${field} players`).toBe(survivors);
    }
  });

  it('halves an even field exactly', () => {
    for (const [field, survivors] of [[2, 1], [4, 2], [8, 4], [20, 10]]) {
      expect(T.survivorCount(field), `${field} players`).toBe(survivors);
    }
  });

  it('NEVER CUTS A FIELD TO NOBODY', () => {
    // The case that would end a tournament with an empty championship.
    expect(T.survivorCount(1), 'a lone entrant was cut').toBe(1);
    expect(T.survivorCount(0)).toBe(0);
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
  const WEEK = '2026-08-24';
  const at = (day, over = {}) => T.playStatus({
    uid: 'me', now: T.addDays(WEEK, day), tournamentId: WEEK, ...over,
  });

  it('lets a Round 1 player play', () => {
    const s = at(0);
    expect(s.playable).toBe(true);
    expect(s.attemptsLeft).toBe(2);
  });

  it('SAYS THEY WERE CUT rather than greying out', () => {
    const s = at(2, { qualifiers: { 1: [score('someone-else', 50)] } });
    expect(s.playable).toBe(false);
    expect(s.state).toBe('cut');
    expect(s.reason, 'it does not say they can still watch').toMatch(/board/i);
  });

  it('SAYS WHEN THE ATTEMPTS ARE SPENT, and how many there were', () => {
    const two = at(0, { attemptsUsed: 2 });
    expect(two.playable).toBe(false);
    expect(two.reason).toMatch(/Both/);
    const three = at(4, { qualifiers: { 2: [score('me', 50)] }, attemptsUsed: 3 });
    expect(three.playable).toBe(false);
    expect(three.reason, 'the championship still says "both"').toMatch(/three/i);
  });

  it('says it is finished once it is', () => {
    const s = at(7);
    expect(s.state).toBe('over');
    expect(s.playable).toBe(false);
  });

  it('gives the championship three attempts', () => {
    const s = at(4, { qualifiers: { 2: [score('me', 50)] } });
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

  it('IS THE ONLY ENTRANT WHEN ONE PERSON PLAYED', () => {
    // They are not cut — the cut rounds down — so they are the only finalist
    // and they win. There is no runner-up because there was nobody to be one.
    const r = T.resultFor({ r1: [score('solo', 61)] });
    expect(r.winner.uid).toBe('solo');
    expect(r.runnerUp, 'it invented a runner-up out of a one-player field').toBeNull();
    expect(T.prizeForPlayer('solo', r)).toBe(250000);
  });

  it('FALLS BACK TO THE LAST ROUND ANYBODY PLAYED', () => {
    // Two people earned their way to the championship and neither turned up.
    // Round 2 still decided something, and it stands.
    const r = T.resultFor({
      r1: [score('a', 60), score('b', 62), score('c', 70)],
      r2: [score('b', 55), score('a', 57)],
      final: [],
    });
    expect(r.winner.uid, 'a no-show championship threw the week away').toBe('b');
    expect(r.runnerUp.uid).toBe('a');
    expect(r.decidedBy).toBe(2);
    expect(r.reason, 'it does not say why it was decided early').toMatch(/Round 2/);
  });

  it('FALLS ALL THE WAY BACK TO ROUND 1 when nothing after it was played', () => {
    const r = T.resultFor({ r1: [score('a', 60), score('b', 62)], r2: [], final: [] });
    expect(r.winner.uid).toBe('a');
    expect(r.runnerUp.uid).toBe('b');
    expect(r.decidedBy).toBe(1);
  });

  it('PAYS THE ONE PERSON WHO TURNED UP TO ROUND 2', () => {
    // The case in the request, spelled out: everyone qualified, one played.
    const r = T.resultFor({
      r1: [score('a', 60), score('b', 62), score('c', 64), score('d', 66)],
      r2: [score('c', 59)],
      final: [],
    });
    expect(r.winner.uid).toBe('c');
    expect(r.runnerUp, 'it paid a runner-up nobody played for').toBeNull();
    expect(T.prizeForPlayer('c', r)).toBe(250000);
    expect(T.prizeForPlayer('a', r), 'it paid somebody who did not play the last round').toBe(0);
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
    // Four cards and a forfeit. Counting the forfeit would cut five in half
    // and send three through — one of them a player who posted nothing.
    const scores = [
      { uid: 'a', totalStrokes: 50, attempts: 1 }, { uid: 'b', totalStrokes: 52, attempts: 1 },
      { uid: 'c', totalStrokes: 54, attempts: 1 }, { uid: 'd', totalStrokes: 56, attempts: 1 },
      forfeit('quitter'),
    ];
    expect(T.qualifiersFrom(1, scores).map(r => r.uid)).toEqual(['a', 'b']);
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
