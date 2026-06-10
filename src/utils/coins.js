/**
 * coins.js — Tracks each user's Blackjack chip balance and daily coin bonus,
 * stored as `coins` / `lastDailyBonusAt` on their existing `users/{uid}`
 * Firestore doc (alongside `winStreak` — see winStreak.js).
 */
import { doc, getDoc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';

export const STARTING_COINS = 100;
export const DAILY_BONUS_AMOUNT = 100;
export const BONUS_INTERVAL_MS = 24 * 60 * 60 * 1000;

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

/** Streams `{ coins, lastDailyBonusAt }`, defaulting coins to STARTING_COINS. */
export function listenUserCoins(uid, callback) {
  if (!uid) { callback({ coins: STARTING_COINS, lastDailyBonusAt: null }); return () => {}; }
  return onSnapshot(
    doc(db, 'users', uid),
    snap => {
      const data = snap.exists() ? snap.data() : {};
      callback({
        coins: typeof data.coins === 'number' ? data.coins : STARTING_COINS,
        lastDailyBonusAt: data.lastDailyBonusAt || null,
      });
    },
    () => callback({ coins: STARTING_COINS, lastDailyBonusAt: null })
  );
}

/** Timestamp (ms) when the next daily bonus becomes available. */
export function nextBonusAt(lastDailyBonusAt) {
  if (!lastDailyBonusAt) return 0;
  const last = lastDailyBonusAt.toMillis ? lastDailyBonusAt.toMillis() : lastDailyBonusAt;
  return last + BONUS_INTERVAL_MS;
}

export function canClaimDailyBonus(lastDailyBonusAt) {
  return Date.now() >= nextBonusAt(lastDailyBonusAt);
}

/**
 * Claims the daily +100 coin bonus if the 24h cooldown has elapsed.
 * Returns `{ claimed: boolean, coins }`.
 */
export async function claimDailyBonus(uid) {
  if (!uid) return { claimed: false, coins: STARTING_COINS };
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  const data = snap.exists() ? snap.data() : {};
  const current = typeof data.coins === 'number' ? data.coins : STARTING_COINS;

  if (!canClaimDailyBonus(data.lastDailyBonusAt)) {
    return { claimed: false, coins: current };
  }

  const coins = current + DAILY_BONUS_AMOUNT;
  await setDoc(ref, { coins, lastDailyBonusAt: serverTimestamp() }, { merge: true });
  return { claimed: true, coins };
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
