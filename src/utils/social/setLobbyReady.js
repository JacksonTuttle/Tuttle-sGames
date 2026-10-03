/**
 * setLobbyReady.js — "I'm ready", written so that a failure is not silent.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "At times, when someone readies up in a lobby, it doesn't actually make them
 * ready. It shows it on their screen but on everyone else's it doesn't show
 * that they are ready."
 *
 * ── WHAT THAT SYMPTOM CAN AND CANNOT BE ─────────────────────────────────────
 *
 * It is not the rules. Every shape the four lobbies send was put in front of
 * the emulator — a member readying, a member un-readying, the host readying,
 * with a presence map and without one, with an existing `ready` map and with
 * none at all, in golfRooms, fivecrownRooms and grandPrixRooms — and every one
 * is allowed. Those cases are kept in firestoreRules.test.js so the answer
 * stays true.
 *
 * It is not a clobber either: the write is `ready.<uid>`, a field path, so two
 * players readying at the same instant cannot overwrite each other.
 *
 * What remains is the one mechanism that produces EXACTLY this split, and the
 * reason the two screens disagree is worth stating plainly: FIRESTORE APPLIES
 * A WRITE TO THE LOCAL CACHE IMMEDIATELY. The writer's own listener fires at
 * once with the new value, so their screen says ready before the server has
 * heard anything about it. If that write then never lands — the phone is on a
 * dead connection and it sits in the offline queue, or the server refuses it
 * (an App Check token mid-refresh is the likeliest, and App Check is enforced
 * here) — the writer keeps seeing a state nobody else will ever see.
 *
 * ── SO: RETRY IT, AND SAY SO WHEN IT DOES NOT LAND ──────────────────────────
 *
 * Every one of the seven call sites was `.catch(() => {})`. Not a log line,
 * nothing on screen, nothing in the error panel — the same shape as the casino
 * settlement that swallowed refused payouts, and it was the same mistake: the
 * player is left to work out from other people's faces that the thing they
 * pressed did nothing.
 *
 * One retry, because the likeliest cause is transient (settleGamblingRound
 * retries for the same reason). Then a report, so the next occurrence arrives
 * with a cause attached instead of being worked out from a family's text
 * messages. The message is FIXED TEXT: errorLog throttles on a fingerprint of
 * it, so a room code or a uid in here would make every refusal a new fault
 * document.
 *
 * The return value is what the screen needs: `true` when the server has it,
 * `false` when it does not. A caller that ignores it is back where this
 * started, which is why the lobbies also watch `hasPendingWrites` — see
 * useRoomReady.
 */
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { logClientError } from '../errorLog';

/**
 * Write one player's ready flag. Resolves to whether it reached the server.
 *
 * Never throws: these are click handlers, and an unguarded rejection on a
 * lobby button is how the failure became invisible in the first place.
 */
export async function setLobbyReady(roomCollection, roomId, uid, ready) {
  if (!roomCollection || !roomId || !uid) return false;
  const ref = doc(db, roomCollection, roomId);
  const write = () => updateDoc(ref, { [`ready.${uid}`]: !!ready });

  try {
    await write();
    return true;
  } catch { /* the retry below is the whole point of catching here */ }

  try {
    await write();
    return true;
  } catch (e) {
    logClientError({
      // The collection, not the room code: it says WHICH GAME without naming
      // a room, and there are four of them, so the throttle still groups.
      error: new Error(`ready up refused in ${roomCollection}: ${e?.message || e}`),
      where: 'lobby-ready',
    });
    return false;
  }
}
