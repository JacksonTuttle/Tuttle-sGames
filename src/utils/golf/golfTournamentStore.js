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
 * WHAT BOUNDS THE FORGERY INSTEAD is the same thing that bounds every other
 * placement payout in this app: a WATERMARK on the player's own document,
 * which only ever moves forward, so a tournament can be settled once and never
 * again. See settleTournamentPrizes at the bottom of this file, and the note
 * beside its clause in firestore.rules — that clause is deliberately the
 * leanest in the dispatcher, because the ordinary placement shape was written
 * first, measured, and found to tip users/{uid} over Firestore's
 * 1000-expression budget.
 *
 * A player who fakes their way into a championship they were cut from wins a
 * line on a board that everybody else can read, next to the scores of the
 * people who actually played.
 */
import {
  doc, collection, query, where, limit,
  getDoc, getDocs, onSnapshot, setDoc, updateDoc, increment, serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { isGuest } from '../social/guest';
import { logCoins } from '../economy/coinLog';
import { placementLedgerFields } from '../economy/placementLedger';
import { todayDateStr } from './dailyGolf';
// PRIZES and CUT_PRIZE are deliberately NOT imported here, and prizeOwed's
// header says why: this file used to add the prizes up itself, which made it a
// second implementation of the payout rule, and the two had drifted. Every
// amount is now asked of prizeForPlayer. Not importing the table is what makes
// that structural rather than a promise — the arithmetic cannot come back
// without the import coming back with it, and prizeOwed.test.js watches for it.
import {
  tournamentIdFor, roundOn, attemptsFor, qualifiersFrom, resultFor, prizeForPlayer,
  previousTournamentId, endsOn,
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
/**
 * ── NO PHOTO IS COPIED ONTO A SCORECARD ─────────────────────────────────────
 *
 * A profile picture is a data URI on users/{uid}.photoURL, moderated by a Cloud
 * Function and refused to clients by protectedUserFields(). These documents are
 * written by ordinary players under ordinary rules, so copying the picture in
 * put an UNMODERATED image next to a name on a leaderboard — a hand-crafted
 * write could carry any picture at all without the moderated field ever being
 * touched.
 *
 * The screens render <PlayerAvatar uid=…/> and look it up; avatarSource.test.jsx
 * fails if one ever goes back to rendering a handed-in photo. So the copy kept
 * that hole open and added tens of kilobytes to every row for nothing.
 *
 * `name` is still written and still read as a fallback before a profile loads.
 */
export async function postRound({
  uid, name, round, holeStrokes, totalStrokes, totalPar,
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
  uid, name, round, tournamentId = tournamentIdFor(todayStr()),
}) {
  if (isGuest()) throw new Error('Create an account to enter the tournament');
  if (!uid) throw new Error('Sign in to play');
  const ref = doc(db, COL, scoreId(tournamentId, round, uid));
  const existing = await getDoc(ref);

  if (!existing.exists()) {
    await setDoc(ref, {
      tournament: tournamentId, round, uid,
      name: String(name || 'Player').slice(0, 40),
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
 * What the tournament owes, as something to show and to hand over.
 *
 * One row per player rather than one per reason: the champion has both won
 * and made the cut, and an admin paying out reads a list of people and
 * amounts, not a list of achievements to add up in their head.
 *
 * ── THE AMOUNT COMES FROM THE TILL, NOT FROM HERE ───────────────────────────
 *
 * This used to add the prizes up itself — PRIZES[1] for a win, PRIZES[2] for a
 * runner-up, CUT_PRIZE for the cut — which made it a SECOND implementation of
 * the payout rule, and the two had already drifted: prizeForPlayer pays the
 * win OR the runner-up (`else if`), this one added both.
 *
 * That mattered because of which one is which. `prizeForPlayer` is what
 * settleTournamentPrizes actually credits; this is what the hub PRINTS under
 * "Prizes are paid into your balance the next time you open the app". A player
 * reading one number and receiving another has no way to tell which is the
 * bug — and a placement pays exactly once, watermarked, so it can never be
 * topped up afterwards.
 *
 * So the rows and their labels are still built here, because that is
 * presentation, and every `coins` figure is asked of prizeForPlayer. One
 * function decides what a tournament owes; this one decides how to say it.
 */
export function prizeOwed(result) {
  const rows = new Map();
  // `why` is the label, and it is the only thing this function still decides.
  const note = (player, why, place) => {
    if (!player?.uid) return;
    const row = rows.get(player.uid)
      || { place: place ?? 99, uid: player.uid, name: player.name, coins: 0, why: [] };
    row.why.push(why);
    if (place != null && place < row.place) row.place = place;
    rows.set(player.uid, row);
  };

  note(result?.winner, 'won it', 1);
  note(result?.runnerUp, 'runner-up', 2);
  for (const p of result?.cutMade || []) note(p, 'made the cut', null);

  return [...rows.values()]
    .map(row => ({ ...row, coins: prizeForPlayer(row.uid, result) }))
    // A row worth nothing is not a prize. The filter runs AFTER the amount is
    // looked up rather than before it is added, which is the one behavioural
    // difference: a player in `cutMade` at a CUT_PRIZE of zero used to be
    // dropped before a row existed, and is dropped here instead.
    .filter(row => row.coins > 0)
    .sort((a, b) => a.place - b.place || b.coins - a.coins);
}

export { tournamentIdFor, roundOn };

/**
 * ── PAYING THE PRIZES ───────────────────────────────────────────────────────
 *
 * The tournament used to announce what it owed and leave an admin to hand it
 * over, because `users/{uid}` had no room for a payout clause. It has one now
 * — the leanest branch in that dispatcher, and the note beside it in
 * firestore.rules says exactly what had to be given up to fit.
 *
 * SAME SHAPE AS EVERY OTHER PLACEMENT IN THIS APP: a watermark on the player's
 * own document says which tournaments have been settled, and this catches up
 * everything newer. That is what makes a prize payable exactly once — not a
 * flag on the tournament, which every player shares, but a mark on the player,
 * which only they can advance.
 *
 * ONE TOURNAMENT PER WRITE. The rule caps a single credit at what one
 * tournament can owe one player, so the cap is only a real bound if a write
 * never covers two. Stretches that owe nothing are skipped in a single
 * watermark-only write rather than one write per empty tournament.
 *
 * WHEN IT PAYS: the moment there is nothing left for that player to win. For
 * a finalist that is when the tournament ends; for everybody else it is
 * CHAMPIONSHIP DAY, because the cut they were paid for was decided two days
 * earlier and cannot move. See settledForPlayer.
 *
 * NOTHING HERE THROWS. A prize that fails to pay must not take the hub down
 * with it — the tournament is still readable, and the next visit tries again
 * because the watermark did not move.
 */

/** How far back a returning player is caught up. Eight tournaments is most of
 *  a month at three days each; past that the coins are gone, which is the same
 *  bargain every other placement in this app makes. */
const MAX_CATCHUP = 8;

/**
 * The tournaments this player has not been paid for, oldest first.
 *
 * THE ONE RUNNING NOW IS IN THE LIST. It used to stop at the tournament before
 * it, on the reasoning that an unfinished tournament cannot be settled — which
 * is true of the CHAMPIONSHIP and of nothing else. Making the cut is decided at
 * the end of Round 1 and never changes after it, so a player who came through
 * and did not reach the final spent all of championship day owed ten thousand
 * coins that the app would not hand over until the next morning.
 *
 * Whether the running one is actually settleable is a per-player question and
 * belongs to settledForPlayer below. This only says which ids to consider.
 */
function unpaidSince(through, today) {
  const out = [];
  let id = tournamentIdFor(today);
  while (id && id > through && out.length < MAX_CATCHUP) {
    out.unshift(id);
    id = previousTournamentId(id);
  }
  return out;
}

/**
 * ── IS THIS TOURNAMENT FINISHED, AS FAR AS THIS PLAYER IS CONCERNED? ────────
 *
 * Once it is over, for everybody. Before that, on CHAMPIONSHIP DAY, for
 * anybody who can no longer be named winner or runner-up: the cut was decided
 * two days ago and the only thing still moving is the final, which they are
 * not in. Everything they are owed is already known, so they are paid now.
 *
 * THE WATERMARK IS WHY THIS HAS TO BE ALL-OR-NOTHING. There is one mark per
 * player, and advancing it says "this tournament is done with me" — so paying
 * a finalist their cut prize early would move the mark past the championship
 * they are about to win. A player is either owed nothing further, or they wait.
 *
 * That also makes championship day the EARLIEST a cut prize can possibly be
 * paid under one mark. Round 2 day is too early: everyone who made the cut can
 * still win, and everyone who did not is owed nothing anyway, so settling then
 * would pay precisely nobody.
 *
 * WHO IS STILL IN CONTENTION is deliberately wider than "the two finalists".
 * resultFor falls back to the last round anybody played, so if Round 2 went
 * unplayed the championship is decided on Round 1 and its leaders win it
 * without ever being finalists. Both sources are unioned rather than reasoned
 * about, because getting this wrong pays somebody their consolation prize and
 * then locks them out of the two hundred and fifty thousand.
 */
function settledForPlayer(uid, id, today, r2, result) {
  if (today >= endsOn(id)) return true;
  if (roundOn(today, id) !== 3) return false;
  const open = new Set(qualifiersFrom(2, r2).map(q => q.uid));
  if (result.winner?.uid) open.add(result.winner.uid);
  if (result.runnerUp?.uid) open.add(result.runnerUp.uid);
  return !open.has(uid);
}

export async function settleTournamentPrizes(uid, today = todayStr()) {
  if (!uid || isGuest()) return null;
  /**
   * Declared out here so the catch can still hand back what DID land.
   *
   * A catch-up walks several tournaments and pays each in its own write, so a
   * failure half way through leaves the earlier ones paid — and returning null
   * from the catch threw those away, which is the app being unable to mention
   * coins it has already credited. The watermark advanced for them too, so no
   * later visit puts it right.
   */
  /**
   * `ids` NAMES WHAT WAS PAID, and it is not bookkeeping — it is what stops
   * the popup announcing the same ten thousand coins over and over. The recap
   * on GamesPage remembers the ids it has shown and refuses a repeat; without
   * a name on the prize it has nothing to compare. See SEEN_KEY there.
   */
  const earned = { wins: 0, seconds: 0, cuts: 0, thirds: 0, coins: 0, ids: [] };
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    const through = snap.exists() ? String(snap.data().tourPlacementsThrough || '') : '';
    const pending = unpaidSince(through, today);
    if (!pending.length) return null;

    // What the watermark on the document actually says, as this goes along.
    let writtenThrough = through;
    // THE DAILY PLACEMENT LEDGER, carried along the same way and for the same
    // reason. This loop can write SEVERAL times in one visit, and the rule
    // wants `plNet` to land on exactly the prior net plus what this write
    // pays — so a second write computed from the snapshot read at the top
    // would report a total that is already stale by one prize, and be refused.
    // See placementLedger.js for what the ceiling is holding back.
    let ledger = placementLedgerFields(snap.exists() ? snap.data() : null, 0);
    // The newest tournament this visit actually finished with. NOT
    // pending[last] any more: the running one may still owe this player a
    // championship, and the mark must never move past a prize.
    let settledThrough = null;

    for (const id of pending) {
      const [r1, r2, final] = await Promise.all([1, 2, 3].map(r => fetchRound(id, r)));
      const result = resultFor({ r1, r2, final });
      // Oldest first, and everything older than the running tournament is
      // over — so this can only ever stop on the last one. Written as a break
      // rather than a filter so that stays true if the schedule changes.
      if (!settledForPlayer(uid, id, today, r2, result)) break;
      settledThrough = id;
      const owed = prizeForPlayer(uid, result);
      if (owed > 0) {
        ledger = placementLedgerFields(ledger, owed);
        await updateDoc(userRef, {
          coins: increment(owed),
          tourPlacementsThrough: id,
          ...ledger,
        });
        const won = result.winner?.uid === uid;
        const second = !won && result.runnerUp?.uid === uid;
        const cut = (result.cutMade || []).some(p => p.uid === uid);
        if (won) earned.wins += 1;
        else if (second) earned.seconds += 1;
        if (cut) earned.cuts += 1;
        earned.coins += owed;
        earned.ids.push(id);
        writtenThrough = id;
        // Every faucet in this app is logged, and this is one — see
        // coinLogCoverage, which fails the build for a file that moves coins
        // without saying so.
        logCoins({
          uid,
          source: 'placement',
          amount: owed,
          detail: `Golf Tournament ${id} — ${[
            won && 'won it', second && 'runner-up', cut && 'made the cut',
          ].filter(Boolean).join(' + ')}`,
        });
      }
    }

    /**
     * The tail that owed nothing.
     *
     * Every tournament this player did not place in leaves the watermark where
     * it was, so without this they are read again on every visit forever. One
     * write with no coins in it moves the mark past the lot.
     *
     * Up to `settledThrough`, not to the newest id considered — a tournament
     * that broke out of the loop above still owes this player something.
     */
    if (settledThrough && writtenThrough !== settledThrough) {
      // Nothing is paid here, and the ledger fields still have to be written:
      // the rule checks them on every branch that carries a watermark, so
      // leaving them off turns a harmless no-op into a refusal — and a refused
      // write here means the tail is read again on every visit, forever.
      await updateDoc(userRef, {
        coins: increment(0),
        tourPlacementsThrough: settledThrough,
        ...placementLedgerFields(ledger, 0),
      });
    }

    return earned.coins > 0 ? earned : null;
  } catch (e) {
    console.error('tournament prize settle failed:', e);
    // Whatever was credited before it broke, so the player is still told.
    return earned.coins > 0 ? earned : null;
  }
}
