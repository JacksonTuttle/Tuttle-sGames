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
 *
 * ── AND ONE REFUSAL IS NOT A FAULT: THE ROOM WAS ALREADY GONE ───────────────
 *
 * From the log: "ready up refused in wordHuntRooms: Missing or insufficient
 * permissions.", one person, route /word-hunt/friends/lobby/…, build
 * 2.152.1.0. The report above is exactly what this file was written to
 * produce — and in this case there was nothing to fix in any rule, because
 * the room had been DELETED out from under the tap.
 *
 * A Word Hunt room does not migrate: the host leaving closes it, and
 * closeRoom deletes the document (see wordHuntRoomStore). A member still
 * sitting on the lobby screen — their snapshot a round trip behind, or their
 * listener asleep behind a backgrounded tab — taps "I'm ready" into a room
 * that no longer exists.
 *
 * AND FIRESTORE CALLS THAT A PERMISSION ERROR, NOT A MISSING DOCUMENT. An
 * update against a document that is not there evaluates the rules with
 * `resource` null, every room rule here dereferences `resource.data` to check
 * `hostUid`, and a null dereference inside a rule is a DENIAL. Measured
 * against the emulator rather than assumed — firestoreRules.test.js, "a room
 * that was closed under the tap" — and it is worth stating because the
 * obvious guess is `not-found`, which is what wordHuntRoomStore's own
 * `goneOrThrow` still looks for.
 *
 * So the message in the log is "Missing or insufficient permissions", which
 * is what EVERY denied write in this app says, and the one thing it cannot
 * tell you is whether a rule needs changing. Nothing does. The room is shut,
 * the screen is about to say so, and a fault filed at a family that nobody
 * can ever resolve is precisely what the triage rule is against.
 *
 * Hence the third answer: ask whether the room is still there before filing
 * anything. It costs one read, on a path that has already failed twice, and
 * it is the only question that separates "a rule refused this" from "there
 * was nothing to write to". `null` rather than `false` so that a caller which
 * only asks "did it land" is still right without knowing the difference —
 * both are falsy — while the screen can tell them apart and not tell somebody
 * to check a connection that is working fine.
 */
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { logClientError } from '../errorLog';

/**
 * Is the room gone, rather than refusing us?
 *
 * An unreadable answer counts as STILL THERE, deliberately: that keeps the
 * report being filed, which is today's behaviour and the safe direction. The
 * failure of being wrong this way is one line in the log; the other way is a
 * genuine rule refusal going quiet because a second request also had trouble.
 */
async function roomIsGone(ref) {
  try {
    return !(await getDoc(ref)).exists();
  } catch {
    return false;
  }
}

/**
 * Write one player's ready flag.
 *
 * Resolves to `true` when the server has it, `false` when the server turned
 * it down — which is reported — and `null` when the room had already been
 * closed, which is not a fault and is not reported. See the header. Both
 * failures are falsy, so `if (!landed)` is still the correct reading for a
 * caller that only wants to know whether the room heard.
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
    // The room being shut is the one refusal with nothing behind it — see the
    // header. Asked only here, after both attempts have failed, so the happy
    // path still costs exactly one write.
    if (await roomIsGone(ref)) return null;
    logClientError({
      // The collection, not the room code: it says WHICH GAME without naming
      // a room, and there are four of them, so the throttle still groups.
      error: new Error(`ready up refused in ${roomCollection}: ${e?.message || e}`),
      where: 'lobby-ready',
    });
    return false;
  }
}
