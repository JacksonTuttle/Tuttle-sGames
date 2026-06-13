/**
 * joinRoom.js — Shared "look up a room by code, validate it, and join it"
 * logic used by JoinGamePage (manual code entry) and the Friends system
 * (joining a friend's active game / accepting a game invite).
 */
import { doc, getDoc, updateDoc, arrayUnion } from 'firebase/firestore';
import { db } from '../firebase';
import { fetchUserPhotoURL } from './profilePhoto';

/**
 * Validates a room code, adds the user to the room if there's space and they
 * aren't already in it, and returns the route to navigate to.
 *
 * If the user accidentally left a game that's still in progress, pass
 * `confirmRejoin` — an async function returning a boolean — to ask them
 * whether they want to rejoin. If it resolves false, this throws the same
 * "already in progress" error a non-participant would get. When omitted,
 * an in-progress game the user is already in is rejoined automatically.
 *
 * @throws {Error} with a user-facing message when the room can't be joined.
 * @returns {Promise<string>} route to navigate to (lobby or in-progress game)
 */
export async function joinRoomByCode({ roomCollection, gameRoute, code, user, displayName, confirmRejoin }) {
  const trimmed = code.trim().toUpperCase();
  const roomRef = doc(db, roomCollection, trimmed);
  const snap = await getDoc(roomRef);

  if (!snap.exists()) throw new Error('Room not found. Check the code and try again.');

  const data = snap.data();
  const alreadyIn = data.players.some(p => p.uid === user.uid);

  if (data.status === 'playing') {
    if (alreadyIn) {
      if (confirmRejoin && !(await confirmRejoin())) {
        throw new Error('This game is already in progress.');
      }
      return `${gameRoute}/game/${trimmed}`;
    }
    throw new Error('This game is already in progress.');
  }

  if (data.status !== 'waiting') throw new Error('This game is no longer available.');

  if (!alreadyIn) {
    const maxHumans = data.maxHumanPlayers || 6;
    if (data.players.length >= maxHumans) {
      throw new Error(`This room is full (${maxHumans} human player${maxHumans > 1 ? 's' : ''} max).`);
    }
    const photoURL = await fetchUserPhotoURL(user.uid);
    await updateDoc(roomRef, {
      players: arrayUnion({ uid: user.uid, name: displayName, photoURL }),
    });
  }

  return `${gameRoute}/lobby/${trimmed}`;
}
