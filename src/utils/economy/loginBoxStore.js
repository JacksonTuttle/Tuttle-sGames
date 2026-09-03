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
import { doc, getDoc, updateDoc, increment, serverTimestamp } from 'firebase/firestore';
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
/**
 * A per-device latch on the day already credited.
 *
 * ── WHY A BELT AS WELL AS BRACES ────────────────────────────────────────────
 *
 * Five rounds have gone into this and every one of them fixed something real
 * without stopping the report. The document says the day is already counted;
 * the deployed bytes check that first; the count still climbs on a log-out and
 * log-in inside one minute.
 *
 * So this does not depend on being right about why. It is the flattest possible
 * statement of what was asked for - "if you log on 100+ times in one day it
 * should only count as 1" - written where nothing can be stale: this device
 * remembers the day it last credited, and refuses to try again on that day.
 *
 * It is NOT a security control. localStorage is the player's own, a different
 * browser has its own copy, and clearing site data clears it. That is fine,
 * because it is the third guard and not the only one - the calendar day on the
 * document and the server's cooldown are still there underneath. What this adds
 * is that the loop cannot even be entered on the device where it is happening.
 */
const LATCH = (uid) => `tg.loginDay.${uid}`;

const latchedToday = (uid, todayKey) => {
  try { return localStorage.getItem(LATCH(uid)) === todayKey; }
  catch { return false; }   // private mode - fall through to the real checks
};

const latchToday = (uid, todayKey) => {
  try { localStorage.setItem(LATCH(uid), todayKey); } catch { /* private mode */ }
};

/**
 * Why the last credit decision went the way it did.
 *
 * Read by the admin state panel. Five rounds were spent guessing at a decision
 * nobody could see; this makes the next report one line long.
 */
export let lastCreditReason = 'not run';

export async function creditLoginDay(uid, data) {
  lastCreditReason = 'started';
  if (!uid || isGuest()) { lastCreditReason = 'guest'; return false; }
  // ── THE CALENDAR DAY COMES FIRST, AND THE SERVER AGREES NOW ───────────────
  //
  // "If you log on 100+ times a day in one day, it should only count as 1."
  //
  // The rule's 20-hour cooldown is the server's approximation of that, and for
  // an ordinary player it is exact enough — 20 hours after any morning is the
  // next day. It used to do nothing at all for the OWNER, because
  // `allow write: if isAdminEmail()` on users/{uid} answered the write before
  // any validator ran; that is why five rounds of fixes landed here in the
  // client and none of them ended it. The bypass now carves out any write
  // touching `lifeDayAt`, so the cooldown binds every account including the
  // owner's — see firestore.rules.
  //
  // These checks stay, and are advice rather than control: they stop the app
  // firing a write the rules would refuse, which would otherwise land in the
  // error log on every app open. The day is pinned against the actual Central
  // date because the rule can only measure a GAP, not a calendar.
  const todayKey = todayDateStr();
  // The device latch first: it needs no network and no document, so if today is
  // already credited here nothing else has to be right.
  if (latchedToday(uid, todayKey)) { lastCreditReason = `latched ${todayKey}`; return false; }
  // A cheap pass on the snapshot we were handed. When it already says today,
  // nothing further is needed and no read happens.
  if (dayAlreadyCounted(data, todayKey)) {
    latchToday(uid, todayKey);
    lastCreditReason = `snapshot says ${todayKey}`;
    return false;
  }

  // ── AND THEN THE AUTHORITATIVE ONE, READ FRESH ────────────────────────────
  //
  // The snapshot this function is given comes from the card's listener, taken
  // when the component mounted. Four rounds of "the counter went up again" were
  // spent on the assumption that it is current. It is not: a phone showed
  // `lifeDayKey` already set to today in its own debug panel while the count
  // went 20 -> 22 in the same minute, on the build that carries this guard.
  // Every link in the deployed bundle checked out — the alias for
  // dayAlreadyCounted, the alias for todayDateStr, the order of the checks —
  // which leaves only the DATA being behind at the moment the decision is made.
  //
  // So the decision is no longer made from a snapshot at all. One extra read
  // per app open was the thing being avoided here; it is a bad trade against a
  // reward counter that has now been wrong four times over. `getDoc` goes to
  // the server while online, so this sees what the rules will see.
  const ref = doc(db, 'users', uid);
  let fresh = data;
  try {
    const snap = await getDoc(ref);
    fresh = snap.exists() ? snap.data() : {};
  } catch {
    // Offline. Fall back to the snapshot we were given rather than crediting
    // blind — it is the same data the cheap check above already passed.
  }
  if (dayAlreadyCounted(fresh, todayKey)) {
    latchToday(uid, todayKey);
    lastCreditReason = `document says ${todayKey}`;
    return false;
  }

  const at = fresh?.lifeDayAt?.toMillis?.() ?? (fresh?.lifeDayAt ? +new Date(fresh.lifeDayAt) : null);
  // `lifeDays` is passed so a stamp that is merely IN FLIGHT is not mistaken
  // for a player who has never been credited — see dayIsDue. Without it,
  // logging off and on repeatedly fired a credit every time; the server refused
  // them all, but the local cache showed each one landing first.
  if (!dayIsDue(at, Date.now(), fresh?.lifeDays)) {
    lastCreditReason = `cooldown, last at ${at}`;
    return false;
  }
  await updateDoc(ref, {
    lifeDays: increment(1),
    // The day this counted for. Read back next time to answer "already today?"
    // exactly, rather than inferring it from a rolling window.
    lifeDayKey: todayKey,
    // serverTimestamp, not a local one: the rule requires the stamp to EQUAL
    // request.time, so a client-chosen value is not merely discouraged here,
    // it is refused. See isValidLoginDay.
    lifeDayAt: serverTimestamp(),
  });
  latchToday(uid, todayKey);
  lastCreditReason = `credited ${todayKey} (was key ${fresh?.lifeDayKey ?? 'none'}, at ${at})`;
  return true;
}

/**
 * Correct a lifetime day count that is too high. ADMIN REPAIR, ONE DIRECTION.
 *
 * ── WHAT LEFT A WRONG NUMBER BEHIND ─────────────────────────────────────────
 *
 * `users/{uid}` CARRIED `allow write: if isAdminEmail()`, an unconditional
 * bypass taken before any validator ran. So while the 20-hour cooldown was the
 * only thing standing between an app open and a credited day, seven opens in an
 * afternoon really were seven days on the OWNER's account and really did pay a
 * Mythic box. Every other player was bound by the cooldown the whole time,
 * which is why exactly one account is wrong.
 *
 * The hole is closed - the bypass carves out any write touching `lifeDayAt`, so
 * the cooldown binds the owner too - but that does not un-count what already
 * happened, and nothing else in the app can write `lifeDays` to a chosen
 * value.
 *
 * ── WHY IT CANNOT RAISE THE COUNT ───────────────────────────────────────────
 *
 * A box is coins. `lifeDays` minus the ladder's watermark is what decides how
 * many are owed, so a field that could be typed UPWARDS is a coin faucet with a
 * text box in front of it - one fat-fingered zero on 22 would bank 200 days and
 * hand over twenty-eight Mythic boxes. Refusing anything that is not strictly
 * lower removes that entire class, and costs nothing: a correction of an
 * over-count is a reduction by definition.
 *
 * ── AND WHY THE WATERMARKS ARE LEFT ALONE ───────────────────────────────────
 *
 * Deliberately, and it is the whole reason this is safe to do at all. Boxes
 * already paid stay paid: `mythicDaysThrough` at 14 against a corrected count of
 * 15 leaves `banked` at 1, so the next Mythic is six real days away. Dragging
 * the watermark down to match would re-open boxes that have already been opened
 * - which is the same faucet, taking the scenic route.
 */
export async function correctLoginDays(uid, days, current) {
  if (!uid || isGuest()) return false;
  const now = Math.max(0, Math.floor(Number(current) || 0));
  const next = Math.floor(Number(days));
  if (!Number.isFinite(next) || next < 0 || next >= now) return false;
  await updateDoc(doc(db, 'users', uid), { lifeDays: next });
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
