/**
 * golfTournament.js — the weekly knockout, as pure functions.
 *
 * Three rounds of eighteen holes over one week. Everybody who enters plays
 * Round 1; half the field is cut; the survivors play Round 2; the top two play
 * the championship; the winner is decided at midnight on Sunday.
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
 * A normal week, in Central Time, the same clock every other daily in this app
 * is measured on:
 *
 *   Monday 00:00 → Wednesday 00:00    ROUND 1   two attempts
 *   Wednesday 00:00 → Friday 00:00    ROUND 2   two attempts, half the field
 *   Friday 00:00 → Monday 00:00       FINAL     three attempts, top two
 *
 * "The winner is decided on Sunday at midnight" is the end of Sunday, which is
 * Monday at 00:00 — the same instant the next tournament opens. Written as one
 * boundary rather than two so there is no minute where neither is running.
 *
 * ── AND ONE WEEK THAT IS NOT NORMAL ─────────────────────────────────────────
 *
 * The first tournament starts on a Friday rather than a Monday, and runs a
 * round a day: Friday, Saturday, Sunday. It is a real tournament with real
 * prizes, not a rehearsal, and the normal Monday schedule begins the day after
 * it ends. See KICKOFF.
 */
import { HOLES } from '../pages/games/dailyGolf/utils/courses';
import { mulberry32, seedFromStr } from './seededRng';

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
export const MAX_PRIZE = Math.max(...Object.values(PRIZES));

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

/** 0 = Monday … 6 = Sunday. The week starts on Monday here, like thisWeekStr. */
export const weekdayOf = (dateStr) => (dayOf(dateStr).getUTCDay() + 6) % 7;

/** The Monday of the week a date falls in. */
export const mondayOf = (dateStr) => addDays(dateStr, -weekdayOf(dateStr));

/**
 * ── THE ONE-OFF FIRST WEEK ──────────────────────────────────────────────────
 *
 * The first tournament starts on a Friday and runs a round a day, so that the
 * feature is playable the day it ships rather than sitting dark until the
 * following Monday. Friday is Round 1, Saturday is Round 2, Sunday is the
 * championship, and it ends at midnight on Sunday like every other week.
 *
 * ONE CONSTANT, and it is the only thing about this that is hand-written. If
 * the ship date moves, this moves with it and everything else follows —
 * including which week counts as "the first normal week", which is simply the
 * Monday after.
 */
export const KICKOFF = '2026-08-21';        // a Friday

/** True while the given date is inside the one-off opening weekend. */
export const isKickoffWeek = (dateStr) =>
  dateStr >= KICKOFF && dateStr < addDays(KICKOFF, 3);

/**
 * WHICH TOURNAMENT A DATE BELONGS TO, as an id.
 *
 * The id is the date it opened, which makes it sortable, readable in a
 * document path, and impossible to confuse with a week number that would need
 * a year beside it.
 */
export function tournamentIdFor(dateStr) {
  if (isKickoffWeek(dateStr)) return KICKOFF;
  return mondayOf(dateStr);
}

/**
 * The tournament BEFORE this one, or null if there is none.
 *
 * It exists so a winner can find out they won. A tournament ends at midnight
 * on Sunday and the next one opens in the same instant, so a hub that only
 * ever looks at "the current tournament" announces a result for no time at
 * all — the champion opens the app on Monday and sees a fresh Round 1 with no
 * mention that they took the week.
 *
 * The kickoff weekend is the awkward one: it sits INSIDE the week before the
 * first normal Monday, so stepping back seven days from that Monday lands on
 * an ordinary week that never ran. Stepping back one day and asking whether
 * that was kickoff is what gets it right.
 */
export function previousTournamentId(id) {
  if (id === KICKOFF) return null;
  if (isKickoffWeek(addDays(id, -1))) return KICKOFF;
  const prev = addDays(id, -7);
  return prev < KICKOFF ? null : prev;
}

/**
 * The rounds of a tournament as day ranges, `[startDateStr, endDateStr)`.
 *
 * Half-open on purpose: the end of one round IS the start of the next, so
 * there is no day that belongs to neither and none that belongs to both.
 */
export function scheduleFor(tournamentId) {
  if (tournamentId === KICKOFF) {
    return [
      { n: 1, from: KICKOFF, to: addDays(KICKOFF, 1) },
      { n: 2, from: addDays(KICKOFF, 1), to: addDays(KICKOFF, 2) },
      { n: 3, from: addDays(KICKOFF, 2), to: addDays(KICKOFF, 3) },
    ];
  }
  return [
    { n: 1, from: tournamentId, to: addDays(tournamentId, 2) },        // Mon–Tue
    { n: 2, from: addDays(tournamentId, 2), to: addDays(tournamentId, 4) }, // Wed–Thu
    { n: 3, from: addDays(tournamentId, 4), to: addDays(tournamentId, 7) }, // Fri–Sun
  ];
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
export function holesForRound(tournamentId, roundNumber, allHoles = HOLES) {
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
 * HOW MANY SURVIVE A CUT: half, rounding the CUT down.
 *
 * Asked for exactly this way — "round down, so if 9 people play, only 4 get
 * cut" — and the direction matters at every odd number. Rounding the cut down
 * is the generous reading: the odd player stays in. It also means a field of
 * one is never cut to zero, which is the case that would otherwise end a
 * tournament with nobody in it.
 */
export const cutSize = (n) => Math.max(0, Math.floor(Math.max(0, n) / 2));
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
 *   ONE PERSON PLAYED ROUND 1 AND NOBODY ELSE DID. They are not cut (the cut
 *   rounds down), they are the only finalist, and they win. There is no
 *   runner-up, because there was nobody to be one.
 *
 *   A ROUND NOBODY PLAYED. The field simply carries forward from the last
 *   round that WAS played — otherwise a championship where neither finalist
 *   turned up would have no winner despite two people having earned their way
 *   there. Whoever was leading when the golf stopped wins it.
 *
 * That last one is the important call: a player who qualified and then did not
 * show up cannot beat one who did, but if NEITHER shows up the earlier round
 * still decided something and it stands.
 */
export function resultFor({ r1 = [], r2 = [], final = [] } = {}) {
  const played = [
    { n: 3, table: standingsFor(final) },
    { n: 2, table: standingsFor(r2) },
    { n: 1, table: standingsFor(r1) },
  ];
  const last = played.find(p => p.table.length > 0);
  if (!last) return { winner: null, runnerUp: null, decidedBy: 0, reason: 'Nobody entered.' };

  const [winner = null, runnerUp = null] = last.table;
  return {
    winner: winner || null,
    // A runner-up only exists if somebody was actually second. A one-player
    // tournament pays one prize.
    runnerUp: runnerUp || null,
    decidedBy: last.n,
    reason: last.n === 3 ? null
      : `Decided on Round ${last.n} — nobody posted a score after that.`,
  };
}

/** What a finished tournament owes a given player. */
export function prizeForPlayer(uid, result) {
  if (!uid || !result) return 0;
  if (result.winner?.uid === uid) return prizeFor(1);
  if (result.runnerUp?.uid === uid) return prizeFor(2);
  return 0;
}
