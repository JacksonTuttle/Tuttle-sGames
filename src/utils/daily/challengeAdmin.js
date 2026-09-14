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
import { doc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../../firebase';
import { BASE_CHALLENGES, CHALLENGE_TIER_IDS, isMetric, dailyChallenges } from './challenges';
import { todayDateStr } from '../golf/dailyGolf';
// The two functions every client needs live in challengeDay.js so the home
// page's chunk does not carry this file; re-exported here so the admin panel
// and the tests keep one import path.
import { RETIER_DOC, RESET_DOC, dayDoc, fetchChallengeEdits } from './challengeDay';
export { fetchChallengeEdits, fetchPinnedDay, resolveDayChallenges } from './challengeDay';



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
  const date = todayDateStr();
  await setDoc(doc(db, ...RESET_DOC), { date, nonce });
  // The day is pinned now (see resolveDayChallenges), and the pin is what
  // everyone reads — so a reset has to REPLACE it. Writing only the nonce
  // would leave the old pin in place and the reset would appear to do
  // nothing at all.
  const edits = await fetchChallengeEdits();
  await pinDayChallenges(date, dailyChallenges(date, { ...edits, reroll: nonce, rerollDate: date }));
  return nonce;
}


// ── PINNING THE DAY ─────────────────────────────────────────────────────────
/**
 * WHY THE DAY IS WRITTEN DOWN RATHER THAN WORKED OUT EACH TIME
 *
 * dailyChallenges() is a pure function of (date, catalogue, admin edits), and
 * that was the problem: change any input and TODAY changes with it, instantly,
 * for everyone. Adding the Daily Racer ladders grew each difficulty's pool
 * from 100 to 108, which reshuffled the rotation and swapped out challenges
 * people were already part-way through. Retiering one from the admin panel did
 * the same. Progress is stored against a challenge id, so a swap mid-day
 * doesn't just change the goal — it strands whatever you had done.
 *
 * So the day is PINNED. The first client to open the app on a given date
 * writes the three ids to challengeDays/{date}, and from then on everyone —
 * including that client on its next load, and including a client running a
 * newer build — reads them back instead of recomputing. Deploying a hundred
 * new challenges at noon now changes nothing until midnight.
 *
 * The write is create-only, so the second client through the door loses the
 * race harmlessly and reads the winner's set. Only an admin can overwrite one,
 * which is what "reset today's challenges" does.
 *
 * WHAT THIS TRUSTS
 *
 * Whoever gets there first fixes the day, and a forged write could pin three
 * easy challenges for everybody. That is worth stating, and it is also worth
 * being clear that it grants nothing new: challenge PROGRESS is self-reported
 * already, so anyone willing to forge this could simply report the hard one as
 * done. It adds a way to be lazy, not a way to get something you couldn't
 * already take.
 */



/** Admin: overwrite a day's pin. Used by the reset, which is the one thing
 *  that is SUPPOSED to change the day out from under people. */
export async function pinDayChallenges(date, picks) {
  await setDoc(dayDoc(date), {
    ...Object.fromEntries(CHALLENGE_TIER_IDS.map(t => [t, picks[t]?.id || ''])),
    pinnedAt: serverTimestamp(),
  });
}
