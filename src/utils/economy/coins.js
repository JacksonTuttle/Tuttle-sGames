/**
 * coins.js — the app-wide play-money currency (no real value), stored as
 * `coins` / `lastBonusDate` on each user's `users/{uid}` Firestore doc.
 *
 * Every day at midnight Central Time a fresh bonus unlocks (same clock as the
 * Daily Golf course rollover), and it DOUBLES for every day of the streak up
 * to a cap. Coins are spent in the wagering games, the shop and the loot
 * boxes.
 */
import { doc, deleteField, getDoc, getDocs, onSnapshot, setDoc, serverTimestamp, collection, query, limit, runTransaction } from 'firebase/firestore';
import { db } from '../../firebase';
import { isGuest } from '../social/guest';
import { logCoins, AUDIT_SOURCE } from './coinLog';
import { todayDateStr, secondsUntilNextDay } from '../dayKey';

export const STARTING_COINS = 100;
export const DAILY_BONUS_AMOUNT = 100;

/**
 * The streak bonus DOUBLES each consecutive day: 100, 200, 400, 800, 1,600,
 * 3,200, 6,400, 12,800 — then flat at the cap.
 *
 * Doubling is the whole point. A linear streak pays 100 more for turning up
 * on day 30 than on day 29, which is no reason at all to keep a streak alive;
 * doubling means the day you'd skip is always worth more than every day
 * you've already banked put together. Missing a day resets you to 100, and
 * that's the sting that brings people back.
 *
 * It also has to stop, or day 30 pays 5 billion. The cap is what turns the
 * curve into a ceiling you climb to inside nine days and then hold.
 */
export const DAILY_BONUS_CAP = 25000;

/** Day 9 (100 · 2^8 = 25,600) is the first that would clear the cap. */
export const DAILY_BONUS_MAX_STREAK_DAY = 9;

/** What a claim on day `streak` of a run pays. */
export function bonusForStreak(streak) {
  if (!(streak > 0)) return 0;
  return Math.min(DAILY_BONUS_AMOUNT * 2 ** (streak - 1), DAILY_BONUS_CAP);
}

/**
 * Today's date string (YYYY-MM-DD) — the bonus resets on the app's day.
 *
 * The NAME is kept because ~96 call sites use it and it says what it is for
 * here; the definition is dayKey.js's, so the bonus cannot roll over at a
 * different instant from every other daily reset in the game. It used to carry
 * its own copy of the expression, which is precisely how that could happen.
 */
export const bonusDateStr = todayDateStr;

/** Yesterday's date string in Central Time — computed from bonusDateStr's own
 *  date parts in UTC so DST can't shift it (same trick as thisWeekStr). */
export function bonusYesterdayStr() {
  const [y, m, d] = bonusDateStr().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

/** Streak-scaled bonus: claiming on the day right after your last claim
 *  extends the streak (+1), any gap resets it to 1 — so the payout is
 *  bonusForStreak of that (100, 200, 400, 800, ... to the cap). */
export function nextBonusStreak(lastBonusDate, bonusStreak) {
  return lastBonusDate === bonusYesterdayStr() ? (bonusStreak || 0) + 1 : 1;
}
export function nextBonusAmount(lastBonusDate, bonusStreak) {
  return bonusForStreak(nextBonusStreak(lastBonusDate, bonusStreak));
}

/**
 * How many days in a row the player has shown up — the "Daily Streak".
 *
 * `bonusStreak` on its own is only correct immediately after a claim: it
 * keeps its old value until the next claim rewrites it, so a player who
 * vanished for a week would still read as a 6-day streak. This resolves it
 * against today's date instead:
 *   claimed today      → the stored streak, live
 *   claimed yesterday  → the stored streak, still alive (today's claim pending)
 *   anything older     → 0, the streak is broken
 *
 * The daily-bonus modal blocks the Games page until it's claimed, so
 * "claimed today" and "played today" are the same thing in practice.
 */
export function currentDailyStreak(lastBonusDate, bonusStreak) {
  if (!lastBonusDate) return 0;
  if (lastBonusDate === bonusDateStr()) return bonusStreak || 0;
  if (lastBonusDate === bonusYesterdayStr()) return bonusStreak || 0;
  return 0;
}

/** Reads (and lazily initializes) a user's coin balance. */
export async function getOrInitUserCoins(uid) {
  if (!uid) return STARTING_COINS;
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  if (snap.exists() && typeof snap.data().coins === 'number') {
    return snap.data().coins;
  }
  await setDoc(ref, { coins: STARTING_COINS }, { merge: true });
  return STARTING_COINS;
}

/** Streams the player's own user document, with the coin fields normalised.
 *
 *  IT REPORTS THE WHOLE DOCUMENT, and that is deliberate rather than lazy.
 *  It used to project down to three fields — coins, lastBonusDate,
 *  bonusStreak — and silently drop the rest, which is a trap: this is the only
 *  live view of the user document most screens have, so anything reading a
 *  fourth field off it got `undefined` with no error anywhere.
 *
 *  The hunt is what fell in. Its daily total lives in `tgEarnedToday`/`tgDate`,
 *  and the rule that guards a payout demands the client send the previous total
 *  plus what this write pays. Reading the previous total off this stream got 0
 *  for ever, so the first bank of the day was allowed and every one after it was
 *  refused — silently, since a failed bank cannot be acted on mid-fight. Players
 *  watched their earnings reset every fifteen seconds and never arrive.
 *
 *  Errors do NOT report fake data and do NOT kill the stream: a Firestore
 *  listener error is terminal, and the classic trigger is attaching right
 *  after login before the auth token is ready — which used to leave the
 *  whole session showing 100 coins ("logging back in reset my coins") and
 *  popping the daily-bonus modal for people who'd claimed. On error this
 *  now just re-attaches after a short delay, keeping whatever data was last
 *  reported. */
export function listenUserCoins(uid, callback) {
  if (!uid) { callback({ coins: STARTING_COINS, lastBonusDate: null, bonusStreak: 0 }); return () => {}; }
  let unsub = () => {};
  let retryTimer = null;
  let stopped = false;
  const attach = () => {
    if (stopped) return;
    unsub = onSnapshot(
      doc(db, 'users', uid),
      snap => {
        const data = snap.exists() ? snap.data() : {};
        callback({
          ...data,
          coins: typeof data.coins === 'number' ? data.coins : STARTING_COINS,
          lastBonusDate: data.lastBonusDate || null,
          bonusStreak: typeof data.bonusStreak === 'number' ? data.bonusStreak : 0,
        });
      },
      () => { retryTimer = setTimeout(attach, 1500); }
    );
  };
  attach();
  return () => { stopped = true; clearTimeout(retryTimer); unsub(); };
}

/** True when today's (midnight-CT) bonus hasn't been claimed yet. */
export function canClaimDailyBonus(lastBonusDate) {
  return lastBonusDate !== bonusDateStr();
}

/** Seconds until the bonus resets — the same boundary, asked from the other
 *  side, so it has to come from the same place. */
export const secondsUntilNextBonus = secondsUntilNextDay;

/**
 * Claims today's streak-scaled coin bonus if it hasn't been claimed since
 * midnight CT. Returns `{ claimed, amount, streak }`, or `{ claimed: false,
 * reason }` — and throws only on genuine failures, so callers can tell a
 * finished day apart from a broken one.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * THIS IS A TRANSACTION, AND IT HAS TO BE. It is the bug behind "my streak
 * went back to 1".
 * ─────────────────────────────────────────────────────────────────────────
 *
 * This used to be a plain `getDoc` followed by an `updateDoc`, with a comment
 * saying a transaction was unnecessary because the rules enforce idempotency.
 * The rules do — but idempotency was never the risk. The risk is that the
 * value being WRITTEN is computed from the value that was READ.
 *
 * `getDoc` is allowed to answer out of the local cache. On a phone that has
 * been shut in a pocket since yesterday — which is every phone this game is
 * played on — that cached document can still say `lastBonusDate: three days
 * ago, bonusStreak: 1`. The claim then computes "the streak is broken, start
 * again at 1", writes bonusStreak: 1, and the rules WAVE IT THROUGH: resetting
 * to 1 is always legal, and a 100-coin payout matches a day-1 streak exactly.
 *
 * Nothing errors. Nobody is told. A player on day fourteen taps Claim, gets
 * 100 coins instead of 25,000, and their streak is gone — and every check that
 * could have caught it agreed the write was valid, because on the numbers it
 * was. It was computed from the wrong document.
 *
 * A transaction reads the committed server document, and re-runs if it moved
 * under us. It also fails outright when offline rather than quietly serving a
 * stale copy, which is the correct behaviour here: refusing to claim is a
 * minute's annoyance, and claiming against a stale read costs two weeks.
 */
export async function claimDailyBonus(uid, _retried = false) {
  // Every early return says WHY. They used to all answer a bare
  // `{ claimed: false }`, and the caller could only dismiss the modal — so a
  // guest, and anyone whose bonus had already been taken on another device,
  // tapped Claim and watched nothing at all happen. "I couldn't claim my
  // daily coins" is what that looks like from the outside.
  if (!uid) return { claimed: false, reason: 'signed-out' };
  if (isGuest()) return { claimed: false, reason: 'guest' };   // no balance to pay into
  const ref = doc(db, 'users', uid);
  try {
    const out = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        const e = new Error('No profile document');
        e.code = 'not-found';
        throw e;
      }
      const data = snap.data() || {};
      const today = bonusDateStr();
      // ALREADY CLAIMED IS DECIDED HERE, on the committed document, rather
      // than inferred from a permission-denied further down. Those are not the
      // same thing: every other reason a write can be refused looked identical
      // to "you already claimed", so a genuine failure told the player their
      // bonus was taken care of and quietly cost them the day — and with it,
      // tomorrow's streak.
      if (data.lastBonusDate === today) return { claimed: false, reason: 'already' };
      const streak = nextBonusStreak(data.lastBonusDate || null, data.bonusStreak || 0);
      const amount = bonusForStreak(streak);
      /**
       * AN ABSOLUTE BALANCE, NOT AN INCREMENT, and this is the whole of a bug
       * that stopped a brand-new account claiming anything.
       *
       * `increment` treats a MISSING field as zero. The rule does not: it reads
       * `before.get('coins', 100)` and demands the balance land on exactly that
       * plus the payout. So on a profile that exists but has never had a
       * `coins` field, increment(100) commits 100 where the rule insists on
       * 200, and the claim is refused — which reaches the player as "couldn't
       * claim the bonus, check your connection", on a connection that is fine.
       *
       * A document like that is not exotic: syncDisplayName creates one on
       * every first app start, with a display name and nothing else. Whether a
       * new account hit this came down to which of the two writes went first.
       *
       * Safe inside a transaction, where increment's whole point does not
       * apply — the read is guaranteed current at commit, and Firestore re-runs
       * the whole block if it was not. It also makes the client's arithmetic
       * the SAME arithmetic the rule checks, defaulting the same way.
       */
      const have = typeof data.coins === 'number' ? data.coins : STARTING_COINS;
      tx.update(ref, {
        coins: have + amount,
        lastBonusDate: today,
        lastDailyBonusAt: serverTimestamp(),
        bonusStreak: streak,
      });
      return { claimed: true, amount, streak };
    });
    if (out.claimed) {
      logCoins({ uid, source: 'dailyBonus', amount: out.amount, detail: `Day ${out.streak} streak` });
    }
    return out;
  } catch (err) {
    // No profile doc yet: an update can't create one, and a claim-create
    // would violate the "new accounts start at exactly 100 coins" rule.
    // Create the plain starting doc, then retry the claim once.
    if (err?.code === 'not-found' && !_retried) {
      await setDoc(ref, { coins: STARTING_COINS }, { merge: true });
      return claimDailyBonus(uid, true);
    }
    // Everything else is a REAL failure and is thrown. It used to be swallowed
    // as "already claimed", which is what turned one bad tap into a broken
    // streak: the modal marked the day done, the write never landed, and the
    // next day's claim found a gap and started again at 1.
    throw err;
  }
}

// ── ADMIN TOOLS ───────────────────────────────────────────────────────────────
// (Writes to other users' docs require the admin-update clause in the rules.)

/**
 * A balance no amount of honest play explains, and therefore worth a look.
 *
 * Everything outside the casino is capped at 25,000 a day, and the casino is
 * now capped at a net 1,000,000 a day (see gamblingLedger.js). Reaching this
 * legitimately would take months of maxing both, every single day. It is not
 * proof of anything — it is the line above which a balance deserves an
 * explanation.
 */
export const IMPLAUSIBLE_BALANCE = 10000000;

/** Admin: list users for the coin-management panel. Sorted by name by
 *  default; by balance when you're hunting for the ones that don't add up,
 *  since a runaway balance is invisible in an alphabetical list. */
export async function adminListUsers(max = 100, sort = 'name') {
  const snap = await getDocs(query(collection(db, 'users'), limit(max)));
  const users = snap.docs.map(d => ({ uid: d.id, ...d.data() }));
  return sort === 'coins'
    ? users.sort((a, b) => (b.coins || 0) - (a.coins || 0))
    : users.sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
}

/** Admin: grant (or deduct) coins on any user's balance, clamped at 0. */
export async function adminGrantCoins(uid, amount) {
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  const current = snap.exists() && typeof snap.data().coins === 'number' ? snap.data().coins : STARTING_COINS;
  const coins = Math.max(0, current + amount);
  await setDoc(ref, { coins }, { merge: true });
  // Logged under the GRANTED player's name, not the admin's — the question
  // this answers is "where did their coins come from", and the answer is not
  // that they played for them. It is also the one faucet with no ceiling at
  // all, which is reason enough for it never to be invisible.
  logCoins({
    uid, name: snap.exists() ? snap.data().displayName : null,
    source: 'adminGrant', amount: coins - current, detail: 'Granted by an admin',
  });
  return coins;
}

/**
 * The most a streak can be set to by hand.
 *
 * Not an economy control — the payout flattens at the cap after nine days, so
 * day 40 and day 4,000 pay exactly the same. It is a typo control: an admin
 * fixing a streak on a phone is one fat finger away from writing 144 when they
 * meant 14, and a player being shown a four-figure streak they never earned is
 * a worse outcome than being told to type it again.
 */
export const MAX_ADMIN_STREAK = 3650;   // ten years of turning up

/**
 * Admin: put a player's daily streak back where it should be.
 *
 * WHAT MAKES THIS MORE THAN A FIELD WRITE: `bonusStreak` on its own is
 * meaningless. It is only alive relative to `lastBonusDate` — see
 * currentDailyStreak, which reports 0 for any streak whose last claim is older
 * than yesterday. Setting the number alone would leave the player looking at
 * the streak they asked for and claiming day 1 tomorrow regardless, which is
 * the bug this is here to repair, restored.
 *
 * So the date is set too, and which date depends on where they already are:
 *
 *   · ALREADY CLAIMED TODAY — the usual case, because the streak reset when
 *     they claimed. The date stays today, they read as day N now, and tomorrow
 *     pays day N+1. Today's claim is spent; see `shortfall` below.
 *
 *   · NOT CLAIMED TODAY — the date becomes yesterday, so the streak is alive
 *     and their claim today pays day N+1 at the right amount. That repairs the
 *     day rather than writing it off, which is why it is worth the branch.
 *
 * `day` of 0 clears the streak outright rather than being rejected, because
 * "this streak is not real, take it away" is a thing an admin needs as much as
 * the opposite.
 *
 * Returns what was written plus `shortfall`: the difference between what their
 * claim today SHOULD have paid at the restored streak and the 100 a reset
 * streak pays. Reported rather than paid, because paying it is a coin write and
 * coin writes belong in adminGrantCoins where they are logged as a grant. An
 * admin who cannot see the number will not think to make it good.
 */
export async function adminSetStreak(uid, day) {
  // null and '' are rejected rather than coerced. Number(null) is 0, which
  // would quietly turn a missing argument at the call site into "clear this
  // player's streak" — a destructive default reached by passing nothing.
  if (day === null || day === undefined || day === '') {
    throw new Error('Streak must be a whole number');
  }
  const n = Math.floor(Number(day));
  if (!Number.isFinite(n) || n < 0) throw new Error('Streak must be a whole number');
  if (n > MAX_ADMIN_STREAK) throw new Error(`Streak cannot be above ${MAX_ADMIN_STREAK}`);
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  const data = snap.exists() ? snap.data() : {};

  if (n === 0) {
    await setDoc(ref, { bonusStreak: 0, lastBonusDate: null }, { merge: true });
    return { day: 0, claimedToday: false, lastBonusDate: null, shortfall: 0 };
  }

  const claimedToday = data.lastBonusDate === bonusDateStr();
  const lastBonusDate = claimedToday ? bonusDateStr() : bonusYesterdayStr();
  await setDoc(ref, { bonusStreak: n, lastBonusDate }, { merge: true });

  // What today was worth at the restored streak, against what a reset one
  // pays. Only meaningful if today's claim is already spent — otherwise they
  // are about to be paid correctly and nothing was lost.
  const shortfall = claimedToday
    ? Math.max(0, bonusForStreak(n) - bonusForStreak(1))
    : 0;
  return { day: n, claimedToday, lastBonusDate, shortfall };
}

/**
 * Admin: take (or retake) a player's audit baseline — their balance right now,
 * and the moment it was taken.
 *
 * Everything the ledger checks is measured from here. Until a player has one
 * they are reported as UNAUDITED rather than clean, because their balance
 * predates the log and no number of lines could account for it. See
 * auditBalances().
 *
 * Retaking one is the honest way to close an investigation you have decided
 * about: it says "this balance is correct as of now, measure from here",
 * rather than pretending the gap was never there.
 */
export async function setAuditBaseline(uid) {
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  const coins = snap.exists() && typeof snap.data().coins === 'number' ? snap.data().coins : STARTING_COINS;
  await setDoc(ref, { auditBase: coins, auditAt: serverTimestamp() }, { merge: true });
  return coins;
}

/**
 * Admin: put a balance back to what the ledger says it should be.
 *
 * Three things happen together, and all three are needed:
 *   · the balance is set to `expected`
 *   · the baseline is retaken, so the audit measures from the corrected state
 *     instead of re-reporting the gap it just closed
 *   · a line is logged, under AUDIT_SOURCE, so the correction is visible
 *
 * That last one matters most. An admin quietly moving somebody's coins is
 * precisely what this page exists to surface, and it does not stop being that
 * when the admin is doing it for a good reason. The line is held out of the
 * EXPECTED balance — see AUDIT_SOURCE for why counting it would make the fix
 * a no-op — but it is never held out of the feed.
 */
export async function correctPlayerCoins(uid, expected) {
  const target = Math.max(0, Math.round(expected));
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  const current = snap.exists() && typeof snap.data().coins === 'number' ? snap.data().coins : STARTING_COINS;
  await setDoc(ref, {
    coins: target, auditBase: target, auditAt: serverTimestamp(),
  }, { merge: true });
  logCoins({
    uid, name: snap.exists() ? snap.data().displayName : null,
    source: AUDIT_SOURCE, amount: target - current,
    detail: `Corrected from ${current.toLocaleString()} by an admin`,
  });
  return target;
}

/** Admin: reset a user's daily bonus so they can claim again right now. */
export async function adminResetBonus(uid) {
  await setDoc(doc(db, 'users', uid), { lastBonusDate: null }, { merge: true });
}

/**
 * Admin: let somebody find the easter egg again.
 *
 * `eggFoundAt` is the entire bound on a ten-billion-coin payout — the
 * claimEasterEgg function reads it in a transaction and refuses a second
 * claim — so clearing it hands out another ten billion to whoever does the
 * taps next. That is what was asked for and it is worth being plain about; the
 * button calling this says so, and confirms.
 *
 * DELETED RATHER THAN BLANKED. The function tests the field for truthiness,
 * so `null` would work just as well — but the field is on
 * protectedUserFields(), which is a list of names a fresh document may not
 * carry, and leaving a tombstone behind on every reset player is state that
 * means nothing. The next claim writes it back.
 *
 * There is no coin line for this: no coins moved. The claim that follows logs
 * itself under `easterEgg`, from the server, and the Coin Tracker shows a
 * second ten billion against the same player — which is exactly the shape an
 * admin reading that page should be made to look at twice.
 */
export async function adminResetEasterEgg(uid) {
  await setDoc(doc(db, 'users', uid), { eggFoundAt: deleteField() }, { merge: true });
}

/** Admin: reset a user's coin balance back to the starting amount (100). */
export async function adminResetCoins(uid) {
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  const current = snap.exists() && typeof snap.data().coins === 'number' ? snap.data().coins : STARTING_COINS;
  await setDoc(ref, { coins: STARTING_COINS }, { merge: true });
  // Logged like a grant, because that is what it is: an admin moving somebody
  // else's balance. Usually a large negative, and a balance falling by a
  // million with no line against it would look exactly like the thing this
  // page exists to catch.
  logCoins({
    uid, name: snap.exists() ? snap.data().displayName : null,
    source: 'adminGrant', amount: STARTING_COINS - current, detail: 'Balance reset by an admin',
  });
  return STARTING_COINS;
}

/*
 * adjustUserCoins(uid, delta) was here and is deliberately gone.
 *
 * It was adminGrantCoins above with the logCoins call left off, and nothing in
 * the app called it — an exported, unlogged way to move any player's balance,
 * sitting one import away from anybody who wanted a quick way to add coins.
 * The rule in this repo is that every faucet says so; this was a faucet that
 * could not.
 *
 * It also could not be SEEN. coinLogCoverage's scanner matched `coins:` writes,
 * and this one wrote the object-shorthand `{ coins }`, so the one test whose
 * job is to catch an unaccounted-for faucet did not know it existed. That test
 * now attributes each write to the function containing it and understands the
 * shorthand — see its header.
 *
 * Anything that needs this behaviour should call adminGrantCoins, which does
 * the same arithmetic and puts it on the ledger.
 */
