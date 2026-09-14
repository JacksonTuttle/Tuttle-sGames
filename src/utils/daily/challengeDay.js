/**
 * challengeDay.js — the two things EVERY client needs to build today's three.
 *
 * ── WHY THIS IS NOT IN challengeAdmin.js ─────────────────────────────────────
 *
 * It was. fetchChallengeEdits and resolveDayChallenges are read by the home
 * page for every player, and they lived beside seven admin-only writers
 * (retier, backlog, reset, pin). DailyChallenges imported the two it needed
 * and the bundler shipped the whole file in the FIRST LOAD, on every phone,
 * for a panel only one account can open. The perf budget caught it the day
 * the coin mark went in: 0.1kB over, and this module was the 9.7kB sitting
 * in the entry chunk that had no business there. See CLAUDE.md, "know what
 * a change costs a phone".
 *
 * challengeAdmin.js re-exports these so the admin panel and the tests keep
 * one import path; the home page imports from here directly, which is what
 * keeps the admin code out of its chunk.
 *
 * The collections: challengeConfig/retier is one map doc (a doc per retier
 * would be a collection read on every Games-page load and could half-arrive,
 * and a client seeing half the edits would compute a different day from
 * everyone else); challengeBacklog/{id} holds admin-authored challenges;
 * challengeConfig/reset carries the reset nonce; challengeDays/{date} is the
 * pinned day. Writes are admin-only in firestore.rules; reads are not.
 */
import { doc, getDoc, setDoc, collection, getDocs, serverTimestamp } from 'firebase/firestore';
import { db } from '../../firebase';
import { CHALLENGE_TIER_IDS, isMetric, challengeById, dailyChallenges } from './challenges';

export const RETIER_DOC = ['challengeConfig', 'retier'];
export const RESET_DOC = ['challengeConfig', 'reset'];
export const dayDoc = (date) => doc(db, 'challengeDays', date);

/**
 * Everything needed to build the day: admin-authored extras and difficulty
 * moves. Falls back to "no edits" on any failure — a challenge page that
 * shows the stock rotation is far better than one that shows nothing.
 */
export async function fetchChallengeEdits() {
  const empty = { extra: [], retier: {}, reroll: '', rerollDate: '' };
  try {
    const [retierSnap, backlogSnap, resetSnap] = await Promise.all([
      getDoc(doc(db, ...RETIER_DOC)),
      getDocs(collection(db, 'challengeBacklog')),
      getDoc(doc(db, ...RESET_DOC)),
    ]);
    const retier = {};
    const raw = retierSnap.exists() ? retierSnap.data() : {};
    for (const [id, tier] of Object.entries(raw)) {
      if (CHALLENGE_TIER_IDS.includes(tier)) retier[id] = tier;
    }
    // A malformed backlog entry is dropped rather than allowed to poison the
    // rotation: challengePool would filter it anyway, but a challenge with no
    // text would render as an empty row, which reads as a bug.
    const extra = backlogSnap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(c => isMetric(c.metric) && c.target > 0 && c.text && CHALLENGE_TIER_IDS.includes(c.tier));
    const reset = resetSnap.exists() ? resetSnap.data() : {};
    return { extra, retier, reroll: reset.nonce || '', rerollDate: reset.date || '' };
  } catch {
    return empty;
  }
}

/** The three ids pinned for a date, or null if nobody has opened the app yet. */
export async function fetchPinnedDay(date) {
  try {
    const snap = await getDoc(dayDoc(date));
    return snap.exists() ? snap.data() : null;
  } catch {
    return null;   // unreadable — the caller computes instead
  }
}

/**
 * Today's three, pinned. Reads the day if it exists; otherwise computes it
 * from the current catalogue and pins it for everyone else.
 *
 * Falls back to the computed set whenever the pin can't be used — missing,
 * unreadable, or naming a challenge the catalogue no longer has. A day that
 * renders the stock rotation is far better than one that renders nothing.
 */
export async function resolveDayChallenges(date, edits = {}) {
  const pinned = await fetchPinnedDay(date);
  if (pinned) {
    const picks = Object.fromEntries(
      CHALLENGE_TIER_IDS.map(tier => [tier, challengeById(pinned[tier], edits)]));
    // Every one has to resolve. A partial day would show two challenges and a
    // gap, which reads as a bug rather than as a missing pin.
    if (CHALLENGE_TIER_IDS.every(tier => picks[tier])) return picks;
  }

  const computed = dailyChallenges(date, edits);
  try {
    await setDoc(dayDoc(date), {
      ...Object.fromEntries(CHALLENGE_TIER_IDS.map(t => [t, computed[t]?.id || ''])),
      pinnedAt: serverTimestamp(),
    });
  } catch { /* somebody else pinned it first, or we can't write — either way
                the computed set is what this client shows */ }
  return computed;
}
