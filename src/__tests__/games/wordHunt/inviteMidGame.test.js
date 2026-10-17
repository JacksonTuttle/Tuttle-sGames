/**
 * inviteMidGame.test.js — somebody can be brought into a room that is already
 * being played, between rounds.
 *
 * ── THE REQUEST ─────────────────────────────────────────────────────────────
 *
 * "Can you make it so that during mid game, like after a round of Word Hunt,
 * you are able to invite more people to the game like how it is at the start?
 * Because if I am playing a round with my gf and my mom also wants to play, we
 * don't want to have to close the room and reopen a new game just to invite my
 * mom."
 *
 * ── THE BUTTON WAS NEVER THE HARD PART ──────────────────────────────────────
 *
 * Putting an invite button on the reveal does nothing on its own. `status` is
 * not this mode's state machine — `phase` is, with four states to status's two
 * — but `status` is what the SHARED invite machinery reads: joinRoomByCode
 * refuses anything that is not 'waiting' with "this game is already in
 * progress", and findRoomByCode prefers a 'waiting' room when a code is typed.
 *
 * beginRound set it to 'playing' and NOTHING EVER SET IT BACK. So from the
 * first round on, a room was shut to newcomers for the rest of its life. An
 * invite sent from the reveal would have arrived, been tapped, and bounced.
 *
 * These cases are about the two halves that actually open the door, and about
 * the half that must stay shut: a round in progress.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ writes: [] }));

vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'host' } } }));
vi.mock('firebase/firestore', async (io) => ({
  ...(await io()),
  doc: (first, ...segs) => ({ path: [first?.path, ...segs].filter(Boolean).join('/') }),
  collection: (_db, ...segs) => ({ path: segs.join('/') }),
  updateDoc: async (ref, data) => { h.writes.push({ path: ref.path, data }); },
  setDoc: async (ref, data) => { h.writes.push({ path: ref.path, data }); },
  getDoc: async () => ({ exists: () => false, data: () => ({}) }),
  getDocs: async () => ({ docs: [] }),
  deleteDoc: async () => {}, onSnapshot: () => () => {},
  serverTimestamp: () => 'NOW', deleteField: () => 'DELETE',
}));
vi.mock('../../../utils/social/setLobbyReady', () => ({ setLobbyReady: async () => true }));
vi.mock('../../../utils/errorLog', () => ({ logClientError: vi.fn() }));

const { revealRoom, beginRound, nextRound, createRoom } =
  await import('../../../pages/games/wordHunt/utils/wordHuntRoomStore');

const lastWrite = () => h.writes.at(-1).data;

beforeEach(() => { h.writes = []; });

describe('whether a room is taking people', () => {
  it('IS OPEN WHILE THE ROUND IS BEING REVEALED, which is what makes the invite work', async () => {
    /**
     * The whole fix. Sabotage: drop `status: 'waiting'` from revealRoom and
     * this fails — and with it, every invite sent from the reveal screen
     * lands on "this game is already in progress".
     */
    await revealRoom('ABCD', ['host']);
    expect(lastWrite().status, 'the room stayed shut between rounds').toBe('waiting');
    expect(lastWrite().phase, 'and it is still the reveal').toBe('reveal');
  });

  it('IS SHUT WHILE A ROUND IS ACTUALLY BEING PLAYED', async () => {
    /**
     * The half that must not move. Somebody dropped into a ninety-second
     * round they did not start has no board, no words and no way to catch up,
     * and the host's reveal gate would then wait on an entry they were never
     * going to write.
     *
     * Sabotage: set 'waiting' in either of these and this fails.
     */
    await beginRound('ABCD');
    expect(lastWrite().status, 'a round in progress was joinable').toBe('playing');
    h.writes = [];
    await nextRound('ABCD', 1);
    expect(lastWrite().status, 'the next round dealt into an open room').toBe('playing');
  });

  it('starts open, as it always did', async () => {
    await createRoom('host', 'Jackson');
    expect(lastWrite().status).toBe('waiting');
    expect(lastWrite().phase).toBe('lobby');
  });

  it('OPENS AND SHUTS IN STEP WITH THE PHASE, round after round', async () => {
    // The two states are kept in step by hand rather than derived, so the
    // sequence is worth walking once: a room that opened and never shut would
    // drop somebody into a live round.
    const seq = [];
    const note = () => seq.push(`${lastWrite().phase ?? '—'}:${lastWrite().status}`);
    await createRoom('host', 'Jackson'); note();
    await beginRound('ABCD'); note();
    await revealRoom('ABCD', ['host']); note();
    await nextRound('ABCD', 1); note();
    await revealRoom('ABCD', ['host']); note();
    expect(seq).toEqual([
      'lobby:waiting', 'loading:playing', 'reveal:waiting',
      'loading:playing', 'reveal:waiting',
    ]);
  });
});
