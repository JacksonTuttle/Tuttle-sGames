/**
 * wordHuntRoomStore.js — the Firestore wiring for a Word Hunt friends room.
 *
 * The rules of the room live in wordHuntRoom.js and are pure. This file is the
 * plumbing: create, join, listen, submit, next round, close.
 *
 * ── THE ROOM CARRIES A SEED, NOT A BOARD ────────────────────────────────────
 *
 * Word Hunt boards are derived from a seed string — getRandomBoard(() => seed)
 * shakes the same sixteen dice the same way every time. So "everyone gets the
 * same board" is one short field rather than sixteen letters, and it is
 * impossible for a client to render a board that disagrees with anybody
 * else's: there is only one input and they all have it.
 *
 * ── NO COINS IN HERE ────────────────────────────────────────────────────────
 *
 * Nothing in this file moves a coin, and nothing on a room document ever
 * will. For its first months a friends room paid nothing at all, on purpose:
 * a room is a group playing rounds back to back with a Play Again button,
 * so any per-round payout is a faucet whose rate is set by how fast a family
 * can tap, and the cheapest correct bound was zero.
 *
 * Since 2026-09-17 a round DOES pay - the owner asked - but not from here.
 * WordHuntFriendsGame pays each phone's own round through awardFunRoundCoins,
 * the Play for Fun helper: the same write to users/{uid}, under the same
 * 5,000-a-day allowance the two modes now share, guests refused. That bound
 * already existed, which is why paying the room still needed no new clause
 * on users/{uid} (at Firestore's 1000-expression budget) and no field on the
 * room. A room document that carried coins would be one a rule had to
 * defend; this one still carries a seed, a phase and a roster.
 */
import {
  doc, collection, setDoc, updateDoc, deleteDoc, onSnapshot, getDoc, getDocs,
  serverTimestamp, deleteField,
} from 'firebase/firestore';
import { db } from '../../../../firebase';
import { MAX_ROOM_PLAYERS } from './wordHuntRoom';
import { setLobbyReady } from '../../../../utils/social/setLobbyReady';
import { logClientError } from '../../../../utils/errorLog';

const ROOMS = 'wordHuntRooms';

/** Same alphabet the other room games use — no O/0, no I/1. */
export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

/** A fresh board seed. Any string will do; this one is unguessable and short. */
export function newBoardSeed() {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function roomRef(code) { return doc(db, ROOMS, code); }
export function entriesRef(code) { return collection(db, ROOMS, code, 'entries'); }

/**
 * ── A ROOM THAT IS GONE IS AN ANSWER, NOT A FAULT ───────────────────────────
 *
 * Closing a room deletes its document, and every other phone in that room can
 * be part-way through a write to it at that moment: the host tapping Start or
 * Play again, or the second person tapping Leave in the same breath as the
 * host tapped Close it. Firestore rejects those writes with `not-found` —
 * "No document to update: …/wordHuntRooms/NS7A5T" — and it does so on the
 * WEBCHANNEL WRITE STREAM, a server round-trip later, long after the tap.
 *
 * All three of those calls were fire-and-forget, so that rejection reached
 * window.onunhandledrejection and THE APP FILED A BUG REPORT ABOUT ITSELF.
 * That is the fault this exists for: reported once from
 * /word-hunt/friends/lobby/:id on 2.92.0.0, and the stack was pure Firestore
 * internals because nothing in this app was on it by then.
 *
 * It was never a bug. The room is closed, which is exactly what somebody asked
 * for; the listener's null snapshot is already saying "The host closed the
 * room." The second cost was worse than the noise, though: leaveRoom is
 * `await`ed before navigate('/home'), so the rejection also meant the person
 * who tapped Leave never got sent home.
 *
 * ONLY `not-found` is folded away. Offline and permission failures are real,
 * and still reject — swallow those and a round that never started becomes a
 * round that silently never started.
 */
export const ROOM_GONE = 'room-gone';

function goneOrThrow(err) {
  if (err?.code === 'not-found') return ROOM_GONE;
  throw err;
}

/**
 * Open a room and put the host in it.
 *
 * NO PHOTO on the player entry, deliberately, and the same everywhere below.
 * Lobbies render <PlayerAvatar uid=…/> and look the moderated picture up from
 * users/{uid}, which another player cannot write. Denormalising a name and a
 * face into a room document is exactly the shape that let a message be posted
 * under somebody else's identity, and it was removed from every other
 * collection in this app for that reason.
 */
export async function createRoom(uid, name) {
  const code = generateRoomCode();
  await setDoc(roomRef(code), {
    code,
    hostUid: uid,
    phase: 'lobby',
    /**
     * `status` and `maxHumanPlayers` are for the SHARED invite machinery, not
     * for this file — joinRoomByCode and findRoomByCode read them on every
     * room collection in the app, and a room without them cannot be invited
     * to, joined by code from the home screen, or found at all.
     *
     * `phase` stays the field this mode actually runs on, because it has four
     * states and status has two. Kept in step in beginRound/nextRound rather
     * than derived, so there is exactly one write per transition.
     */
    status: 'waiting',
    maxHumanPlayers: MAX_ROOM_PLAYERS,
    players: [{ uid, name }],
    round: 1,
    boardSeed: newBoardSeed(),
    startAt: null,
    loaded: {},
    ready: {},
    createdAt: serverTimestamp(),
  });
  return code;
}

/**
 * ── THERE IS NO joinRoom HERE, ON PURPOSE ───────────────────────────────────
 *
 * There was one, behind a ROOM CODE box on the friends screen. Both are gone.
 *
 * Joining is the shared joinRoomByCode in utils/social/joinRoom, reached from
 * Join a Game on the home screen, which searches every collection in GAME_INFO
 * at once. That is the whole point of it: a friend saying "join my game, code
 * ABC123" should not require you to know which game, and a per-game door meant
 * picking wrong just said "Room not found" when the code was fine.
 *
 * It works on this collection because the room document carries `status` and
 * `maxHumanPlayers` (see createRoom) and Word Hunt is registered in GAME_INFO.
 * Removing those, or unregistering the game, silently makes every code
 * unjoinable — routesExist.test.js is the guard for the second.
 */

/**
 * `includeMetadataChanges` so the room can tell a value the server has
 * acknowledged from one that is still sitting on this phone — the second
 * argument to `cb` is `hasPendingWrites`. Without the flag the listener does
 * not fire when the ONLY thing that changed is the acknowledgement, so a
 * "saving" state would come up and never clear. See useRoomReady.
 */
export function listenRoom(code, cb) {
  return onSnapshot(roomRef(code), { includeMetadataChanges: true },
    (snap) => cb(snap.exists() ? snap.data() : null, snap.metadata.hasPendingWrites));
}

export function listenEntries(code, cb) {
  return onSnapshot(entriesRef(code), (snap) => cb(snap.docs.map(d => d.data())));
}

/**
 * ── THE START BARRIER ───────────────────────────────────────────────────────
 *
 * Lifted wholesale from GrandPrixRace, where it was arrived at the hard way,
 * and the reason is worth repeating because Word Hunt would have reproduced the
 * bug exactly:
 *
 * If the host writes the go time when it taps Start, its OWN write echoes
 * locally with zero delay while every joiner sees it a full network round-trip
 * later — so the host gets a real head start on a 90-second round where every
 * second is a word. And comparing a host's wall clock against other phones'
 * clocks is worse, because the skew is arbitrary.
 *
 * So: everyone reports `loaded` once their board is on screen; the host waits
 * for all of them (or for the fallback window); the host writes a go signal
 * whose VALUE is only a session tag, never compared to a clock; and each phone
 * runs its own fixed countdown from the moment the signal ARRIVES.
 */
export const GO_FALLBACK_MS = 6000;

export function markLoaded(code, uid) {
  return updateDoc(roomRef(code), { [`loaded.${uid}`]: true }).catch(() => {});
}

export function fireGo(code) {
  return updateDoc(roomRef(code), { phase: 'playing', startAt: Date.now() }).catch(() => {});
}

/** Host: move the lobby into the loading barrier for this round. */
export async function beginRound(code) {
  /**
   * ── THE ENTRIES ARE CLEARED HERE, NOT WHEN THE LAST ROUND ENDED ───────────
   *
   * nextRound used to delete them, and it did it BEFORE moving the room out of
   * the reveal. Every phone was still drawing the final table from `entries` at
   * that moment, so the deletions arrived as snapshots and the table shrank on
   * screen — one player watched their own row disappear and the other player's
   * stay, and the winner banner went with it. Reported as "when I click play
   * again anyway, for some reason it only showed Lilly and not myself".
   *
   * Reordering nextRound would have closed that window, but the honest fix is
   * that the deletion never belonged there. The invariant wanted is "a round
   * begins with no entries", and the place that says a round is beginning is
   * this function. Between the reveal and here the old entries sit around
   * harmlessly: the lobby draws its roster from `players`, and nothing on that
   * screen reads an entry.
   *
   * A failed delete is not swallowed — it would mean somebody's previous round
   * showing up in the next reveal, which is worse than the round not starting.
   */
  const stale = await getDocs(entriesRef(code));
  await Promise.all(stale.docs.map(d => deleteDoc(d.ref)));
  // A closed room resolves to ROOM_GONE rather than rejecting — see goneOrThrow.
  // This one is called straight out of an onClick with nothing awaiting it, so
  // a rejection here has nowhere to go but the unhandled-rejection handler.
  return updateDoc(roomRef(code), {
    phase: 'loading', status: 'playing', loaded: {}, startAt: null,
    // Both cleared here rather than in nextRound, so a round started from the
    // lobby and a round started from "play again" begin in the same state.
    // A stale `ready` would let the round after next start before anybody had
    // pressed anything.
    ready: {}, roundEndedAt: null,
  }).catch(goneOrThrow);
}

/**
 * Submit this player's words.
 *
 * Written to their OWN document under entries/{uid} — one writer each. Six
 * people submitting at the same instant on one contended document is exactly
 * the write-throughput problem that made Grand Prix "super laggy, jumping
 * around everywhere" before it was split the same way, and a straggler's late
 * write here cannot clobber anybody else's round.
 */
/**
 * ── AND A SUBMIT THAT DOES NOT LAND IS THE WHOLE ROUND ──────────────────────
 *
 * This was one `setDoc` whose rejection the caller threw away. An entry that
 * does not arrive is not a cosmetic loss: the host names the reveal from the
 * entries it has, so a missing one takes that player out of the steps, out of
 * the shared-word attributions AND out of the winner card — the room reveals
 * as though they had not played, and somebody who lost the round is crowned.
 *
 * Retried once, for the same reason the ready write is (a token mid-refresh,
 * a tunnel coming back), and then reported rather than swallowed. The message
 * is fixed text so errorLog's throttle groups it; `where` is 8 characters,
 * inside the 16 it truncates at.
 *
 * Resolves to whether the room actually has the words, so the screen can say
 * so instead of leaving the player to work it out from a reveal that does not
 * mention them.
 */
export async function submitEntry(code, uid, name, words, round) {
  const write = () => setDoc(doc(entriesRef(code), uid), {
    uid, name, round, words: words || [], done: true, at: Date.now(),
  });
  try { await write(); return true; } catch { /* the retry is the point */ }
  try { await write(); return true; } catch (e) {
    logClientError({
      error: new Error(`word hunt entry refused: ${e?.message || e}`),
      where: 'wh-entry',
    });
    return false;
  }
}

/**
 * Host: my own ninety seconds are up.
 *
 * ── WHY THIS IS WRITTEN DOWN RATHER THAN PASSED AROUND ──────────────────────
 *
 * The reveal waits for stragglers, then gives up after SUBMIT_GRACE_MS. That
 * needs a fixed instant to measure from, and the first version passed
 * `Date.now() - 1` — so the elapsed time was always about a millisecond, always
 * less than the grace, and the give-up branch could never once fire. The only
 * remaining way to start a reveal was for every single player to submit, which
 * means one phone that locked its screen held the whole room forever with no
 * way out but closing it.
 *
 * The host's own clock hitting zero is the round's end for this purpose. It is
 * not the same instant on every phone — nothing here is — but it does not need
 * to be: it is the start of a grace period, not a score.
 */
export function markRoundEnded(code) {
  return updateDoc(roomRef(code), { roundEndedAt: Date.now() }).catch(() => {});
}

/**
 * Host: everybody has submitted (or the grace ran out) — show the reveal.
 * `uids` are the entries the reveal is built from, on every phone alike, and
 * `revealStep` is the step every phone shows — see the note above
 * revealEntries in wordHuntRoom.js.
 */
export function revealRoom(code, uids = []) {
  return updateDoc(roomRef(code), {
    phase: 'reveal', endedAt: Date.now(), revealStep: 0, revealUids: uids,
    revealSeen: {},
    /**
     * ── AND THE ROOM IS JOINABLE AGAIN ────────────────────────────────────
     *
     * "If I am playing a round with my gf and my mom also wants to play, we
     * don't want to have to close the room and reopen a new game just to
     * invite my mom."
     *
     * `status` is not this file's state machine — `phase` is, with four
     * states to status's two. `status` exists for the SHARED invite
     * machinery: joinRoomByCode refuses anything that is not 'waiting' with
     * "this game is already in progress". beginRound sets it to 'playing'
     * and nothing set it back, so from the first round on, a room was shut
     * to newcomers for the rest of its life — invite button or no invite
     * button, the join itself was refused.
     *
     * Between rounds it is exactly as joinable as it was in the lobby, so it
     * says so. beginRound and nextRound both close it again as the next
     * round deals, which is where the two states are kept in step.
     */
    status: 'waiting',
  }).catch(() => {});
}

/**
 * Host: write the session win tally for the round that just finished.
 *
 * Both fields in ONE write, because they are one fact: a tally without its
 * watermark would be counted again on the next snapshot, and a watermark
 * without its tally would lose the round for good. See tallyWins.
 */
export function recordRoundWins(code, wins, winsThrough) {
  return updateDoc(roomRef(code), { wins, winsThrough }).catch(() => {});
}

/** Host: the reveal moves to its next step, for everyone at once. */
export function setRevealStep(code, step) {
  return updateDoc(roomRef(code), { revealStep: step }).catch(() => {});
}

/**
 * Host: a straggler's entry arrived after the reveal opened — count it.
 *
 * ONLY revealUids is written. revealRoom also stamps `endedAt` and clears
 * `revealSeen`, and both would do damage here: `endedAt` is what the hold, the
 * tally grace and the catch-up all measure from, so restamping it would extend
 * the wait every time an entry landed, and clearing `revealSeen` would forget
 * which phones had already arrived and hold the room for them again.
 */
export function adoptRevealEntries(code, uids) {
  return updateDoc(roomRef(code), { revealUids: uids }).catch(() => {});
}

/**
 * Every phone: "I am on the reveal." The host holds the first step until
 * everybody who loaded this round has said so - see revealHold. The same
 * shape as markLoaded, for the same reason: without a barrier the reveal
 * started on the host's clock, and a phone whose round ran a few seconds
 * behind arrived to find the room already on its last step.
 */
/**
 * "I am back" — clear my own `left` flag.
 *
 * A leaver marks themselves `left` so the ready gate stops waiting on them
 * (see leaveRoom). Somebody who then rejoins is on `players` again but still
 * carries the flag, which would make a ghost of a person sitting in the room:
 * off the roster, not counted, unable to ready up in a way anybody could see.
 *
 * So being in the room clears it. Own key, like the flag itself, and only
 * written when it is actually set — otherwise this would be a write on every
 * snapshot for every player for ever.
 */
export function clearLeft(code, uid) {
  return updateDoc(roomRef(code), { [`left.${uid}`]: deleteField() }).catch(() => {});
}

export function markRevealSeen(code, uid) {
  return updateDoc(roomRef(code), { [`revealSeen.${uid}`]: true }).catch(() => {});
}

/**
 * Say whether you are ready for the next round.
 *
 * Written by each player to their own key. The room document allows any signed
 * in player to write it (a room is people who chose each other), so this needs
 * no rules change — which matters, because users/{uid} sits at Firestore's
 * expression budget and every avoided rule is room kept.
 *
 * THE SWALLOW IS GONE. This was `.catch(() => {})`, which is the shape behind
 * "at times, when someone readies up in a lobby, it doesn't actually make them
 * ready — it shows it on their screen but on everyone else's it doesn't". A
 * refused write left no trace anywhere while the writer's own screen went
 * green on Firestore's local copy of it. setLobbyReady retries once and files
 * a report; see the long note there for why the two screens can disagree at
 * all. Resolves to whether the room actually heard.
 */
export function setReady(code, uid, ready) {
  return setLobbyReady(ROOMS, code, uid, ready);
}

/**
 * Host: another round, same room, same people, new board — STRAIGHT INTO IT.
 *
 * ── WHY IT NO LONGER GOES THROUGH THE LOBBY ─────────────────────────────────
 *
 * "At the end of a round, to play another round, you basically have to ready
 * up twice." True, and by construction: this moved the room to the lobby and
 * cleared `ready`, so the people who had just pressed I'm ready on the reveal
 * — which is the gate Play again waits on — arrived in a lobby that asked them
 * again, and the host then had a second Start to press. Everybody had already
 * said they were ready; the lobby was a second question with the same answer.
 *
 * So this deals the round: the loading barrier comes up, every phone reports
 * its board, the host fires go. The same path beginRound takes from a real
 * lobby, minus the lobby.
 *
 * ── THE ENTRIES ARE DELETED AFTER THE PHASE MOVES, NOT BEFORE ───────────────
 *
 * beginRound deletes first, because it runs from the lobby where nobody is
 * looking at them. Here everybody is looking at them: the final table is
 * drawn from `entries`, and deleting under it is the "it only showed Lilly and
 * not myself" bug — rows vanishing one at a time in front of the people
 * reading them. Moving the phase first takes every phone to the loading
 * screen, which reads no entry, and only then are they cleared.
 *
 * That leaves a window where the barrier is up and last round's documents
 * still exist. It is closed on the READ side: every consumer of `entries` on
 * the screen filters by round (entriesForRound), so a stale document cannot
 * count as a submission or appear in a reveal even if a delete here failed.
 * The delete still rejects on failure rather than swallowing it, so the host
 * sees the message — a collection that keeps growing is worth knowing about.
 */
export async function nextRound(code, round) {
  // Fired from an onClick, so a closed room must resolve rather than reject.
  // See goneOrThrow.
  const moved = await updateDoc(roomRef(code), {
    phase: 'loading',
    status: 'playing',
    round: (round || 1) + 1,
    boardSeed: newBoardSeed(),
    startAt: null,
    loaded: {},
    // Cleared for the SAME reason beginRound clears them: the presses that
    // opened this round must not open the one after it.
    ready: {},
    roundEndedAt: null,
    endedAt: deleteField(),
    revealStep: 0,
    revealUids: [],
    revealSeen: {},
  }).catch(goneOrThrow);
  // A room that was closed under the tap has nothing left to clean; the
  // sentinel goes back to the caller the way beginRound's does.
  if (moved === ROOM_GONE) return ROOM_GONE;
  const stale = await getDocs(entriesRef(code));
  await Promise.all(stale.docs.map(d => deleteDoc(d.ref)));
  return undefined;
}

/** Host: close the room for everybody. */
export async function closeRoom(code) {
  const existing = await getDocs(entriesRef(code)).catch(() => ({ docs: [] }));
  await Promise.all(existing.docs.map(d => deleteDoc(d.ref).catch(() => {})));
  await deleteDoc(roomRef(code)).catch(() => {});
}

/**
 * A player leaves.
 *
 * If the host leaves, the room CLOSES rather than migrating to somebody else.
 * Golf and Grand Prix both migrate, because those are long games and losing one
 * to a host's flat battery is a real loss. A Word Hunt round is ninety seconds:
 * by the time a migration settled, the round it was rescuing would be over, and
 * "the host left, start a new one" is a sentence everybody understands.
 */
export async function leaveRoom(code, uid, isHost) {
  if (isHost) return closeRoom(code);
  const snap = await getDoc(roomRef(code));
  if (!snap.exists()) return undefined;
  const players = (snap.data().players || []).filter(p => p.uid !== uid);
  // THE ROSTER IS THE LOBBY'S. Mid-round the rules refuse a non-host's
  // `players` write - a dropped rival used to force the reveal before they
  // had submitted - so a leaver mid-round takes only their own flags and
  // entry with them, and the reveal waits its grace for them like any
  // straggler. In the lobby the roster shrinks as before.
  const phase = snap.data().phase || 'lobby';
  const inLobby = phase === 'lobby';

  /**
   * ── THE ENTRY STAYS IF THE ROUND IS BEING REVEALED ────────────────────────
   *
   * Deleting it used to be unconditional, and in a reveal that is the fault
   * reported as "the tallying up the words is displaying for too long, it
   * will not show everyone's score and only show the one person's score".
   *
   * The reveal is built from the entries the host NAMED when it opened. Take
   * one of those away and every other phone is missing a named entry that is
   * never coming back: revealReady goes false, the screen says TALLYING UP
   * THE WORDS, and TALLY_GRACE_MS later it gives up and rebuilds from what it
   * has left — one player, playing alone. The step list shrinks under
   * everybody's counter at the same time, which is the other half of it.
   *
   * By the reveal the round is OVER and those words are a record of it. They
   * belong in the steps and in the final table whether or not the person who
   * typed them is still in the room. beginRound and nextRound clear every
   * entry when the next round deals, so nothing is left behind by keeping it.
   */
  if (phase !== 'reveal') await deleteDoc(doc(entriesRef(code), uid)).catch(() => {});
  // Their `ready` goes with them. Leaving it behind would be harmless for the
  // loaded barrier (which only ever waits on current players) but not for the
  // ready gate, which reads every current player's key — a departed player's
  // stale `true` is fine, a stale `false` would hold the room open forever.
  //
  // The getDoc above catches the room ALREADY being gone; goneOrThrow catches
  // it going in the gap between the two, which is precisely the case of the
  // host tapping Close it while somebody else taps Leave. Without it the caller
  // — `await leaveRoom(…); navigate('/home')` — never reached the navigate, so
  // the leaver stayed put and the app reported a fault at itself.
  return updateDoc(roomRef(code), {
    ...(inLobby ? { players } : {}),
    [`loaded.${uid}`]: deleteField(),
    [`ready.${uid}`]: deleteField(),
    /**
     * "I AM GONE", IN EVERY PHASE. The roster write above only lands in the
     * lobby, so between rounds — which is where people actually leave — the
     * departed stayed on `players` and the ready gate waited on them for
     * ever: "we can not start another game til all 5 ready up, but we don't
     * have 5 anymore". This is an OWN-KEY write, which the rules allow
     * whatever the phase, and the screen reads the roster through it.
     *
     * Set rather than removed-from-the-roster because a member cannot write
     * the roster here and the host may not be looking; a flag the leaver can
     * always set needs nobody else to act on it.
     */
    [`left.${uid}`]: true,
  }).catch(goneOrThrow);
}
