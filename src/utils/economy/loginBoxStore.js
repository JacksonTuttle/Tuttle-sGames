/**
 * loginBoxStore.js — the two writes the thank-you ladders make.
 *
 * loginBoxes.js decides everything; this file only turns a decision into a
 * document write. Kept apart so the arithmetic can be tested without a
 * database, which is where the interesting failures are.
 *
 * ── NEITHER WRITE TOUCHES COINS ─────────────────────────────────────────────
 *
 * Deliberately. The reward is a box, and the box is opened through the shop's
 * existing free-open path, which is already bounded by isValidFreeBoxOpen. So
 * there is no faucet here to log — the coins appear, if they appear at all,
 * when the box is opened, and openLootBox already calls logCoins for that.
 */
import { doc, updateDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '../../firebase';
import { isGuest } from '../social/guest';
import { todayDateStr } from '../dayKey';
import { dayIsDue, dayAlreadyCounted, nextLoginBoxClaim } from './loginBoxes';

/**
 * Credit today, if today is due.
 *
 * Returns true if a day was written. Takes the user document rather than
 * reading one, because every caller is already holding a live snapshot of it —
 * an extra read here would be one per app open, per player, for ever.
 *
 * ── WHY THE CLIENT'S CLOCK IS ALLOWED TO DECIDE WHETHER TO TRY ──────────────
 *
 * It isn't deciding anything. A phone with its clock wound forward will send
 * the write; the rule measures request.time against the last stamp and refuses
 * it. All this does is avoid sending a write that would certainly be refused,
 * which is a bandwidth question and not a security one.
 */
export async function creditLoginDay(uid, data) {
  if (!uid || isGuest()) return false;
  // ── THE CALENDAR DAY COMES FIRST, AND IT BINDS THE ADMIN TOO ──────────────
  //
  // "If you log on 100+ times a day in one day, it should only count as 1."
  //
  // The rule's 20-hour cooldown is the server's approximation of that, and for
  // an ordinary player it is exact enough — 20 hours after any morning is the
  // next day. It did nothing at all for the OWNER: users/{uid} carries
  // `allow update: if isAdminEmail()`, an unconditional bypass taken before any
  // validator runs, so seven opens really were seven days and really did pay a
  // Mythic box. An ordinary player was on 1 day after three opens the whole
  // time, which is why this only ever happened to one account.
  //
  // So the day is pinned here, against the actual Central date, where it binds
  // everybody the same.
  const todayKey = todayDateStr();
  if (dayAlreadyCounted(data, todayKey)) return false;
  const at = data?.lifeDayAt?.toMillis?.() ?? (data?.lifeDayAt ? +new Date(data.lifeDayAt) : null);
  // `lifeDays` is passed so a stamp that is merely IN FLIGHT is not mistaken
  // for a player who has never been credited — see dayIsDue. Without it,
  // logging off and on repeatedly fired a credit every time; the server refused
  // them all, but the local cache showed each one landing first.
  if (!dayIsDue(at, Date.now(), data?.lifeDays)) return false;
  await updateDoc(doc(db, 'users', uid), {
    lifeDays: increment(1),
    // The day this counted for. Read back next time to answer "already today?"
    // exactly, rather than inferring it from a rolling window.
    lifeDayKey: todayKey,
    // serverTimestamp, not a local one: the rule requires the stamp to EQUAL
    // request.time, so a client-chosen value is not merely discouraged here,
    // it is refused. See isValidLoginDay.
    lifeDayAt: serverTimestamp(),
  });
  return true;
}

/**
 * Claim the next box that is owed, if one is.
 *
 * Returns the ladder that was paid, or null. One box per call on purpose: the
 * rule bounds a claim to exactly one, and a player owed three should watch
 * three boxes land rather than have two appear silently.
 *
 * The watermark is written as an ABSOLUTE value rather than increment(), because
 * the rule checks `now == was + every` against the document it read — and a
 * player who is owed two boxes and taps twice quickly would, with increments,
 * send two writes that both pass while `lifeDays - was` was only ever checked
 * against the older copy. Writing the value computed from the snapshot means the
 * second write carries the stale number and is refused, which is the outcome we
 * want: it re-reads and tries again with the right one.
 */
export async function claimLoginBox(uid, data) {
  if (!uid || isGuest()) return null;
  const next = nextLoginBoxClaim(data);
  if (!next) return null;
  const was = Math.max(0, Math.floor(Number(data?.[next.through]) || 0));
  await updateDoc(doc(db, 'users', uid), {
    [next.through]: was + next.every,
    [`freeBoxes.${next.boxId}`]: increment(1),
  });
  return next;
}
