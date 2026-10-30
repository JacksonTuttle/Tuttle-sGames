/**
 * easterEggClaim.js — asking the server for the ten billion.
 *
 * Its own file, away from easterEgg.js, and that is a bundle decision rather
 * than a tidiness one. easterEgg.js is imported by three lazy screens on every
 * tap of a sound button, a tab and a balance, so anything it imports lands in
 * the chunk those three share. This imports `firebase/functions`, which is
 * otherwise only in the slots chunk — and the first load has about a kilobyte
 * of room in it. Reached only when the sequence actually completes, which for
 * any given account happens at most once ever.
 *
 * WHY A CLOUD FUNCTION AND NOT A FIRESTORE RULE, in one paragraph, because it
 * is the interesting decision here: a rule could express "pays once" perfectly
 * well — `eggFoundAt` absent before, set to request.time after, coins up by
 * exactly the prize — and the bound would be just as airtight. What it would
 * cost is a clause on `users/{uid}`, which sits at Firestore's hard
 * 1000-expression evaluation budget. Crossing that does not fail the easter
 * egg; it fails EVERY write to EVERY user document at once, with nothing
 * warning first (see docs/firestore-rules-notes.md). Three dozen clauses of
 * headroom is not something to spend on a joke when a server already exists
 * and the grand jackpot has worn the path.
 */
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../firebase';

/** The functions live in one region; getFunctions() would otherwise guess. */
const REGION = 'us-central1';

/**
 * Claim it. Resolves to what the server decided:
 *
 *   { paid: true,  amount }            the coins are on the account
 *   { paid: false, reason: 'already' } this account has found it before
 *   { paid: false, reason: 'guest' }   guests hold no balance to pay into
 *
 * AN ALREADY-FOUND EGG IS NOT AN ERROR and is deliberately not thrown. The
 * taps still work after the prize has been paid, so somebody showing a friend
 * how to do it would otherwise file a crash report every time.
 */
export async function claimEasterEgg() {
  const call = httpsCallable(getFunctions(app, REGION), 'claimEasterEgg');
  const { data } = await call({});
  return data || { paid: false, reason: 'unknown' };
}
