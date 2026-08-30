/**
 * joinRoom.js — Shared "look up a room by code, validate it, and join it"
 * logic used by JoinGamePage (manual code entry) and the Friends system
 * (joining a friend's active game / accepting a game invite).
 */
import { doc, getDoc, updateDoc, arrayUnion } from 'firebase/firestore';
import { db } from '../../firebase';
import { GAME_INFO } from '../gameInfo';

/**
 * Works out which game a room code belongs to.
 *
 * A code alone used to be useless without also knowing the game — someone
 * saying "join my game, code ABC123" left you guessing between Golf, Five
 * Crowns and Grand Prix, and picking wrong just said "Room not found". Codes
 * are unique enough to identify the room on their own, so this asks every
 * game at once instead of making the player guess.
 *
 * All lookups run in parallel: one round trip, not one per game.
 *
 * @returns {Promise<{game, label, collection, route, data}|null>}
 */
export async function findRoomByCode(code) {
  const trimmed = (code || '').trim().toUpperCase();
  if (trimmed.length !== 6) return null;

  const entries = Object.entries(GAME_INFO);
  const snaps = await Promise.all(entries.map(([, info]) =>
    getDoc(doc(db, info.collection, trimmed)).catch(() => null)));

  const found = [];
  entries.forEach(([game, info], i) => {
    if (snaps[i]?.exists()) found.push({ game, ...info, data: snaps[i].data() });
  });
  if (!found.length) return null;

  // Codes are random per game, so the same one existing in two collections is
  // vanishingly unlikely — but if it ever happens, prefer the room actually
  // taking players over a finished one.
  return found.find(f => f.data?.status === 'waiting') || found[0];
}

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
    // NO PHOTO ON THE ROOM ENTRY, and no read to fetch one. A room document
    // is written by whoever joins, so a picture copied onto a player entry is
    // an unmoderated image shown beside a name in a lobby — the hole closed
    // everywhere else. Lobbies render <PlayerAvatar uid=…/> and look the
    // moderated photo up themselves.
    await updateDoc(roomRef, {
      players: arrayUnion({ uid: user.uid, name: displayName }),
    });
  }

  return `${gameRoute}/lobby/${trimmed}`;
}
