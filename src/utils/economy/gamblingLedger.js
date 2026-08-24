/**
 * gamblingLedger.js — the daily ceiling on what the casino games can pay out.
 *
 * WHY THIS EXISTS
 * Craps, Roulette and Slots each settle a whole round as one net coin delta,
 * because replaying their payout tables inside a security rule isn't
 * practical. For a long time the rule bounded that delta against the player's
 * own balance: "a win can't exceed N times what you're holding". That bounds
 * ONE write and nothing else — every win raises the balance, so the next
 * allowed win is larger again. At the Slots multiplier it compounded from 100
 * coins past a billion in three writes, one per second.
 *
 * A daily ceiling cannot be compounded past. However many writes are sent, and
 * however fast, the day's total gain stops at DAILY_GAMBLING_CAP.
 *
 * WHAT MAKES IT HOLD
 * The day is `gambDay`, and the rule computes it from `request.time` — server
 * time, which no client can set. A ledger whose reset the writer chooses is
 * not a ledger, so the write must name today's day number and no other. It is
 * UTC rather than Central on purpose: this is an abuse bound, not a daily
 * bonus, so it does not have to agree with the player's midnight — it only has
 * to advance exactly once every 24 hours.
 *
 * `gambNet` is the running NET, so losses pull it back down. An honest session
 * that wins and loses in turn hovers near zero and never approaches the cap;
 * only a stream of pure gains climbs toward it.
 */
import { doc, getDoc, updateDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '../../firebase';

/** Mirrors dailyGamblingCap() in firestore.rules. 40x the whole rest of the
 *  game's daily earn cap — no honest session comes near it. */
export const DAILY_GAMBLING_CAP = 1000000;

/**
 * The UTC day as one number, exactly as gambDay() computes it in
 * firestore.rules. These two must agree to the digit: if they drift, every
 * casino settlement is refused and the games silently stop paying.
 *
 * Firestore's timestamp.month() is 1-based; JavaScript's getUTCMonth() is not,
 * which is the whole reason for the +1 and for the test that pins it.
 */
export function gambDayNumber(now = new Date()) {
  return now.getUTCFullYear() * 10000 + (now.getUTCMonth() + 1) * 100 + now.getUTCDate();
}

/**
 * Settle one round: the net coin delta, the game's own rate-limit stamp, and
 * the day's ledger, in a single write.
 *
 * The read first is only to learn whether the ledger is already open for
 * today. On a new day the net is written absolutely (it starts at this
 * delta); within a day it is incremented, which keeps concurrent settlements
 * from clobbering each other. The one retry covers the narrow case where the
 * day turned over — or another write landed — between the read and the write;
 * without it, that spin's payout would simply be lost.
 */
export async function settleGamblingRound(uid, delta, atField) {
  if (!uid || !delta) return;
  const ref = doc(db, 'users', uid);

  const attempt = async () => {
    const today = gambDayNumber();
    let sameDay = false;
    try {
      const snap = await getDoc(ref);
      sameDay = snap.exists() && snap.data().gambDay === today;
    } catch { /* unread — treat as a fresh day and write the net absolutely */ }
    await updateDoc(ref, {
      coins: increment(delta),
      [atField]: serverTimestamp(),
      gambDay: today,
      gambNet: sameDay ? increment(delta) : delta,
    });
  };

  try {
    await attempt();
  } catch {
    try { await attempt(); } catch { /* best-effort — the round just isn't recorded */ }
  }
}
