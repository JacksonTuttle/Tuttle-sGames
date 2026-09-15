/**
 * bonusResume.js — a bonus you walked out of is waiting when you come back.
 *
 * "If someone were to leave during a bonus or coin bonus, it automatically
 * ends it and they don't get the full outcome. If they come back it should
 * return to where it left off."
 *
 * A free-spins round and a coin-bonus pick-em both run on timers inside the
 * slots screen, and leaving the screen clears the timers: the round froze
 * with its spins unplayed and its total unsettled, and the pick-em vanished
 * with its prizes unpicked. The stake had already left. So the screen keeps
 * a snapshot of the round here, per account, on the device: written when a
 * round opens, after every spin that lands, when a pick-em opens and when
 * it closes; cleared when the round settles. On mount, a snapshot for this
 * account is picked up where it was.
 *
 * A ROUND WHOSE SETTLEMENT WAS REFUSED IS KEPT. The first version cleared the
 * snapshot the moment the settlement was sent, before knowing whether it
 * landed - so a payout refused by the daily ledger, or by the one-second
 * spacing when a tier settled in the same breath, lost the whole round with
 * nothing but a banner to show for it. Now the snapshot is cleared only once
 * the write is known to have landed; a refused round is finished again on
 * the next visit, when the ledger may have room. The same write, under the
 * same bounds, until it is accepted once.
 *
 * WHAT A SNAPSHOT IS NOT. It is not a second payout: the round settles once,
 * at its end, from the session it holds, exactly as an uninterrupted round
 * does - and that settlement is bounded by the rules on users/{uid} like any
 * other. A player who edits the snapshot's `accrued` is editing a number the
 * clamp (MAX_WIN_MULT x bet) and the daily ledger already cap; the free spin
 * that was in the air when they left is re-rolled, not replayed, because its
 * outcome was never shown to them. Per device on purpose: users/{uid} has no
 * rule budget for a field like this.
 */

/** One key PER ACCOUNT. A single shared key was reviewed and found to let
 *  a second account on the same phone overwrite the first's unfinished
 *  round the moment it opened a bonus of its own. */
const KEY = 'slotsBonusResume';
const keyFor = (uid) => `${KEY}:${uid}`;
/** A snapshot older than this is abandoned, not resumed: the bet and the
 *  bonus economy may both have moved on. */
const MAX_AGE_MS = 7 * 24 * 3600 * 1000;

/** The session fields that survive a mount. `resume` and `lastSpin` are the
 *  live round's own and are rebuilt. */
const SESSION_KEYS = ['bet', 'owed', 'stake', 'staked', 'accrued', 'jackpotWon', 'carried', 'played', 'total'];

export function sessionSnapshot(session) {
  const out = {};
  for (const k of SESSION_KEYS) if (session[k] !== undefined) out[k] = session[k];
  return out;
}

function read(uid) {
  try {
    const raw = localStorage.getItem(keyFor(uid));
    return raw ? JSON.parse(raw) : null;
  } catch {
    // private mode or disabled storage: nothing to resume, nothing to save
    return null;
  }
}

/**
 * @param uid   whose round
 * @param snap  { kind: 'freeSpins', session, pending } | { kind: 'pickEm', pending }
 *              `pending` is the open pick-em's { prizes, bet, lineWin, cost,
 *              owed, staked, thenFreeSpins, inFreeSpins } or null.
 */
export function saveBonus(uid, snap) {
  if (!uid || !snap) return;
  try {
    localStorage.setItem(keyFor(uid), JSON.stringify({ v: 1, uid, savedAt: Date.now(), ...snap }));
  } catch {
    // see read
  }
}

export function clearBonus(uid) {
  if (!uid) return;
  try { localStorage.removeItem(keyFor(uid)); } catch { /* see read */ }
}

/** The snapshot for this account, or null. Another account's, or a stale
 *  one, is dropped rather than resumed. */
export function loadBonus(uid) {
  if (!uid) return null;
  const snap = read(uid);
  if (!snap || snap.v !== 1 || snap.uid !== uid) return null;
  if (typeof snap.savedAt !== 'number' || Date.now() - snap.savedAt > MAX_AGE_MS) { clearBonus(uid); return null; }
  if (snap.kind === 'freeSpins' && snap.session && typeof snap.session.bet === 'number') return snap;
  if (snap.kind === 'pickEm' && snap.pending && Array.isArray(snap.pending.prizes)) return snap;
  return null;
}
