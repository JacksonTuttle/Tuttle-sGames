/**
 * golfTournamentStore.js — the tournament's writes and reads.
 *
 * The model in golfTournament.js decides everything; this file only moves it.
 * Keeping the two apart is what lets the cut, the qualification and the prize
 * be tested without a database, and it is why the hard part of this feature has
 * no Firestore in it at all.
 *
 * ── WHAT THE RULES CAN AND CANNOT CHECK, STATED PLAINLY ─────────────────────
 *
 * A security rule sees ONE DOCUMENT. It can check that a round is eighteen
 * holes, that the total is the sum of them, that a player is writing their own
 * score, and that they have not used more attempts than the round allows —
 * every one of those is a fact about the document in front of it.
 *
 * It cannot check that somebody QUALIFIED, because that is a fact about the
 * whole field: who else played Round 1 and what they shot. The same is true of
 * the prize. So neither is enforced by a rule, and pretending otherwise would
 * be worse than saying so.
 *
 * WHAT BOUNDS THE FORGERY INSTEAD, for now, is that NO COINS MOVE FROM HERE AT
 * ALL. The prize is announced and handed over by an admin — see prizeOwed at
 * the bottom of this file for why, which is a Firestore expression ceiling
 * rather than a decision. A player who fakes their way into a championship
 * they were cut from wins a line on a board that everybody else can read, next
 * to the scores of the people who actually played.
 *
 * When there is room for a payout clause, this is where it goes, and the rest
 * of the file does not change.
 */
import {
  doc, collection, query, where, limit,
  getDoc, getDocs, onSnapshot, setDoc, updateDoc, serverTimestamp,
} from 'firebase/firestore';
import { db } from '../firebase';
import { isGuest } from './guest';
import { todayDateStr } from './dailyGolf';
import {
  tournamentIdFor, roundOn, attemptsFor, qualifiersFrom, resultFor, PRIZES, CUT_PRIZE,
} from './golfTournament';

const COL = 'golfTournamentScores';

/** One document per player per round. The id carries all three so a player
 *  cannot write into somebody else's round, and the rule can say so by
 *  comparing the id against the fields. */
export const scoreId = (tournamentId, round, uid) => `${tournamentId}_${round}_${uid}`;

export const todayStr = () => todayDateStr();

/**
 * ── ONE EQUALITY FILTER, AND NO orderBy. THIS IS NOT A STYLE CHOICE ─────────
 *
 * The first version of these queries asked for
 * `where(tournament ==) + where(round ==) + orderBy(totalStrokes)`, which
 * Firestore can only serve from a COMPOSITE INDEX — and this project has no
 * way to deploy one. There is no firestore.indexes.json and firebase.json has
 * no indexes entry; the workflow ships rules and nothing else. The same
 * constraint is written down in baseStore.js, where a strength-ordered query
 * was rejected for exactly this reason.
 *
 * So the query failed, `catch` turned that into an empty list, and the board
 * said "nobody has posted a round yet" while everybody's scores sat safely in
 * the database. Players had played; the screen could not read them.
 *
 * A single equality filter is served by the automatic single-field index that
 * Firestore builds for every field, with no deployment of any kind. The round
 * split and the ordering happen HERE instead — and the ordering was redundant
 * anyway, because standingsFor sorts the table itself.
 *
 * The limit is per TOURNAMENT rather than per round now, so it has to hold all
 * three rounds at once.
 */
const ROUND_LIMIT = 300;

const ofRound = (docs, round) => docs.filter(d => Number(d?.round) === Number(round));

export function listenRound(tournamentId, round, cb) {
  const q = query(
    collection(db, COL),
    where('tournament', '==', tournamentId),
    limit(ROUND_LIMIT),
  );
  return onSnapshot(
    q,
    snap => cb(ofRound(snap.docs.map(d => d.data()), round)),
    (err) => {
      // LOUD, because silence here is what made a broken read look like an
      // empty tournament for a whole day.
      console.error('tournament board read failed:', err);
      cb([]);
    },
  );
}

export async function fetchRound(tournamentId, round) {
  try {
    const q = query(
      collection(db, COL),
      where('tournament', '==', tournamentId),
      limit(ROUND_LIMIT),
    );
    const snap = await getDocs(q);
    return ofRound(snap.docs.map(d => d.data()), round);
  } catch (err) {
    console.error('tournament board read failed:', err);
    throw err;
  }
}

/** My card for one round, or null if I have not posted in it. */
export async function fetchMyCard(tournamentId, round, uid) {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, COL, scoreId(tournamentId, round, uid)));
    return snap.exists() ? snap.data() : null;
  } catch { return null; }
}

/**
 * Post a round.
 *
 * ONE DOCUMENT PER PLAYER PER ROUND, holding their BEST card and how many
 * attempts they have spent. A worse attempt still costs an attempt and leaves
 * the card alone — which is the only shape that lets the rules bound both
 * things at once: `attempts` may only ever go up by one, and `totalStrokes` may
 * only ever come down.
 *
 * The alternative — a document per attempt — would have meant the rules could
 * not count them at all, since counting is a query and a rule cannot run one.
 */
export async function postRound({
  uid, name, photoURL, round, holeStrokes, totalStrokes, totalPar,
  tournamentId = tournamentIdFor(todayStr()),
}) {
  if (isGuest()) throw new Error('Create an account to enter the tournament');
  if (!uid) throw new Error('Sign in to play');
  const ref = doc(db, COL, scoreId(tournamentId, round, uid));
  const existing = await getDoc(ref);

  if (!existing.exists()) {
    await setDoc(ref, {
      tournament: tournamentId, round, uid,
      name: String(name || 'Player').slice(0, 40),
      photoURL: photoURL || null,
      holeStrokes, totalStrokes, totalPar,
      scoreToPar: totalStrokes - totalPar,
      attempts: 1,
      postedAt: Date.now(),
      updatedAt: serverTimestamp(),
    });
    return { attempts: 1, best: totalStrokes, improved: true };
  }

  const prev = existing.data();
  const used = Math.max(0, Number(prev.attempts) || 0);
  const allowed = attemptsFor(round);
  if (used >= allowed) throw new Error('You have used all your attempts in this round');

  // BEST, not latest. A card that got worse is still an attempt spent.
  //
  // `prevBest` is Infinity when the stored document has NO card — which is
  // what a forfeit leaves behind. Comparing against a missing field instead
  // would make `totalStrokes < undefined` false, and the first real card
  // posted after a forfeit would spend an attempt and never be written.
  const prevBest = typeof prev.totalStrokes === 'number' ? prev.totalStrokes : Infinity;
  const improved = totalStrokes < prevBest;
  await updateDoc(ref, {
    attempts: used + 1,
    updatedAt: serverTimestamp(),
    ...(improved ? {
      holeStrokes, totalStrokes, totalPar,
      scoreToPar: totalStrokes - totalPar,
      postedAt: Date.now(),
    } : {}),
  });
  return { attempts: used + 1, best: improved ? totalStrokes : prev.totalStrokes, improved };
}

/**
 * ── GIVING UP A ROUND IN FLIGHT ─────────────────────────────────────────────
 *
 * Spends an attempt and writes NO card. That is the whole point: a player who
 * has made a mess of a round can bin it and tee off again, and the cost is the
 * attempt — the same cost as playing the bad round out, minus the eleven holes
 * of playing it out.
 *
 * WHY IT HAS TO COST SOMETHING. The attempt is spent when a card is POSTED,
 * because that is the only thing a security rule can count — counting starts
 * would mean counting documents, and a rule cannot run a query. So a restart
 * that wrote nothing would be a free re-roll: play to hole 17, dislike it,
 * start again, and post only the good one. Two attempts, unlimited golf.
 *
 * The forfeit document has an `attempts` count and no score at all, which is
 * exactly how the board ignores it — standingsFor and postedCount both go
 * through `hasCard`. The player has spent an attempt and posted nothing, and
 * both of those are true on every device that reads the round.
 */
export async function forfeitAttempt({
  uid, name, photoURL, round, tournamentId = tournamentIdFor(todayStr()),
}) {
  if (isGuest()) throw new Error('Create an account to enter the tournament');
  if (!uid) throw new Error('Sign in to play');
  const ref = doc(db, COL, scoreId(tournamentId, round, uid));
  const existing = await getDoc(ref);

  if (!existing.exists()) {
    await setDoc(ref, {
      tournament: tournamentId, round, uid,
      name: String(name || 'Player').slice(0, 40),
      photoURL: photoURL || null,
      attempts: 1,
      forfeited: true,
      updatedAt: serverTimestamp(),
    });
    return 1;
  }

  const used = Math.max(0, Number(existing.data().attempts) || 0);
  if (used >= attemptsFor(round)) {
    throw new Error('You have used all your attempts in this round');
  }
  // Only the count moves. Any card already stored is left exactly as it is —
  // giving up a second round must never disturb the first one's score.
  await updateDoc(ref, { attempts: used + 1, updatedAt: serverTimestamp() });
  return used + 1;
}

/**
 * The whole tournament in one shape: every round's board, and who came through
 * each one.
 *
 * Read as three queries rather than derived from one, because the rounds are
 * separate documents and a player who was cut still needs to see all of it —
 * following the board is the whole of what a cut player can do.
 */
export async function fetchTournament(tournamentId) {
  const [r1, r2, final] = await Promise.all([1, 2, 3].map(r => fetchRound(tournamentId, r)));
  return {
    id: tournamentId,
    rounds: { 1: r1, 2: r2, 3: final },
    qualifiers: { 1: qualifiersFrom(1, r1), 2: qualifiersFrom(2, r2) },
    result: resultFor({ r1, r2, final }),
  };
}

/**
 * ── THE PRIZE, AND WHY IT IS NOT PAID FROM HERE YET ─────────────────────────
 *
 * The prizes are real — 250,000 and 50,000 — and the tournament works out who
 * is owed them. What it does NOT do is move the coins, and that is a limit of
 * firestore.rules rather than a design choice.
 *
 * `users/{uid}` sits exactly on Firestore's 1000-statement ceiling. Adding a
 * payout clause of ANY shape — including one reusing the placement function
 * that is already there — breaks a marketplace escrow write, which is the most
 * expensive thing on that document and had no headroom left. The rules file
 * predicted this in a comment above the market branches; the tournament is
 * simply what tipped it.
 *
 * So until there is room, the winner is ANNOUNCED rather than paid: the board
 * names them and the exact amount, and an admin hands it over from the coin
 * panel that already exists. That is honest, it is one tap, and it is a family
 * game — nobody is waiting on a payment processor.
 *
 * WHAT THIS DELIBERATELY DOES NOT DO is invent a way round the ceiling. The
 * shapes that would work are all worse than waiting: widening an existing
 * clause's ceiling to 250,000 would hand that ceiling to every write the clause
 * covers, and paying through the admin grant path from a player's device would
 * mean shipping an admin bypass.
 */

/**
 * What the tournament owes, as something to show and to hand over.
 *
 * One row per player rather than one per reason: the champion has both won
 * and made the cut, and an admin paying out reads a list of people and
 * amounts, not a list of achievements to add up in their head.
 */
export function prizeOwed(result) {
  const rows = new Map();
  const add = (player, coins, why, place) => {
    if (!player?.uid || !(coins > 0)) return;
    const row = rows.get(player.uid)
      || { place: place ?? 99, uid: player.uid, name: player.name, coins: 0, why: [] };
    row.coins += coins;
    row.why.push(why);
    if (place != null && place < row.place) row.place = place;
    rows.set(player.uid, row);
  };

  add(result?.winner, PRIZES[1], 'won it', 1);
  add(result?.runnerUp, PRIZES[2], 'runner-up', 2);
  for (const p of result?.cutMade || []) add(p, CUT_PRIZE, 'made the cut', null);

  return [...rows.values()].sort((a, b) => a.place - b.place || b.coins - a.coins);
}

export { tournamentIdFor, roundOn };
