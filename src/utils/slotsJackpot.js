/**
 * slotsJackpot.js — the shared, ever-growing progressive Jackpot pot for
 * Tuttle Slot Time. One global doc (slotsJackpot/state) everyone reads and
 * (lazily) grows, mirroring the "whoever opens the app first catches it up"
 * pattern used for daily placement settlements — no Cloud Function needed.
 *
 * Mini/Minor/Major are flat, fixed amounts (see JACKPOT_TIER_AMOUNTS in
 * gameLogic.js) settled straight onto the winner's coins. The top Jackpot
 * tier pays the LIVE pot amount and resets it back to the base, both in the
 * same batched write — see settleSlotsJackpotWin below.
 */
import { doc, getDoc, setDoc, updateDoc, writeBatch, increment, serverTimestamp, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { todayDateStr } from './dailyGolf';
import { logCoins } from './coinLog';

export const JACKPOT_BASE = 1000000;
// Every step has to be a whole multiple of 25,000 — the security rule insists,
// and a rate that is not would be refused every single day, silently, leaving
// the pot frozen for ever.
export const JACKPOT_GROWTH_PER_DAY = 150000;
export const JACKPOT_CAP = 25000000;

const JACKPOT_DOC = () => doc(db, 'slotsJackpot', 'state');

// Per-win-tier stat field on users/{uid} — bumped by settleSlotsJackpotWin.
const TIER_STAT_FIELD = { mini: 'slotsMiniWins', minor: 'slotsMinorWins', major: 'slotsMajorWins', jackpot: 'slotsGrandWins' };

/** Live subscription to the current pot amount (defaults to the base if the
 *  doc hasn't been seeded yet — growSlotsJackpotIfNeeded() creates it). */
export function listenSlotsJackpot(callback) {
  return onSnapshot(JACKPOT_DOC(),
    snap => callback(snap.exists() ? (snap.data().amount ?? JACKPOT_BASE) : JACKPOT_BASE),
    () => callback(JACKPOT_BASE));
}

/** One-shot fetch of the current pot amount — used right before resolving a
 *  Jackpot-tier win, so the payout matches what's actually live. */
export async function fetchSlotsJackpot() {
  try {
    const snap = await getDoc(JACKPOT_DOC());
    return snap.exists() ? (snap.data().amount ?? JACKPOT_BASE) : JACKPOT_BASE;
  } catch { return JACKPOT_BASE; }
}

/** Lazily catches the pot up by however many days it missed since it last
 *  grew (capped at JACKPOT_CAP), same "no-op unless behind" shape as the
 *  daily placement settlements. Called once when the Slots screen mounts —
 *  cheap and safe to call repeatedly since it's a no-op once caught up. */
export async function growSlotsJackpotIfNeeded() {
  const today = todayDateStr();
  try {
    const snap = await getDoc(JACKPOT_DOC());
    if (!snap.exists()) {
      await setDoc(JACKPOT_DOC(), { amount: JACKPOT_BASE, lastGrowthDate: today });
      return;
    }
    const data = snap.data();
    const amount = data.amount ?? JACKPOT_BASE;

    // A POT LEFT BELOW THE BASE IS LIFTED TO IT AT ONCE.
    //
    // Raising JACKPOT_BASE does nothing to a pot that is already live: the
    // growth below only ever adds to whatever is stored, so a pot sitting at
    // 450,000 when the base became a million would have crept up to it over
    // several days and the new floor would have been a fiction until it got
    // there. This is the only case that ignores the date, and it can: the rule
    // permits setting the pot to exactly the base at any time (it is how the
    // reset after a win works), so no admin and no rule change is needed, and
    // the first player to open Slots fixes it for everybody.
    if (amount < JACKPOT_BASE) {
      await updateDoc(JACKPOT_DOC(), { amount: JACKPOT_BASE, lastGrowthDate: today });
      return;
    }

    const lastDate = data.lastGrowthDate || today;
    if (lastDate >= today) return; // already caught up today
    const daysBehind = Math.max(1, Math.round(
      (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${lastDate}T00:00:00Z`)) / 86400000));
    const nextAmount = Math.min(JACKPOT_CAP, amount + JACKPOT_GROWTH_PER_DAY * daysBehind);
    // Already at the cap — nothing to write (next call recomputes the same
    // no-op harmlessly; the amount-must-increase rule wouldn't allow a
    // lastGrowthDate-only bump anyway).
    if (nextAmount === amount) return;
    await updateDoc(JACKPOT_DOC(), { amount: nextAmount, lastGrowthDate: today });
  } catch { /* best-effort — next player to open Slots will catch it up */ }
}

/** Settles a Mini/Minor/Major/Jackpot win: credits the coins, stamps the
 *  rate-limit timestamp, bumps that tier's win counter — and for a Jackpot
 *  win specifically, resets the shared pot back to the base in the same
 *  batch. `amount` must be the exact value resolveJackpotTier() returned
 *  (the live pot amount for 'jackpot', the flat tier amount otherwise). */
export async function settleSlotsJackpotWin(uid, tier, amount) {
  if (!uid || !tier || !amount) return;
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid), {
    coins: increment(amount),
    slotsJackpotWonAt: serverTimestamp(),
    [TIER_STAT_FIELD[tier]]: increment(1),
  });
  if (tier === 'jackpot') {
    batch.set(JACKPOT_DOC(), { amount: JACKPOT_BASE, lastGrowthDate: todayDateStr() });
  }
  await batch.commit();
  // Its own source rather than folded into Slots: the pot is credited by this
  // batch and never touches the daily gambling ledger, so counting it as a
  // Slots line would make every jackpot winner look like a discrepancy.
  logCoins({ uid, source: 'jackpot', amount, detail: `${tier} jackpot` });
}
