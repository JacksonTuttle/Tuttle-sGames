/**
 * profilePhoto.js — Client-side avatar processing + storage helpers.
 *
 * Profile photos are stored as compressed base64 JPEG data URLs directly in
 * Firestore (users/{uid}.photoURL) rather than Firebase Storage, so no extra
 * Firebase service needs to be enabled. Images are downscaled to a small
 * square so the resulting string comfortably fits Firestore's 1MB doc limit.
 */
import { doc, getDoc } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { db, app } from '../../firebase';

const MAX_DIMENSION = 256;
const JPEG_QUALITY = 0.82;

// Reads an image file, center-crops it to a square, downscales it, and
// returns a compressed JPEG data URL.
export function processAvatarFile(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please choose an image file.'));
      return;
    }

    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const side = Math.min(img.width, img.height);
      const sx = (img.width - side) / 2;
      const sy = (img.height - side) / 2;
      const size = Math.min(MAX_DIMENSION, side);

      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

      resolve(canvas.toDataURL('image/jpeg', JPEG_QUALITY));
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read that image.'));
    };
    img.src = objectUrl;
  });
}

export async function fetchUserPhotoURL(uid) {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? snap.data().photoURL || null : null;
  } catch {
    return null;
  }
}

/**
 * ── THE PHOTO IS SET BY THE SERVER, NOT BY THIS BROWSER ─────────────────────
 *
 * This used to be `setDoc(users/{uid}, { photoURL })` — a direct write, with no
 * check anywhere. A profile photo renders beside its owner's name in DMs, room
 * chat, lobbies, standings and every leaderboard, in front of the children who
 * play this, so "no check anywhere" was the wrong number of checks.
 *
 * Adding one HERE would have been theatre: the write went straight from the
 * browser to Firestore, so anybody with developer tools open skips whatever
 * this file decides. `photoURL` is in protectedUserFields() in firestore.rules
 * now, which refuses it to the client outright, and the setProfilePhoto
 * function — running Vision SafeSearch, writing with the Admin SDK — is the
 * only thing that can set it.
 *
 * ── AND THERE IS DELIBERATELY NO FALLBACK ───────────────────────────────────
 *
 * The email codes fall back to a link when their function is unreachable,
 * because the alternative is nobody being able to sign up. There is no
 * equivalent here: a fallback that wrote the photo directly would be a
 * documented way around the moderation, and going without a profile picture
 * for an hour costs nothing. If the function is down, the change fails and
 * says so.
 */
const REGION = 'us-central1';

export async function saveUserPhotoURL(uid, photoURL) {
  const call = httpsCallable(getFunctions(app, REGION), 'setProfilePhoto');
  try {
    await call({ photoURL });
  } catch (err) {
    // The function's own sentence, when it sent one — "That photo looks
    // explicit" is far more use than "internal error", and it is written for
    // the person rather than for a log.
    throw new Error(err?.message || 'Could not update your photo just now.');
  }
}

/** Take a photo down. Needs no checking — there is nothing to look at. */
export async function clearUserPhoto() {
  const call = httpsCallable(getFunctions(app, REGION), 'setProfilePhoto');
  await call({ clear: true });
}
