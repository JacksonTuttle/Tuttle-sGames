/**
 * funArcade.js — the trials, played for nothing, and the record of how many
 * you strung together.
 *
 * "Can we make it so that a user can play the mini games for fun? Like over
 * and over? And have like a leaderboard of most mini games won in a row, like
 * a forever record?"
 *
 * ── THE ONE RULE THAT MAKES ALL OF THIS SAFE: IT PAYS NOTHING ──────────────
 *
 * Not a coin, not a token, not a chest. That is not a limitation of the first
 * version, it is the whole design. The trials decide the biggest ordinary
 * payout in the game during a rescue, and the ONLY thing standing between a
 * player and that payout is that a rescue needs a capture first — hours of
 * waiting and an unlucky roll. A mode that let anybody play the same minigames
 * on demand FOR COINS would be that payout with the wait deleted, and no
 * ceiling in firestore.rules would know the difference between the two.
 *
 * So the arcade is worth exactly one thing: a number on a board. There is no
 * coin path in this file, `coinLogCoverage` has nothing to find, and none of
 * the ceilings move.
 *
 * ── THE BAND CLIMBS WITH THE STREAK, WHICH IS WHAT ENDS A RUN ──────────────
 *
 * A run that stayed at band 1 would end when somebody got bored rather than
 * when they got beaten, and "most in a row" would be a measure of patience.
 * Every third win moves the band up to a cap of 5 — the grand-road difficulty
 * — so by fifteen wins a player is on the hardest version of every trial in
 * the game and a run ends because it was actually hard.
 *
 * It is also what keeps the leaderboard's numbers small enough to believe.
 */
import {
  doc, setDoc, getDoc, collection, query, orderBy, limit, getDocs, serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { TRIALS } from './escapeTrials';

/** Wins per step up the bands, and the hardest it gets. */
export const FUN_STEP = 3;
export const FUN_MAX_BAND = 5;

/** How hard the NEXT trial should be, given how many are already won. */
export const funBand = (streak) =>
  Math.min(FUN_MAX_BAND, 1 + Math.floor(Math.max(0, streak) / FUN_STEP));

/**
 * The most a run may ever be recorded as.
 *
 * A sanity ceiling rather than a balance number: nothing here is payable, so
 * what this bounds is how silly a forged row on the shared board can look. At
 * band 5 from the fifteenth win onwards, five hundred in a row is already far
 * past anything a person will do — so an honest run is never refused by it,
 * and a scripted one cannot put a number on the family's board that makes the
 * board pointless to read.
 */
export const FUN_MAX_STREAK = 500;

/**
 * Which trial to deal next.
 *
 * Never harder than the band, and never the one just played — a run that
 * offered Odd one out four times running reads as broken even though it is
 * only unlucky. `rand` is injectable, the same shape as every other roll here.
 */
export function pickFunTrial(streak, rand = Math.random, lastId = null) {
  const band = funBand(streak);
  const eligible = TRIALS.filter(t => t.hardness <= band);
  // The band-1 case: only a handful qualify, and excluding the last one could
  // empty the pool. Falling back to the full eligible list is better than
  // dealing nothing at all.
  const pool = eligible.filter(t => t.id !== lastId);
  const from = pool.length ? pool : eligible;
  return from[Math.floor(rand() * from.length)] || from[0];
}

/** Where one player's record lives. Its own collection on purpose: users/{uid}
 *  is at Firestore's 1000-expression rule budget and a new branch there can
 *  break an unrelated one, so nothing about a for-fun mode belongs in it. */
const boardRef = (uid) => doc(db, 'funStreaks', uid);

/**
 * Record a finished run, if it beat this player's own record.
 *
 * ── WHY THIS WRITES ONE MORE THAN THE STORED BEST, NOT THE RUN'S LENGTH ────
 *
 * The rule allows `best` to rise by exactly ONE per write. That is the whole
 * bound: a leaderboard is self-reported — the client is what decides whether a
 * trial was won — so nothing can stop a determined player claiming a win they
 * did not get. What CAN be stopped is claiming a thousand of them in one
 * write. A record of N therefore costs N round trips, each with the server's
 * own stamp on it.
 *
 * So a run of 12 against a stored best of 9 walks 10, 11, 12 rather than
 * jumping. Three writes, and they only happen at the END of a run, so an
 * ordinary session writes nothing at all until somebody beats themselves.
 *
 * WHAT IS DELIBERATELY NOT HERE: a cooldown between those writes. It is the
 * obvious second bound and it would refuse honest play — Odd one out and Slip
 * past him have no ready beat and can be answered in a few hundred
 * milliseconds, so a fast player on a good run genuinely does finish trials
 * faster than any interval worth writing down. This repo has shipped that
 * mistake twice (a 122ms catch window, a six-hour wait nobody could clear),
 * and a bound that refuses real players to inconvenience a forger who wins
 * nothing is not worth it.
 *
 * Returns the new record, or null when the run did not beat it.
 */
export async function recordFunStreak(uid, streak) {
  if (!uid || !Number.isFinite(streak) || streak <= 0) return null;
  const target = Math.min(FUN_MAX_STREAK, Math.floor(streak));
  let best = 0;
  try {
    const snap = await getDoc(boardRef(uid));
    best = snap.exists() ? Number(snap.data().best) || 0 : 0;
  } catch {
    // A read that failed is not a reason to lose somebody's run. Starting from
    // zero costs at most a few refused writes, which the loop below survives.
    best = 0;
  }
  if (target <= best) return null;
  for (let n = best + 1; n <= target; n += 1) {
    try {
      // setDoc with merge rather than updateDoc: the first run a player ever
      // finishes has no document yet, and update on a missing doc throws.
      await setDoc(boardRef(uid), { best: n, at: serverTimestamp() }, { merge: true });
    } catch {
      // Refused or offline. Whatever landed before this stands, which is why
      // the walk is upwards — a partial record is a smaller true number rather
      // than a wrong one.
      return n - 1 > best ? n - 1 : null;
    }
  }
  return target;
}

/** This player's own record, for the line above the board. */
export async function myFunBest(uid) {
  if (!uid) return 0;
  try {
    const snap = await getDoc(boardRef(uid));
    return snap.exists() ? Number(snap.data().best) || 0 : 0;
  } catch { return 0; }
}

/** How many rows the board shows. */
export const FUN_BOARD_SIZE = 20;

/**
 * The board, best first.
 *
 * ONE `orderBy` AND NOTHING ELSE, which is what makes it deployable. This repo
 * ships rules but no indexes — there is no firestore.indexes.json — so a
 * composite index exists only if somebody built it by hand in the console. A
 * bare `orderBy` rides Firestore's automatic single-field index; adding any
 * `where` beside it would make this a board that renders empty in production
 * and green in every test. See the note in presenceAdmin.js, which is the same
 * shape for the same reason.
 *
 * Returns uids and numbers only. The NAME and the photo are looked up from
 * `users/{uid}` by the screen, never stored here — a player writes their own
 * row, so a name kept in it would be a name they chose for a public list, and
 * this app has already had the worst version of that bug once.
 */
export async function fetchFunBoard(max = FUN_BOARD_SIZE) {
  try {
    const snap = await getDocs(query(
      collection(db, 'funStreaks'), orderBy('best', 'desc'), limit(max),
    ));
    return snap.docs
      .map(d => ({ uid: d.id, best: Number(d.data().best) || 0 }))
      .filter(r => r.best > 0);
  } catch {
    // An empty board is a readable screen; a thrown error is a blank one.
    return [];
  }
}

/**
 * The names for a board, read from `users/{uid}`.
 *
 * SEPARATE FROM THE ROW ON PURPOSE. A player writes their own funStreaks
 * document, so a name stored in it would be a name they chose for a list
 * everybody reads — which is how somebody once posted in room chat under
 * another player's name and face, the most player-harmful bug this app has
 * had. `users/{uid}` is readable by anyone signed in and writable only by its
 * owner through clauses that bound what a display name may be, so it is the
 * one place a name on a shared screen may come from.
 *
 * One read per row on a board of twenty, and only when the tab is opened.
 */
export async function fetchBoardNames(uids = []) {
  const out = {};
  await Promise.all([...new Set(uids)].map(async (id) => {
    try {
      const snap = await getDoc(doc(db, 'users', id));
      if (snap.exists()) out[id] = snap.data().displayName || 'A keeper';
    } catch { /* a missing name is 'A keeper', not a broken board */ }
  }));
  return out;
}
