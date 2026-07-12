/**
 * coins.js — the app-wide play-money currency (no real value), stored as
 * `coins` / `lastBonusDate` on each user's `users/{uid}` Firestore doc.
 *
 * Every day at midnight Central Time a fresh +100 bonus unlocks (same clock
 * as the Daily Golf course rollover). Coins are spent in Blackjack today and
 * any future games that want a wager.
 */
import { doc, getDoc, getDocs, onSnapshot, setDoc, serverTimestamp, collection, query, limit, runTransaction } from 'firebase/firestore';
import { db } from '../firebase';

export const STARTING_COINS = 100;
export const DAILY_BONUS_AMOUNT = 100;

/** Today's date string (YYYY-MM-DD) in Central Time — bonus resets at midnight CT. */
export function bonusDateStr() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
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

/** Streams `{ coins, lastBonusDate }`, defaulting coins to STARTING_COINS.
 *
 *  Errors do NOT report fake data and do NOT kill the stream: a Firestore
 *  listener error is terminal, and the classic trigger is attaching right
 *  after login before the auth token is ready — which used to leave the
 *  whole session showing 100 coins ("logging back in reset my coins") and
 *  popping the daily-bonus modal for people who'd claimed. On error this
 *  now just re-attaches after a short delay, keeping whatever data was last
 *  reported. */
export function listenUserCoins(uid, callback) {
  if (!uid) { callback({ coins: STARTING_COINS, lastBonusDate: null }); return () => {}; }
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
          coins: typeof data.coins === 'number' ? data.coins : STARTING_COINS,
          lastBonusDate: data.lastBonusDate || null,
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

/** Seconds until the next midnight in Central Time (when the bonus resets). */
export function secondsUntilNextBonus() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', hour12: false,
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date());
  const get = t => Number(parts.find(p => p.type === t)?.value ?? 0);
  const elapsed = (get('hour') % 24) * 3600 + get('minute') * 60 + get('second');
  return 86400 - elapsed;
}

/**
 * Claims today's +100 coin bonus if it hasn't been claimed since midnight CT.
 * Returns `{ claimed: boolean, coins }`. Throws on write failure (rules
 * rejection / network) so callers can surface an error instead of silently
 * doing nothing.
 */
export async function claimDailyBonus(uid, _retried = false) {
  if (!uid) return { claimed: false, coins: STARTING_COINS };
  const ref = doc(db, 'users', uid);
  // A transaction closes the read-then-write gap: Firestore re-runs this if the
  // doc changed since the read, so simultaneous calls can't all see the same
  // stale lastBonusDate and all pass the claim check (the security rules also
  // enforce the exact +100/date-advance shape server-side as the real backstop).
  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    // No profile doc yet: a claim write here would be a CREATE with
    // coins=200, which the security rules reject (creates must start at
    // exactly 100 coins). Create the plain starting doc first, then retry
    // the claim as a normal update.
    if (!snap.exists()) {
      tx.set(ref, { coins: STARTING_COINS });
      return { claimed: false, coins: STARTING_COINS, needsRetry: true };
    }
    const data = snap.data();
    const current = typeof data.coins === 'number' ? data.coins : STARTING_COINS;

    if (!canClaimDailyBonus(data.lastBonusDate)) {
      return { claimed: false, coins: current };
    }

    const coins = current + DAILY_BONUS_AMOUNT;
    tx.set(ref, {
      coins,
      lastBonusDate: bonusDateStr(),
      lastDailyBonusAt: serverTimestamp(),
    }, { merge: true });
    return { claimed: true, coins };
  });
  if (result.needsRetry && !_retried) return claimDailyBonus(uid, true);
  return result;
}

// ── ADMIN TOOLS ───────────────────────────────────────────────────────────────
// (Writes to other users' docs require the admin-update clause in the rules.)

/** Admin: list users for the coin-management panel (sorted by name). */
export async function adminListUsers(max = 100) {
  const snap = await getDocs(query(collection(db, 'users'), limit(max)));
  return snap.docs
    .map(d => ({ uid: d.id, ...d.data() }))
    .sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
}

/** Admin: grant (or deduct) coins on any user's balance, clamped at 0. */
export async function adminGrantCoins(uid, amount) {
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  const current = snap.exists() && typeof snap.data().coins === 'number' ? snap.data().coins : STARTING_COINS;
  const coins = Math.max(0, current + amount);
  await setDoc(ref, { coins }, { merge: true });
  return coins;
}

/** Admin: reset a user's daily bonus so they can claim again right now. */
export async function adminResetBonus(uid) {
  await setDoc(doc(db, 'users', uid), { lastBonusDate: null }, { merge: true });
}

/** Admin: reset a user's coin balance back to the starting amount (100). */
export async function adminResetCoins(uid) {
  await setDoc(doc(db, 'users', uid), { coins: STARTING_COINS }, { merge: true });
  return STARTING_COINS;
}

/** Adds (or subtracts, with a negative amount) coins, clamped at 0. */
export async function adjustUserCoins(uid, delta) {
  if (!uid || !delta) return;
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  const current = snap.exists() && typeof snap.data().coins === 'number' ? snap.data().coins : STARTING_COINS;
  const coins = Math.max(0, current + delta);
  await setDoc(ref, { coins }, { merge: true });
}
