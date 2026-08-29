/**
 * photoModeration.js — an admin's view of every profile photo in the app.
 *
 * ── WHY A GALLERY AND NOT A REPORT QUEUE ────────────────────────────────────
 *
 * setProfilePhoto runs Cloud Vision over a picture before it is ever written,
 * so the automatic check is the thing standing between an upload and everyone
 * else's screen. But it is a classifier, and a classifier is wrong sometimes:
 * "adult" is held at POSSIBLE and "racy" deliberately at LIKELY, so a photo
 * that is unpleasant without being explicit gets through by design.
 *
 * The usual answer is a report queue — somebody flags a photo, an admin works
 * through the flags. That is the right shape for an app with thousands of
 * strangers in it. This one has about a dozen players who are all related, and
 * a queue for a dozen photos is a screen that is empty every day until the one
 * day it matters, which is a screen nobody has the habit of opening.
 *
 * So the panel shows EVERY photo instead. Thirteen faces is one short scroll
 * and about five seconds to look at, which means the check that catches what
 * the classifier missed is one an admin will actually perform.
 *
 * ── WHY THIS WRITES DIRECTLY AND setProfilePhoto DOES NOT ───────────────────
 *
 * `photoURL` is in protectedUserFields(), so an ordinary player cannot touch
 * the field at all and has to go through the function. An admin can: the
 * `allow write: if isAdminEmail()` clause sits FIRST in users/{uid} and is
 * OR'd ahead of every validator.
 *
 * That asymmetry is deliberate and it is the same one as the coin panel. An
 * admin taking a photo DOWN needs no checking — there is nothing left to look
 * at — and routing a takedown through a Cloud Function would mean the one
 * action you want to work in a hurry is the one that fails when the function
 * is cold, unreachable, or wedged on the Vision quota that caused the problem.
 */
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { adminListUsers } from '../economy/coins';
import { primePhoto } from './photoDirectory';

/**
 * Everyone who currently has a photo, newest-looking first is not possible —
 * there is no timestamp on the field — so alphabetical, which at least makes
 * the same person appear in the same place each time you look.
 */
export async function adminListPhotos(max = 200) {
  const users = await adminListUsers(max, 'name');
  return users
    .filter(u => typeof u.photoURL === 'string' && u.photoURL)
    .map(u => ({ uid: u.uid, displayName: u.displayName || null, photoURL: u.photoURL }));
}

/**
 * Take a photo down.
 *
 * `null` rather than deleteField() so the write is the same shape as every
 * other one to this field: setProfilePhoto's own clear path writes null, the
 * client reads `photoURL || null`, and a field that is absent versus present
 * and null would otherwise be two states to think about instead of one.
 */
export async function adminClearPhoto(uid) {
  if (!uid) throw new Error('No player.');
  await setDoc(doc(db, 'users', uid), { photoURL: null }, { merge: true });
  // The admin is very likely looking at that avatar somewhere else on screen —
  // in the coin list, or a leaderboard behind the panel. Without this it stays
  // there for the ten-minute cache life, which reads as the takedown not
  // having worked and invites a second, third and fourth tap.
  primePhoto(uid, null);
}
