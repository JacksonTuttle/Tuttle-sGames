/**
 * deleteAccount.js — a player removing themselves, with no server to ask.
 *
 * ── WHY THE CLIENT DOES THIS ────────────────────────────────────────────────
 *
 * An app that creates accounts has to be able to delete them: app stores
 * require it, and so do GDPR and CCPA. There is no backend here and no cloud
 * function, so there is nobody to hand the job to — the client does it, and the
 * security rules are written to permit exactly this and nothing wider. Every
 * delete below is one a player is allowed to make about their own data, and
 * each has a paired rules test proving nobody can make it about anybody else's.
 *
 * ── THE ORDER IS LOAD-BEARING ───────────────────────────────────────────────
 *
 * The Firebase auth user is deleted LAST. Every rule here is written as
 * "request.auth.uid == the owner", so the moment the auth user is gone the
 * client has no identity and no permission to delete anything that is left. Do
 * it first and the account is unreachable AND its data is permanent — the exact
 * opposite of what was asked for.
 *
 * ── EVERY QUERY IS A SINGLE EQUALITY, DELIBERATELY ──────────────────────────
 *
 * No orderBy, no second filter. A Firestore query combining a filter with a
 * sort needs a composite index, indexes are NOT deployed from this repo, and a
 * missing one fails at runtime rather than at build — which here would mean a
 * deletion that silently skipped a collection and reported success. Sorting is
 * irrelevant when the whole result set is being deleted anyway.
 *
 * ── AND IT REPORTS WHAT IT COULD NOT DO ─────────────────────────────────────
 *
 * A partial deletion that claims to have finished is worse than a failure,
 * because the person walks away believing they are gone. Failures are collected
 * and returned; the caller shows them.
 */
import {
  collection, deleteDoc, doc, getDocs, query, where, writeBatch,
} from 'firebase/firestore';
import { deleteUser } from 'firebase/auth';
import { db, auth } from '../../firebase';

/**
 * Collections holding rows that belong to one player, and the field naming
 * them. Everything here is deletable by its owner and by nobody else.
 *
 * This list is also what the privacy policy describes, so the two cannot drift
 * apart without somebody noticing — see accountDeletion.test.js.
 */
export const OWNED_BY_UID = [
  ['dailyGolfScores', 'uid'],
  ['weeklyGolfScores', 'uid'],
  ['golfTournamentScores', 'uid'],
  ['dailyRacerTimes', 'uid'],
  ['dailyRacerBests', 'uid'],
  ['dailyRacerGhosts', 'uid'],
  ['dailyWordHuntScores', 'uid'],
  ['friendCodes', 'uid'],
  ['clientErrors', 'uid'],
  ['coinLog', 'uid'],
  ['listings', 'sellerUid'],
  ['blocks', 'blockerUid'],
];

/** Documents whose id IS the player's uid. */
export const KEYED_BY_UID = ['turtles', 'bases', 'users'];

/** Collections where the player is one of two named parties. */
export const SHARED_WITH_ONE_OTHER = [
  ['friendships', 'uids'],          // array-contains
  ['dmThreads', 'uids'],            // array-contains, plus its messages
];

/** Collections naming a sender and a recipient. */
export const TWO_SIDED = [
  ['friendRequests', 'fromUid', 'toUid'],
  ['gameInvites', 'fromUid', 'toUid'],
];

/** Firestore's hard limit on operations in one batch. */
const BATCH_LIMIT = 400;

/** Deletes every doc in `snap`, in batches Firestore will accept. */
async function deleteAll(docs) {
  for (let i = 0; i < docs.length; i += BATCH_LIMIT) {
    const batch = writeBatch(db);
    for (const d of docs.slice(i, i + BATCH_LIMIT)) batch.delete(d.ref);
    await batch.commit();
  }
}

/**
 * Removes a player and everything of theirs that this app can reach.
 *
 * @param {object} opts
 * @param {(step: string) => void} [opts.onProgress] - called with a human
 *   phrase per stage, so a screen can say what is happening rather than
 *   spinning silently through what can be a slow sequence.
 * @returns {Promise<{ ok: boolean, failed: string[] }>} `ok` is true only when
 *   the auth user itself is gone.
 */
export async function deleteAccount({ onProgress = () => {} } = {}) {
  const user = auth.currentUser;
  if (!user) return { ok: false, failed: ['nobody is signed in'] };
  // A GUEST HAS NO ACCOUNT TO DELETE. The session is anonymous and ends when
  // they sign out; running the twenty stages below against it would only
  // collect refusals (the rules let a guest write nothing but its own flag)
  // and then delete the anonymous auth user, which is what "sign out" already
  // amounts to. Settings hides the button for a guest; this is the backstop.
  if (user.isAnonymous) return { ok: false, failed: ['a guest session has no account to delete - sign out to end it'] };
  const uid = user.uid;
  const failed = [];

  /** Runs one stage; a stage that throws is recorded and does not stop the rest.
   *  A single unreachable collection must not leave the other twenty behind. */
  const stage = async (label, fn) => {
    onProgress(label);
    try { await fn(); } catch (e) { failed.push(`${label}: ${e?.message || e}`); }
  };

  for (const [name, field] of OWNED_BY_UID) {
    await stage(`clearing ${name}`, async () => {
      const snap = await getDocs(query(collection(db, name), where(field, '==', uid)));
      await deleteAll(snap.docs);
    });
  }

  for (const [name, arrayField] of SHARED_WITH_ONE_OTHER) {
    await stage(`clearing ${name}`, async () => {
      const snap = await getDocs(
        query(collection(db, name), where(arrayField, 'array-contains', uid)));
      // A DM thread's messages are a subcollection: deleting the thread
      // document does NOT delete them, it strands them somewhere nobody can
      // reach or remove. They have to go first, and while the thread still
      // exists — the rule that permits it reads the thread to check membership.
      if (name === 'dmThreads') {
        for (const thread of snap.docs) {
          const msgs = await getDocs(collection(db, 'dmThreads', thread.id, 'messages'));
          await deleteAll(msgs.docs);
        }
      }
      await deleteAll(snap.docs);
    });
  }

  for (const [name, from, to] of TWO_SIDED) {
    await stage(`clearing ${name}`, async () => {
      // Two separate queries rather than an `or`: an or-query across two
      // fields is a composite index, and see the note at the top about why
      // this file will not ask for one.
      for (const field of [from, to]) {
        const snap = await getDocs(query(collection(db, name), where(field, '==', uid)));
        await deleteAll(snap.docs);
      }
    });
  }

  for (const name of KEYED_BY_UID) {
    await stage(`removing your ${name === 'users' ? 'profile' : name}`, async () => {
      await deleteDoc(doc(db, name, uid));
    });
  }

  // LAST — see the note at the top. Everything above needs this identity.
  onProgress('signing you out for good');
  try {
    await deleteUser(user);
  } catch (e) {
    // Firebase refuses to delete an account that has not signed in recently.
    // That is a real protection and not an error to swallow: it is the one
    // failure the person can actually do something about.
    const code = e?.code || '';
    failed.push(code === 'auth/requires-recent-login'
      ? 'For your safety Firebase needs a fresh sign-in before deleting an '
        + 'account. Sign out, sign back in, and try again — your data has '
        + 'already been removed.'
      : `deleting the sign-in itself: ${e?.message || e}`);
    return { ok: false, failed };
  }

  return { ok: failed.length === 0, failed };
}
