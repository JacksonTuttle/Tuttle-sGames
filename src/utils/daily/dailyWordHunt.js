/**
 * dailyWordHunt.js — Firestore helpers for Word Hunt's daily board. Mirrors
 * utils/dailyRacer.js: one official attempt per day, points leaderboard,
 * daily top-3 placement coins settled through a watermark field.
 *
 * Collections:
 *   dailyWordHuntScores/{date}_{uid} — { date, uid, name, *     points, words, foundWords, completedAt }. The foundWords list is
 *     only ever DISPLAYED to viewers who have finished that day's hunt
 *     themselves (client-gated in WordHuntLeaderboard) — a determined
 *     player could read the raw collection early, accepted like the
 *     app's other client-trust trade-offs.
 */
import { collection, doc, setDoc, getDoc, getDocs, deleteDoc, writeBatch, query, where, orderBy, limit, onSnapshot, updateDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '../../firebase';
import { todayDateStr, PLACEMENT_COINS, commitPlacements } from '../golf/dailyGolf';
import { sameRulesDay } from '../dayKey';
import { FUN_DAILY_COIN_CAP, ROUND_COIN_CAP, funCoinsForRound } from '../../pages/games/wordHunt/utils/gameLogic';
import { isGuest } from '../social/guest';
import { logCoins } from '../economy/coinLog';

export { todayDateStr };

/**
 * Pays out a finished DAILY BOARD round at 1 coin per POINTS_PER_COIN points.
 *
 * Same shape as settleGolfHoleCoins — a plain increment plus a
 * server-timestamped rate-limit field, because that timestamp is the only
 * part of the write a client cannot forge. The rule bounds the amount and
 * requires the field to advance, so the size of the payout is capped and its
 * frequency is too; the points themselves are self-reported, like every
 * other score in this app.
 *
 * No daily cap here, unlike the for-fun path: the daily board is one round a
 * day by construction, so there's nothing to farm.
 *
 * Guests are refused here rather than at the call site as well: they hold no
 * balance by design, and `coins` is a protected field their session cannot
 * write anyway.
 */
export async function awardRoundCoins(uid, coins) {
  if (!uid || !(coins > 0) || isGuest()) return { paid: 0, status: 'none' };
  try {
    // ONE ROUND'S WORTH A DAY, and the rule now says so too. The daily board
    // was once a day by construction in the client only; the sweep found the
    // cooldown was its whole bound. The total is keyed on the last award's
    // server stamp, like every other daily ledger - see sameRulesDay.
    const snap = await getDoc(doc(db, 'users', uid));
    const data = snap.exists() ? snap.data() : {};
    const earnedToday = sameRulesDay(data.whFunLastAwardAt)
      && typeof data.whEarnedToday === 'number' ? data.whEarnedToday : 0;
    const paid = Math.min(coins, Math.max(0, ROUND_COIN_CAP - earnedToday));
    if (paid <= 0) return { paid: 0, status: 'capped' };
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(paid),
      // Field name predates the daily board paying too — it's storage, never
      // shown, and renaming it would mean a rules deploy for nothing.
      whFunLastAwardAt: serverTimestamp(),
      whEarnedToday: earnedToday + paid,
    });
    logCoins({ uid, source: 'wordHunt', amount: paid, detail: 'Daily board' });
    return { paid, status: 'paid' };
  } catch {
    // Still best-effort — a missed payout must never cost the round — but the
    // caller is told, because showing a coin figure the balance never
    // received is worse than showing none.
    return { paid: 0, status: 'refused' };
  }
}

/** How much of today's Play for Fun allowance this player has already taken.
 *  A stored total from an earlier day counts as nothing — the allowance is
 *  per Central day, on the same clock as everything else here. */
export async function fetchFunEarnedToday(uid) {
  if (!uid || isGuest()) return FUN_DAILY_COIN_CAP;   // nothing left to give
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    const data = snap.exists() ? snap.data() : {};
    // The day of the last award's server stamp, as the rule counts it - not
    // the whFunDate string, which was the writer's to choose. See sameRulesDay.
    if (!sameRulesDay(data.whFunLastAwardAt)) return 0;
    return typeof data.whFunEarnedToday === 'number' ? data.whFunEarnedToday : 0;
  } catch {
    // Unknown rather than zero: paying out on a failed read would hand back
    // the full allowance every round to anyone whose reads keep failing.
    return FUN_DAILY_COIN_CAP;
  }
}

/**
 * Pays out a PLAY FOR FUN round, trimmed by what's left of today's allowance.
 *
 * Play for Fun is unlimited by design, which makes it the one payout in the
 * app that isn't bounded by anything a player has to wait for. The running
 * daily total is what bounds it, and it's carried in the write itself:
 * `whFunEarnedToday` must land on exactly the old total plus this payout, and
 * must not exceed the cap, so the rule can check the sum rather than trusting
 * the client to have stopped.
 *
 * Read-then-write here, matching every other coin helper. Two tabs finishing
 * a round at the same instant will race and one write loses — which is the
 * safe direction, since the loser is a payout that didn't happen rather than
 * one that happened twice.
 *
 * Returns what was actually paid, so the results screen can say "that's
 * today's lot" rather than silently showing a smaller number than the round
 * was worth.
 *
 * ── A FRIENDS ROUND IS A FOR-FUN ROUND, TO THE LEDGER ───────────────────────
 *
 * A Word Hunt room paid nothing for its first months, because a room is six
 * people tapping Play again back to back and any per-round payout there is a
 * faucet whose rate is set by how fast a family can tap. The owner asked for
 * it to pay (2026-09-17), and the honest bound was already built: the
 * for-fun daily allowance. So a friends round goes through THIS function,
 * with the same write, the same fields and the same 5,000-a-day cap, shared
 * with Play for Fun - and therefore needs no new clause on users/{uid},
 * which sits at Firestore's 1000-expression budget. `friends` changes only
 * the coin-log source, so the tracker can tell the two apart.
 */
export async function awardFunRoundCoins(uid, points, { friends = false } = {}) {
  if (!uid || isGuest()) return { paid: 0, earnedToday: FUN_DAILY_COIN_CAP, status: 'none' };
  const earnedToday = await fetchFunEarnedToday(uid);
  const paid = funCoinsForRound(points, earnedToday);
  // Nothing to pay is not the same as a payout that was refused, and the two
  // need different sentences on the results screen — "that's today's limit"
  // told to somebody who is nowhere near the limit is just a second wrong
  // answer on top of the missing coins.
  if (paid <= 0) {
    return {
      paid: 0,
      earnedToday,
      status: earnedToday >= FUN_DAILY_COIN_CAP ? 'capped' : 'none',
    };
  }
  try {
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(paid),
      whFunLastAwardAt: serverTimestamp(),
      whFunDate: todayDateStr(),
      whFunEarnedToday: earnedToday + paid,
    });
    logCoins({
      uid, source: friends ? 'wordHuntFriends' : 'wordHuntFun', amount: paid,
      detail: friends ? 'Friends round' : 'For-fun round',
    });
    return { paid, earnedToday: earnedToday + paid, status: 'paid' };
  } catch {
    return { paid: 0, earnedToday, status: 'refused' };   // best-effort, as above
  }
}

/** Today's official result for this player, or null if not played yet. */
export async function fetchTodayWordHuntScore(uid) {
  try {
    if (!uid) return null;
    const snap = await getDoc(doc(db, 'dailyWordHuntScores', `${todayDateStr()}_${uid}`));
    return snap.exists() ? snap.data() : null;
  } catch { return null; }
}

/**
 * ── NO PHOTO IS COPIED ONTO A SCORE ROW ─────────────────────────────────────
 *
 * A profile picture is a data URI living on users/{uid}.photoURL, moderated by
 * a Cloud Function and refused to clients by protectedUserFields(). These score
 * documents are written by ordinary players under ordinary rules, so copying
 * the picture in put an UNMODERATED image next to a name on a leaderboard: a
 * hand-crafted write could carry any picture at all, without the moderated
 * field ever being touched.
 *
 * The screens render <PlayerAvatar uid=…/> and look the photo up themselves —
 * avatarSource.test.jsx fails if one ever goes back to rendering a handed-in
 * one — so the copy was doing nothing but keeping that hole open and adding
 * tens of kilobytes to a row that is otherwise a few hundred bytes.
 *
 * `name` is still written, and is still read as a fallback when a profile has
 * not loaded. It is a few bytes and it is not an image.
 */
export async function submitDailyWordHuntScore({ uid, name, points, words, foundWords = [] }) {
  const dateStr = todayDateStr();
  await setDoc(doc(db, 'dailyWordHuntScores', `${dateStr}_${uid}`), {
    date: dateStr, uid, name,
    points,
    words,
    foundWords,
    completedAt: Date.now(),
  });
}

/** Live leaderboard for a day, best points first. */
export function listenWordHuntLeaderboard(dateStr, callback) {
  const q = query(
    collection(db, 'dailyWordHuntScores'),
    where('date', '==', dateStr),
    orderBy('points', 'desc'),
    limit(100)
  );
  return onSnapshot(q, snap => callback(snap.docs.map(d => d.data()), null), err => callback([], err));
}

// Catch-up settlement for past days' top-3 placements — same watermark
// design as settleDailyRacerPlacements (see dailyRacer.js), with the
// rank comparison inverted for points (higher = better). Idempotent: the
// wordHuntPlacementsThrough watermark only ever advances, and the
// Firestore rule (isValidWordHuntPlacementCatchup) enforces the exact
// coin payout for the placement deltas.
export async function settleDailyWordHuntPlacements(uid) {
  try {
    if (!uid) return null;
    const userRef = doc(db, 'users', uid);
    const uSnap = await getDoc(userRef);
    const data = uSnap.exists() ? uSnap.data() : {};
    const settledThrough = data.wordHuntPlacementsThrough ?? '';
    const today = todayDateStr();

    const mine = await getDocs(query(collection(db, 'dailyWordHuntScores'), where('uid', '==', uid)));
    const days = mine.docs.map(d => d.data().date)
      .filter(ds => ds && ds < today && ds > settledThrough)
      .sort()
      .slice(-14);   // bound the catch-up work
    if (!days.length) return null;

    const ranked = [];
    for (const ds of days) {
      const snap = await getDocs(query(
        collection(db, 'dailyWordHuntScores'),
        where('date', '==', ds), orderBy('points', 'desc'), limit(100)));
      const rows = snap.docs.map(d => d.data());
      const me = rows.find(r => r.uid === uid);
      if (!me || typeof me.points !== 'number') continue;
      // Ties share the better rank (two top scores = two wins)
      ranked.push({
        period: ds,
        rank: 1 + rows.filter(r => typeof r.points === 'number' && r.points > me.points).length,
      });
    }
    if (!ranked.length) return null;

    return await commitPlacements({
      uid, periods: ranked,
      throughField: 'wordHuntPlacementsThrough',
      fields: { wins: 'wordHuntWins', seconds: 'wordHuntRunnerUps', thirds: 'wordHuntThirds' },
      payouts: PLACEMENT_COINS,
    });
  } catch { return null; }
}

// ── ADMIN TOOLS ──────────────────────────────────────────────────────────────

/**
 * Admin: delete ONE player's official score for today so they can play again.
 *
 * The counterpart to resetDailyGolfScore, and it stops at exactly the same
 * place: the score document, and nothing else.
 *
 * WHAT IS DELIBERATELY LEFT ALONE is their fun-mode earnings for the day
 * (`whFunDate` / `whFunEarnedToday` on the user doc). That is not
 * progress, it is the clock a payout ceiling is measured against — the same
 * reasoning that keeps adminResetTurtle away from `ttAt`. Clearing it would
 * turn "let them replay the daily board" into "hand them a second day's worth
 * of fun-mode coins", which is a reward for being reset.
 *
 * Their placement counters and the `wordHuntPlacementsThrough` watermark are
 * left alone too. Today has not been settled yet — settlement only ever looks
 * at days that are over — so there is nothing there for today to undo.
 */
export async function resetDailyWordHuntScore(uid) {
  try {
    await deleteDoc(doc(db, 'dailyWordHuntScores', `${todayDateStr()}_${uid}`));
    return true;
  } catch { return false; }
}

/** Admin: wipe every score submitted today so the day can be replayed. */
export async function resetAllDailyWordHuntScores() {
  try {
    const dateStr = todayDateStr();
    const snap    = await getDocs(query(collection(db, 'dailyWordHuntScores'), where('date', '==', dateStr)));
    const batch   = writeBatch(db);
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    return true;
  } catch { return false; }
}

/** The board-seed override for a day: '' means the default date-derived
 *  board; anything else salts the seed (see getDailyBoard's nonce arg). */
export async function fetchBoardNonce(dateStr) {
  try {
    const snap = await getDoc(doc(db, 'dailyWordHuntBoards', dateStr));
    return snap.exists() ? (snap.data().nonce || '') : '';
  } catch { return ''; }
}

/** Admin: stamp a fresh nonce so everyone gets a brand-new board today.
 *  Callers should also reset today's scores — old scores were earned on
 *  the old board and wouldn't be comparable. */
export async function setBoardNonce(dateStr, nonce) {
  await setDoc(doc(db, 'dailyWordHuntBoards', dateStr), { nonce, changedAt: Date.now() });
}

// ── DICTIONARY ───────────────────────────────────────────────────────────────

let dictPromise = null;

/** Lazily fetches the 152k-word dictionary (public/wordhunt-dict.txt,
 *  lowercase, 3-12 letters) into a Set — cached for the session. */
export function loadDictionary() {
  if (!dictPromise) {
    dictPromise = fetch('/wordhunt-dict.txt')
      .then(r => {
        if (!r.ok) throw new Error(`dictionary fetch failed: ${r.status}`);
        return r.text();
      })
      .then(text => new Set(text.split('\n').map(w => w.trim()).filter(Boolean)))
      .catch(err => {
        dictPromise = null; // allow a retry on the next call
        throw err;
      });
  }
  return dictPromise;
}
