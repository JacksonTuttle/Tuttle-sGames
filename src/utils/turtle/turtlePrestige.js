/**
 * turtlePrestige.js — collecting a prestige milestone bonus.
 *
 * ── WHY IT IS ITS OWN FILE ──────────────────────────────────────────────────
 *
 * The same reason the lockpick and the rank tables are: turtle.js sits on a
 * line ceiling, and a block that can stand alone should. This one can — it
 * needs the ladder's arithmetic and a Firestore write, and nothing else in the
 * game needs it. Re-exported from turtle.js, so no call site moved.
 *
 * ── WHAT IT IS GUARDING ─────────────────────────────────────────────────────
 *
 * 25,000,000 coins at prestige 100, rising to 250,000,000 at 500 — the biggest
 * payouts in the app by a distance, and the security argument for letting a
 * browser ask for them at all is in docs/firestore-rules-notes.md ("the
 * prestige milestone bonuses"). The short version: the prize is decided by a
 * number on a document the rules already govern one increment at a time, so
 * unlike the slots jackpot there is nothing here a forger can assert.
 */
import { doc, updateDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '../../firebase';
import { isGuest } from '../social/guest';
import { logCoins } from '../economy/coinLog';
import { prestigeLevel, nextPrestigeBonus } from './turtleRanks';

/**
 * Collect a milestone bonus the turtle has earned, if there is one owing.
 *
 * ── WHY THIS IS A SEPARATE WRITE AND NOT PART OF prestigeTurtle ─────────────
 *
 * Because it has to be claimable LATER. The rules bound it with a WATERMARK
 * rather than a rate, so a claim that never landed — a phone that lost signal
 * on the hundredth prestige — is still owed and still payable on the next
 * visit. Folding it into the prestige write would have made the payment
 * conditional on being online at one particular second, and the thing a player
 * would report is "I hit 100 and got nothing".
 *
 * Returns the amount paid, or 0 when nothing was owing. NEVER THROWS: it is
 * called from a mount effect and an unguarded rejection on a payout path is
 * how the slots jackpot used to go missing.
 */
export async function claimPrestigeBonus(uid, turtle, paidThrough = 0) {
  if (!uid || isGuest()) return 0;
  const owed = nextPrestigeBonus(prestigeLevel(turtle), paidThrough);
  if (!owed) return 0;
  try {
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(owed.coins),
      ttBonusThrough: owed.level,
      ttBonusAt: serverTimestamp(),
    });
  } catch {
    // Refused, or offline. The watermark has not moved, so the milestone is
    // still owed and the next visit tries again — which is the whole reason
    // the bound is a watermark rather than a rate.
    return 0;
  }
  // AFTER the write, like every other payout here: the log is a record of
  // coins that MOVED, and the coin tracker rebuilds balances from it.
  logCoins({
    uid,
    source: 'turtlePrestigeBonus',
    amount: owed.coins,
    detail: `${turtle?.name || 'The turtle'} reached prestige ${owed.level}`,
  });
  return owed.coins;
}
