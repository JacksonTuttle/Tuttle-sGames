/**
 * profilePhoto.js — Client-side avatar processing + storage helpers.
 *
 * Profile photos are stored as compressed base64 JPEG data URLs directly in
 * Firestore (users/{uid}.photoURL) rather than Firebase Storage, so no extra
 * Firebase service needs to be enabled. Images are downscaled to a small
 * square so the resulting string comfortably fits Firestore's 1MB doc limit.
 */
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../../firebase';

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

export async function saveUserPhotoURL(uid, photoURL) {
  await setDoc(doc(db, 'users', uid), { photoURL }, { merge: true });
}
