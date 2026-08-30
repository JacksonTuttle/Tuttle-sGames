/**
 * golfTournament.js — the rolling knockout, as pure functions.
 *
 * Three rounds of eighteen holes over three days, a round a day, and then the
 * next tournament opens. Everybody who enters plays Round 1; half the field
 * and everyone tied with the line goes through; the survivors play Round 2;
 * the top two play the championship; the winner is decided at midnight on the
 * third day, which is the instant the next one starts.
 *
 * ── EVERYTHING HERE IS DERIVED FROM A DATE ──────────────────────────────────
 *
 * There is no server in this app, so nothing can run at midnight on Wednesday
 * to make a cut. What replaces that is arithmetic: which round is open, who is
 * in it, and who won are all FUNCTIONS OF THE CALENDAR AND THE SCORES, worked
 * out fresh on every device that asks.
 *
 * That is not a compromise, it is the stronger design. A cut that is computed
 * cannot be half-applied, cannot be missed because nobody opened the app, and
 * cannot disagree between two phones. The one thing it costs is that a round's
 * field is only knowable once its scores are readable — which is true anyway.
 *
 * ── THE SCHEDULE ────────────────────────────────────────────────────────────
 *
 * Every tournament, in Central Time — the same clock every other daily in
 * this app is measured on:
 *
 *   day 1    ROUND 1        two attempts, anybody may enter
 *   day 2    ROUND 2        two attempts, half the field and ties
 *   day 3    CHAMPIONSHIP   three attempts, the top two and ties
 *
 * Then it is over at midnight, which is the same instant the next one opens.
 * Written as one boundary rather than two so there is no minute where neither
 * is running.
 */
import { mulberry32, seedFromStr } from '../seededRng';

/** Holes in a tournament round. The same eighteen the weekly course uses. */
export const ROUND_HOLES = 18;

/**
 * The rounds, in order.
 *
 * `attempts` is how many complete eighteen-hole rounds a player may post, and
 * only their BEST counts — so a second attempt is a chance to improve, never a
 * way to accumulate. The championship gets three because it is the one round
 * where a single bad hole ends the week.
 */
export const ROUNDS = [
  { n: 1, id: 'r1', name: 'Round 1', attempts: 2 },
  { n: 2, id: 'r2', name: 'Round 2', attempts: 2 },
  { n: 3, id: 'final', name: 'Championship', attempts: 3 },
];

export const roundByNumber = (n) => ROUNDS.find(r => r.n === n) || null;
export const attemptsFor = (n) => roundByNumber(n)?.attempts ?? 0;

/** How many go through to the championship. */
export const FINALISTS = 2;

/**
 * The prizes, and the only coins this feature ever mints.
 *
 * Deliberately large — a quarter of a million is several days of a maxed
 * turtle — because a tournament somebody spends a week on has to be worth more
 * than the daily they could have played instead. It is also why the payout
 * gets its own stamp and its own ceiling in firestore.rules: this is the
 * biggest single number in the game and it must not share a clause with
 * anything smaller.
 */
export const PRIZES = { 1: 250000, 2: 50000 };
export const prizeFor = (place) => PRIZES[place] || 0;

/**
 * MAKING THE CUT PAYS, WHETHER OR NOT YOU GO ON TO WIN.
 *
 * Surviving Round 1 is the thing most players actually achieve, and until now
 * it paid nothing at all — a tournament where only two people out of the field
 * are ever paid is one most people play once. Ten thousand is deliberately a
 * different order of magnitude from the championship: it says "you got
 * through", not "you won".
 *
 * It is paid for QUALIFYING, not for playing Round 2. A player who makes the
 * cut and never posts a second card has still made the cut, and taking it back
 * for not showing up would make the prize a chore rather than a reward.
 */
export const CUT_PRIZE = 10000;

export const MAX_PRIZE = Math.max(...Object.values(PRIZES), CUT_PRIZE);

// ── THE CALENDAR ────────────────────────────────────────────────────────────

/** A date string (YYYY-MM-DD) → a UTC-anchored Date for day arithmetic. Days
 *  are what this file counts in, and counting them in local time is how a
 *  schedule drifts by one on the machines that matter. */
const dayOf = (dateStr) => {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
};

const strOf = (date) => date.toISOString().slice(0, 10);

/** Days between two date strings. */
const daysBetween = (a, b) => Math.round((dayOf(b) - dayOf(a)) / 86400000);

/** Add days to a date string. */
export const addDays = (dateStr, n) => {
  const d = dayOf(dateStr);
  d.setUTCDate(d.getUTCDate() + n);
  return strOf(d);
};

/**
 * 0 = Monday … 6 = Sunday.
 *
 * Kept although the schedule no longer turns on the day of the week: it is
 * what lets a test say "this tournament opens on a Thursday" and check that
 * the cycle really does walk around the week. `mondayOf` went with the weekly
 * schedule — nothing asked it anything once every tournament was three days.
 */
export const weekdayOf = (dateStr) => (dayOf(dateStr).getUTCDay() + 6) % 7;

/**
 * ── THE CYCLE ───────────────────────────────────────────────────────────────
 *
 * A TOURNAMENT IS THREE DAYS: a round a day, then the next one opens.
 *
 * Start Monday, finish Wednesday, the next starts Thursday, and it keeps
 * going — which means the start day walks around the week rather than always
 * being a Monday. That is the point of a cycle rather than a calendar: there
 * is no such thing as a week that got skipped, and somebody who can only play
 * at weekends still gets a tournament that opens on one.
 *
 * IT USED TO BE A WEEK, with Round 1 over Monday and Tuesday, Round 2 over
 * Wednesday and Thursday, and three days for the championship — plus a
 * one-off opening weekend that ran a round a day because waiting until the
 * following Monday would have left the feature dark for three days.
 *
 * That opening weekend turned out to be the better shape, and this is it made
 * permanent. The special case is gone with it: every tournament is now what
 * the first one was, so there is nothing left for a `isKickoffWeek` to be
 * true of.
 *
 * KICKOFF is still where the cycle is anchored — every block is a multiple of
 * three days from it — so the tournament that is running keeps its id and its
 * schedule, and nothing that has been played changes meaning.
 */
export const CYCLE_DAYS = 3;

/** The day the very first tournament opened, and the anchor every block since
 *  is measured from. */
export const KICKOFF = '2026-08-21';

/**
 * WHICH TOURNAMENT A DATE BELONGS TO, as an id.
 *
 * The id is the date it opened, which makes it sortable, readable in a
 * document path, and impossible to confuse with a cycle number that would
 * need a year beside it.
 *
 * Dates before the first tournament belong to no tournament, and answering
 * with a block from before the anchor would invent one — so they are pinned
 * to KICKOFF, which is the first that exists.
 */
export function tournamentIdFor(dateStr) {
  const since = daysBetween(KICKOFF, dateStr);
  if (since < 0) return KICKOFF;
  return addDays(KICKOFF, Math.floor(since / CYCLE_DAYS) * CYCLE_DAYS);
}

/**
 * The tournament BEFORE this one, or null if there is none.
 *
 * It exists so a winner can find out they won. One ends at midnight and the
 * next opens in the same instant, so a hub that only ever looks at the
 * current tournament announces a result for no time at all — the champion
 * opens the app and sees a fresh Round 1 with no mention that they took it.
 */
export function previousTournamentId(id) {
  const prev = addDays(id, -CYCLE_DAYS);
  return prev < KICKOFF ? null : prev;
}

/**
 * The tournament AFTER this one, or null if it has not opened yet.
 *
 * The pair to previousTournamentId, and it is what lets the hub be paged
 * backwards through everything that has been played — which is the only way
 * anybody can look up who won three tournaments ago.
 *
 * ── WHY THE BOUND LIVES IN HERE AND NOT IN THE SCREEN ───────────────────────
 *
 * A tournament that has not opened has no scores, and a board with no scores
 * on it renders as "Nobody has posted a round yet" — which is a sentence about
 * a tournament that HAS happened. Paging forward past today would therefore
 * not look like a bug; it would look like an empty week, and it would say so
 * in a tone of voice that suggests everybody skipped it. The weekly board
 * disables its forward arrow for exactly this reason.
 *
 * Putting the clamp in the model rather than in a `disabled` prop means the
 * screen cannot get it wrong, and means it is a thing a test can ask about
 * without rendering anything.
 */
export function nextTournamentId(id, today) {
  const next = addDays(id, CYCLE_DAYS);
  return today && next > tournamentIdFor(today) ? null : next;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A tournament's dates, as a person would say them: "Aug 21–23".
 *
 * The id is the day it opened, which is the right thing to store and a poor
 * thing to read — "2026-08-21" beside an arrow tells you nothing about which
 * three days you are looking at, and once the hub can be paged backwards that
 * is the only question the label has to answer.
 *
 * Built out of the string's own parts rather than through a Date and
 * toLocaleDateString, because the ids are UTC days and the phone is not: the
 * locale formatter would render `2026-08-21` as "Aug 20" for everybody west of
 * Greenwich, which is this house.
 */
export function tournamentLabel(id) {
  const last = addDays(id, CYCLE_DAYS - 1);
  const [, m1, d1] = String(id).split('-').map(Number);
  const [, m2, d2] = String(last).split('-').map(Number);
  const from = `${MONTHS[m1 - 1] || '?'} ${d1}`;
  return m1 === m2 ? `${from}–${d2}` : `${from} – ${MONTHS[m2 - 1] || '?'} ${d2}`;
}

/**
 * The rounds of a tournament as day ranges, `[startDateStr, endDateStr)`.
 *
 * Half-open on purpose: the end of one round IS the start of the next, so
 * there is no day that belongs to neither and none that belongs to both.
 */
export function scheduleFor(tournamentId) {
  return ROUNDS.map(r => ({
    n: r.n,
    from: addDays(tournamentId, r.n - 1),
    to: addDays(tournamentId, r.n),
  }));
}

/** When the whole thing is over — the instant the next one opens. */
export const endsOn = (tournamentId) => scheduleFor(tournamentId)[2].to;

/**
 * Which round is open on a given day, or 0 once it is finished.
 *
 * Zero rather than null, because every caller wants to compare it against a
 * round number and `null > 2` is a comparison that quietly answers false.
 */
export function roundOn(dateStr, tournamentId = tournamentIdFor(dateStr)) {
  for (const r of scheduleFor(tournamentId)) {
    if (dateStr >= r.from && dateStr < r.to) return r.n;
  }
  return 0;
}

export const isOver = (dateStr, id = tournamentIdFor(dateStr)) => dateStr >= endsOn(id);

/** Days left in the round that is open, counting the day you are on. */
export function daysLeftInRound(dateStr, id = tournamentIdFor(dateStr)) {
  const n = roundOn(dateStr, id);
  if (!n) return 0;
  return daysBetween(dateStr, scheduleFor(id).find(r => r.n === n).to);
}

// ── THE COURSES ─────────────────────────────────────────────────────────────

/**
 * The eighteen holes for one round.
 *
 * A DIFFERENT COURSE EVERY ROUND, seeded from the tournament and the round
 * number together. Seeding from the tournament alone would hand the same
 * eighteen holes to all three rounds, and a championship played on the course
 * everybody has already had four attempts at is not a championship.
 *
 * The prefix keeps these away from the weekly course's seeds, so a
 * tournament round never silently comes out identical to the week's free
 * eighteen — which would let a player rehearse the final for nothing.
 */
/**
 * ── allHoles IS REQUIRED, AND THAT IS A PERFORMANCE FIX ─────────────────────
 *
 * It used to default to HOLES, imported from the daily-golf course catalogue at
 * the top of this file. That default was never used by the app — the one real
 * caller, WeeklyGolfGame, has always passed HOLES explicitly — but the IMPORT
 * is not conditional on the default being taken. So every phone opening the app
 * downloaded roughly 180kB of hole data, because:
 *
 *   HomePage → GamesPage → placementRecap → golfTournamentStore
 *            → golfTournament → courses → every course ever written
 *
 * GamesPage is eager on purpose (it is the tab Home opens on, and deferring it
 * would put a spinner where the menu goes), so everything it can reach is on
 * the critical path. Nothing about that chain is visible from any one file, and
 * nothing failed — the app was simply slower to start than it needed to be, for
 * everybody, for one unused default argument.
 *
 * bundleBudget.mjs now fails the build if the courses become reachable from the
 * entry again, which is the only way this stays fixed.
 */
export function holesForRound(tournamentId, roundNumber, allHoles) {
  const rng = mulberry32(seedFromStr(`tour:${tournamentId}:r${roundNumber}`));
  const src = [...allHoles];
  for (let i = src.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [src[i], src[j]] = [src[j], src[i]];
  }
  return src.slice(0, ROUND_HOLES);
}

// ── THE FIELD ───────────────────────────────────────────────────────────────

/**
 * THE SMALLEST FIELD THAT GETS CUT AT ALL. Four play, four go through.
 *
 * A cut needs somebody to cut. In a house this size a Round 1 of three or four
 * meant half of everybody was out of the tournament on day one, having played
 * eighteen holes, with two days of it left to watch — and the two who remained
 * played a "cut" to a final that was already the same two people. The knockout
 * was doing nothing but shortening the game for the people who turned up.
 *
 * Five is where halving starts to mean something: 5 → 3, and there is a real
 * bracket underneath it. Below that Round 1 becomes a round rather than a
 * gate, and ROUND 2 STILL CUTS TO TWO — so the tournament is still a knockout
 * and the championship is still earned, it just does not decide itself before
 * most of the field has played twice.
 */
export const MIN_FIELD_TO_CUT = 5;

/**
 * HOW MANY SURVIVE A CUT: half, rounding the CUT down — once there is a cut.
 *
 * Asked for exactly this way — "round down, so if 9 people play, only 4 get
 * cut" — and the direction matters at every odd number. Rounding the cut down
 * is the generous reading: the odd player stays in.
 *
 * The floor above subsumes what used to be said here about a field of one
 * never being cut to zero: nothing under five is cut at all now, so the case
 * that would have ended a tournament with nobody in it cannot arise from
 * either rule.
 *
 * IT IS ONLY ROUND 1 THAT ASKS THIS. Round 2 cuts to the two finalists no
 * matter how few turned up — see qualifiersFrom — which is what keeps a
 * championship a championship in a small field.
 */
export const cutSize = (n) =>
  (n < MIN_FIELD_TO_CUT ? 0 : Math.max(0, Math.floor(Math.max(0, n) / 2)));
export const survivorCount = (n) => Math.max(0, n) - cutSize(n);

/**
 * Rank a round's scores: lowest total first.
 *
 * TIES SHARE THE BETTER PLACE, the way every other board in this app reports
 * them — two players on 54 are both second, and the next is fourth. The order
 * within a tie is settled by whoever posted it first, which is the only
 * tiebreak available that is not arbitrary and is at least a thing the player
 * did.
 */
/**
 * Does this document carry a round somebody actually finished?
 *
 * A document can also exist with an attempt spent and NO card — that is what a
 * forfeit writes when a player bins a round in flight (see forfeitAttempt).
 * The attempt is real and the rules count it; there is simply no score, so it
 * must not rank, must not be counted as a player, and must not be part of any
 * cut. Everything that reads a round goes through this.
 */
export const hasCard = (s) => !!s && typeof s.totalStrokes === 'number' && !!s.uid;

/** How many people have actually posted a round — NOT how many documents
 *  exist, which is the same number only until somebody forfeits. */
export const postedCount = (scores) =>
  (Array.isArray(scores) ? scores : []).filter(hasCard).length;

/**
 * MAY A PLAYER BIN A ROUND IN FLIGHT AND TEE OFF AGAIN?
 *
 * Only if binning it still leaves them a round to play. Starting fresh SPENDS
 * the attempt — that is what stops it being a free re-roll — so with two
 * attempts it is available exactly once, from a player who has posted nothing,
 * and never again.
 *
 * The alternative, letting anyone restart at any time, was live for one
 * afternoon and it meant unlimited golf: play to hole 17, dislike the card,
 * start again, and only ever post a good one.
 */
export function canStartFresh(roundNumber, attemptsUsed) {
  const left = attemptsFor(roundNumber) - Math.max(0, Number(attemptsUsed) || 0);
  return left >= 2;
}

export function standingsFor(scores) {
  // `totalStrokes` — the field every golf score document in this app actually
  // carries, daily and weekly alike, and the one golfTournamentStore writes.
  //
  // This read `strokes` at first, which no document has ever had. Every test
  // in this file passed because they all built rows the same wrong way, so the
  // model was self-consistent and disconnected from its data: against real
  // scores the table came back EMPTY, which silently made the cut zero people,
  // the qualifiers nobody, and the winner null. Caught by rendering the board
  // and seeing "5 players" above "nobody has posted a round yet".
  const rows = (Array.isArray(scores) ? scores : [])
    .filter(hasCard)
    .slice()
    .sort((a, b) => (a.totalStrokes - b.totalStrokes) || ((a.postedAt || 0) - (b.postedAt || 0)));
  return rows.map((row, i) => ({
    ...row,
    place: 1 + rows.filter(o => o.totalStrokes < row.totalStrokes).length,
    order: i,
  }));
}

/**
 * WHO GOES THROUGH from a finished round.
 *
 * Round 1 cuts half; Round 2 keeps the top two. Both read off `order` rather
 * than `place`, and that is deliberate: places SHARE on a tie, so taking
 * "everyone with place <= 2" from three players tied on 54 sends three people
 * to a two-player final. The order is already tie-broken by who posted first.
 *
 * ANYBODY WHO DID NOT POST A SCORE IS NOT IN THE LIST, which is what makes the
 * degenerate cases fall out rather than need handling: a round nobody played
 * has no survivors, and the tournament ends with whatever the previous round
 * decided.
 */
/**
 * ── THE LINE, AND EVERYONE LEVEL WITH IT ───────────────────────────────────
 *
 * `keep` is where the cut would fall on count alone. Anybody TIED WITH THE
 * LAST PLAYER INSIDE IT comes through too.
 *
 * This used to slice at `keep` exactly, and the order within a tie is settled
 * by who posted first — so with seven players and two of them level on the
 * line, one went through to the next round and the other went home over a
 * timestamp. Neither had been beaten by the other. Real golf cuts this way for
 * the same reason: a tie is not a result, and the tiebreak that was available
 * here ("you uploaded sooner") is not one anybody played for.
 *
 * It means a round can send MORE than half through, and that is the intended
 * cost — three players level on the line all survive. It can never send fewer.
 */
function throughWithTies(table, keep) {
  const n = Math.max(0, Math.min(keep, table.length));
  if (n === 0 || n >= table.length) return table.slice(0, n);
  const lastIn = table[n - 1].totalStrokes;
  let end = n;
  while (end < table.length && table[end].totalStrokes === lastIn) end += 1;
  return table.slice(0, end);
}

export function qualifiersFrom(roundNumber, scores) {
  const table = standingsFor(scores);
  if (roundNumber === 1) return throughWithTies(table, survivorCount(table.length));
  if (roundNumber === 2) return throughWithTies(table, Math.min(FINALISTS, table.length));
  return table;
}

/** Is this player allowed to play this round? */
export function canPlayRound(uid, roundNumber, previousQualifiers) {
  if (!uid) return false;
  // ROUND 1 IS OPEN TO EVERYONE. There is no entry step and deliberately so:
  // "join the tournament" and "post a score in Round 1" are the same act, and
  // a separate sign-up is a way to be in a tournament you never played.
  if (roundNumber === 1) return true;
  return (previousQualifiers || []).some(q => q.uid === uid);
}

/**
 * WHAT A PLAYER SHOULD BE TOLD, in one word plus a sentence.
 *
 * A tournament has more ways to be un-playable than anything else in this app
 * — not your round, you were cut, you have used your attempts, it has not
 * started, it is over — and every one of them looks like a dead button unless
 * it is named.
 */
export function playStatus({
  uid, now, tournamentId = tournamentIdFor(now), qualifiers = {}, attemptsUsed = 0,
}) {
  const round = roundOn(now, tournamentId);
  if (!round) return { state: 'over', playable: false, round: 0, reason: 'This tournament is finished.' };
  if (!uid) return { state: 'signed-out', playable: false, round, reason: 'Sign in to play.' };

  if (!canPlayRound(uid, round, qualifiers[round - 1])) {
    return {
      state: 'cut',
      playable: false,
      round,
      reason: round === 2
        ? 'You did not make the cut this week. You can still follow the board.'
        : 'You are not in the championship. You can still follow the board.',
    };
  }
  const allowed = attemptsFor(round);
  if (attemptsUsed >= allowed) {
    return {
      state: 'spent',
      playable: false,
      round,
      reason: `Both your rounds are in.`.replace('Both', allowed === 3 ? 'All three' : 'Both'),
    };
  }
  return {
    state: 'ready',
    playable: true,
    round,
    attemptsLeft: allowed - attemptsUsed,
    reason: null,
  };
}

/**
 * WHO WON, once the week is over — and every way a week can end oddly.
 *
 * The rules asked for were about the degenerate fields, so they are the whole
 * of this function rather than an afterthought:
 *
 *   NOBODY PLAYED AT ALL. No winner, no runner-up, no coins. A tournament
 *   nobody entered did not happen.
 *
 *   NOBODY PLAYED THE CHAMPIONSHIP. No winner and no runner-up, so neither the
 *   250,000 nor the 50,000 is paid. The cut prizes still stand — see below.
 *
 *   ONE PERSON PLAYED THE CHAMPIONSHIP. They win it. There is no runner-up,
 *   because there was nobody to be one.
 *
 * ── THE CHAMPIONSHIP IS DECIDED BY THE CHAMPIONSHIP, AND ONLY BY IT ─────────
 *
 * This used to fall back: with an empty Round 3 the winner was read off Round
 * 2, and off Round 1 if that was empty too, on the reasoning that two players
 * had earned their way to a final and somebody was leading when the golf
 * stopped. That reasoning is fine and the consequence is not. The 250,000 is
 * the largest number in this game by a factor of five, and the fallback paid
 * it — plus the 50,000 — for a round nobody turned up to. In a field the size
 * this game actually has, one person could post a single Round 1 card on day
 * one, never play again, and collect 260,000 for it.
 *
 * So the title has to be won. The cut prize is untouched by this and is meant
 * to be: it is paid for getting through Round 1, that is decided by Round 1,
 * and it cannot be taken back by what anybody does or does not do later.
 *
 * A SOLO QUALIFIER STILL WINS — they just have to turn up. Somebody who is
 * the only player in Round 2 carries on alone, and if they play the final
 * alone they take the 250,000 with nobody to beat. What is gone is winning it
 * without playing it.
 */
export function resultFor({ r1 = [], r2 = [], final = [] } = {}) {
  const entered = standingsFor(r1).length + standingsFor(r2).length + standingsFor(final).length;
  const table = standingsFor(final);
  /**
   * EVERYONE WHO CAME THROUGH ROUND 1, because that is what the cut prize is
   * paid for. Read off Round 1's own scores rather than off who turned up for
   * Round 2 — a player who makes the cut and never posts a second card has
   * still made the cut, and taking the prize back for not showing up would
   * make it a chore rather than a reward.
   */
  const cutMade = qualifiersFrom(1, r1);

  // `cutMade` is a list on every branch, not just the ones with a winner:
  // every caller reads it with `.some`, and one branch handing back undefined
  // would take the settle down with it.
  if (!entered) {
    return { winner: null, runnerUp: null, cutMade: [], decidedBy: 0, reason: 'Nobody entered.' };
  }
  if (!table.length) {
    return {
      winner: null,
      runnerUp: null,
      cutMade,
      decidedBy: 0,
      reason: 'Nobody played the championship, so it has no winner. '
        + 'Prizes for making the cut still stand.',
    };
  }

  const [winner = null, runnerUp = null] = table;
  return {
    winner: winner || null,
    // A runner-up only exists if somebody was actually second. A championship
    // one player turned up to pays one prize.
    runnerUp: runnerUp || null,
    cutMade,
    decidedBy: 3,
    reason: null,
  };
}

/**
 * What a finished tournament owes a given player, all of it.
 *
 * THE PRIZES STACK. Making the cut pays for making the cut; winning pays for
 * winning; the champion did both. Paying a winner only the larger of the two
 * would mean the player who came second in a big field took home more than
 * the one who won a small one, for no reason anybody could explain.
 */
export function prizeForPlayer(uid, result) {
  if (!uid || !result) return 0;
  let total = 0;
  if (result.winner?.uid === uid) total += prizeFor(1);
  else if (result.runnerUp?.uid === uid) total += prizeFor(2);
  if ((result.cutMade || []).some(p => p.uid === uid)) total += CUT_PRIZE;
  return total;
}
