/**
 * challengeAdmin.js — the admin edits that reshape the challenge catalogue.
 *
 * Two collections, both tiny and both read by every client:
 *
 *   challengeConfig/retier   — { [challengeId]: 'uncommon'|'rare'|'legendary' }
 *                              moves a built-in challenge to a different
 *                              difficulty, which also changes which box it
 *                              pays.
 *   challengeBacklog/{id}    — admin-authored challenges, same shape as the
 *                              built-in ones, folded into the pool.
 *
 * ONE DOC FOR THE RETIERS, NOT ONE PER CHALLENGE
 *
 * The rotation is derived from the pool, so every client needs the whole set
 * of edits before it can work out today's three. A doc per retier would mean
 * a collection read on every Games-page load; a single map doc is one read
 * and cannot half-arrive, which matters — a client seeing half the edits
 * would compute a different day's challenges from everyone else.
 *
 * WRITES ARE ADMIN-ONLY, READS ARE NOT
 *
 * Everyone reads these (they define the day), and only an admin writes them.
 * That split lives in firestore.rules; there's nothing secret here.
 */
import { doc, getDoc, setDoc, collection, getDocs, deleteDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { BASE_CHALLENGES, CHALLENGE_TIER_IDS, isMetric } from './challenges';
import { todayDateStr } from './dailyGolf';

const RETIER_DOC = ['challengeConfig', 'retier'];
const RESET_DOC = ['challengeConfig', 'reset'];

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

/** Admin: move a challenge to a different difficulty (and so a different box). */
export async function setChallengeTier(challengeId, tier) {
  if (!CHALLENGE_TIER_IDS.includes(tier)) throw new Error('Unknown difficulty');
  await setDoc(doc(db, ...RETIER_DOC), { [challengeId]: tier }, { merge: true });
}

/** Admin: put a challenge back on its original difficulty. */
export async function clearChallengeTier(challengeId, currentRetier = {}) {
  const next = { ...currentRetier };
  delete next[challengeId];
  // Rewritten whole rather than merged: a merge cannot remove a key, and
  // deleteField would need importing for one caller.
  await setDoc(doc(db, ...RETIER_DOC), next);
}

/** Admin: add a challenge to the backlog. It joins the rotation immediately. */
export async function addBacklogChallenge({ id, tier, metric, target, text }) {
  const slug = String(id || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
  if (!slug) throw new Error('Give it an id');
  if (BASE_CHALLENGES.some(c => c.id === slug)) throw new Error('That id is already taken');
  if (!CHALLENGE_TIER_IDS.includes(tier)) throw new Error('Pick a difficulty');
  if (!isMetric(metric)) throw new Error('Pick something the games actually count');
  if (!(target > 0)) throw new Error('Target must be above zero');
  if (!String(text || '').trim()) throw new Error('Give it a description');
  await setDoc(doc(db, 'challengeBacklog', slug),
    { tier, metric, target: Number(target), text: String(text).trim() });
  return slug;
}

/** Admin: drop an admin-authored challenge. Built-ins can't be deleted. */
export async function removeBacklogChallenge(id) {
  await deleteDoc(doc(db, 'challengeBacklog', id));
}

/**
 * Admin: give everyone a fresh set of three, today, without waiting for
 * midnight.
 *
 * ONE WRITE, NOT ONE PER PLAYER
 *
 * The obvious build is to clear everybody's counters, which means writing to
 * every user document in the database — slow, racy, and impossible to undo.
 * This writes a single nonce instead, and every client derives the day from
 * it. Nobody's progress is touched, which is the honest outcome: the counters
 * record what people actually did today, and a new challenge asking for
 * birdies should see the birdies they've already made.
 *
 * It carries the date it was issued for, so it expires on its own at midnight
 * rather than needing to be cleared. A reset moves one day, not the calendar.
 *
 * Already-claimed difficulties stay claimed. That is enforced in the rules,
 * not here — isValidChallengeClaim refuses a tier already in chClaimed for
 * that date — so resetting repeatedly cannot be used to hand out boxes.
 */
export async function resetTodaysChallenges() {
  const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await setDoc(doc(db, ...RESET_DOC), { date: todayDateStr(), nonce });
  return nonce;
}
