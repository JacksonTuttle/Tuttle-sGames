/**
 * wordHuntRoomStore.test.js — nothing is deleted while somebody is reading it.
 *
 * ── THE BUG ─────────────────────────────────────────────────────────────────
 *
 * "When I click play again anyway, for some reason it only showed Lilly and not
 * myself?" — with a screenshot of the final table holding one player where a
 * moment earlier it held two, winner banner gone.
 *
 * nextRound deleted every entry and THEN moved the room out of the reveal.
 * Every phone was still drawing that table from `entries`, so the deletions
 * arrived as snapshots and the table shrank on screen, one row at a time, in
 * front of the people reading it.
 *
 * The fix at the time was that the deletion never belonged there: a round
 * begins with no entries, and the place that says a round is beginning is
 * beginRound. Since then Play again has stopped routing through the lobby (so
 * nobody readies up twice), which put a deletion back in nextRound — AFTER the
 * phase moves, so every phone is on the loading screen before a row goes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls = [];
const mockDeleteDoc = vi.fn(async (ref) => { calls.push(`delete:${ref?._id ?? '?'}`); });
const mockUpdateDoc = vi.fn(async (_ref, data) => { calls.push(`update:${data.phase ?? 'fields'}`); });
const mockGetDocs = vi.fn(async () => {
  calls.push('read-entries');
  return { docs: [{ ref: { _id: 'ann' } }, { ref: { _id: 'bo' } }] };
});
const mockGetDoc = vi.fn(async () => ({ exists: () => false }));

vi.mock('../../../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, ...seg) => ({ _id: seg[seg.length - 1] })),
  collection: vi.fn(() => ({})),
  setDoc: vi.fn(async () => {}),
  updateDoc: (...a) => mockUpdateDoc(...a),
  deleteDoc: (...a) => mockDeleteDoc(...a),
  getDoc: (...a) => mockGetDoc(...a),
  getDocs: (...a) => mockGetDocs(...a),
  onSnapshot: vi.fn(() => () => {}),
  serverTimestamp: vi.fn(() => 'ts'),
  deleteField: vi.fn(() => '__delete__'),
}));

const store = await import('../../../pages/games/wordHunt/utils/wordHuntRoomStore');

beforeEach(() => { calls.length = 0; vi.clearAllMocks(); });

describe('ending a round — Play again', () => {
  it('DEALS THE NEXT ROUND, rather than opening a lobby that asks everyone again', async () => {
    /**
     * "To play another round, you basically have to ready up twice." Play
     * again is gated on everybody being ready, so a lobby after it that clears
     * `ready` and waits for the same presses is a second question with the
     * same answer.
     */
    await store.nextRound('ABC123', 1);
    const [, data] = mockUpdateDoc.mock.calls[0];
    expect(data.phase, 'the room went back to the lobby').toBe('loading');
    expect(data.status).toBe('playing');
    expect(data.loaded).toEqual({});
  });

  it('moves the room BEFORE deleting anything, so no table shrinks under a reader', async () => {
    /**
     * The original bug, as the order that prevents it. Anything deleted while
     * the phase is still 'reveal' is deleted while six phones are drawing the
     * final table from it.
     */
    await store.nextRound('ABC123', 1);
    expect(calls).toEqual([
      'update:loading',
      'read-entries',
      'delete:ann',
      'delete:bo',
    ]);
  });

  it('bumps the round and deals a new board', async () => {
    await store.nextRound('ABC123', 3);
    const [, data] = mockUpdateDoc.mock.calls[0];
    expect(data.round).toBe(4);
    expect(data.boardSeed).toBeTruthy();
  });

  it('clears ready, so the round after next cannot start on this round\'s presses', async () => {
    await store.nextRound('ABC123', 1);
    const [, data] = mockUpdateDoc.mock.calls[0];
    expect(data.ready).toEqual({});
    expect(data.roundEndedAt).toBeNull();
  });

  it('does not swallow a failed delete', async () => {
    // Stale entries are filtered out on the read side, so a survivor cannot
    // reach a reveal — but a collection that keeps growing is worth a message.
    mockDeleteDoc.mockRejectedValueOnce(new Error('permission-denied'));
    await expect(store.nextRound('ABC123', 1)).rejects.toThrow();
  });
});

describe('starting a round', () => {
  it('clears the old entries FIRST, then moves the room', async () => {
    /**
     * The order matters in the other direction here. If the room went to
     * 'loading' before the deletes landed, a phone could deal its board and
     * submit into a collection still holding the last round's documents.
     */
    await store.beginRound('ABC123');
    expect(calls).toEqual([
      'read-entries',
      'delete:ann',
      'delete:bo',
      'update:loading',
    ]);
  });

  it('does not swallow a failed delete', async () => {
    // A round that starts with somebody's previous words still in the
    // collection puts those words in the next reveal, under their name. Better
    // for the round not to start.
    mockDeleteDoc.mockRejectedValueOnce(new Error('permission-denied'));
    await expect(store.beginRound('ABC123')).rejects.toThrow();
    expect(mockUpdateDoc, 'the room moved on despite an entry surviving')
      .not.toHaveBeenCalled();
  });

  it('resets the barrier and the ready gate', async () => {
    await store.beginRound('ABC123');
    const [, data] = mockUpdateDoc.mock.calls[0];
    expect(data).toMatchObject({
      phase: 'loading', status: 'playing', loaded: {}, startAt: null,
      ready: {}, roundEndedAt: null,
    });
  });
});

/**
 * ── THE ROOM THAT WAS DELETED WHILE SOMEBODY WAS WRITING TO IT ──────────────
 *
 * "No document to update: …/wordHuntRooms/NS7A5T", reported by the app about
 * itself from /word-hunt/friends/lobby/:id on 2.92.0.0. Its stack was pure
 * Firestore internals — the error is built when the WRITE STREAM answers, a
 * server round-trip after the tap, so nothing in this app was still on the
 * stack to name.
 *
 * What happened is the ordinary end of a room: the host closes it, the document
 * is deleted, and another phone's write to it lands a moment later. beginRound,
 * nextRound and leaveRoom were all issued with no catch, so that rejection went
 * to window.onunhandledrejection and became a bug report about behaviour that
 * is not a bug. leaveRoom's cost was worse than the noise — it is `await`ed
 * ahead of navigate('/home'), so the person who tapped Leave was never sent
 * home.
 *
 * The pair of expectations below is the whole fix: `not-found` resolves,
 * everything else still rejects. Forgiving all failures here would hide an
 * offline or permission fault as a round that quietly never started.
 */
const gone = () => Object.assign(
  new Error('No document to update: projects/tuttlesgames-3233e/databases/'
    + '(default)/documents/wordHuntRooms/NS7A5T'),
  { code: 'not-found' },
);
const denied = () => Object.assign(
  new Error('Missing or insufficient permissions.'),
  { code: 'permission-denied' },
);
/** A room that is still there when leaveRoom reads it, and gone when it writes. */
const stillThere = () => mockGetDoc.mockResolvedValueOnce({
  exists: () => true,
  data: () => ({ players: [{ uid: 'ann', name: 'Ann' }, { uid: 'bo', name: 'Bo' }] }),
});

describe('the host closes the room mid-write', () => {
  it('leaving resolves instead of rejecting, so the leaver still gets home', async () => {
    // The exact race: leaveRoom reads the room, the host deletes it, leaveRoom
    // writes. The read guard cannot see this one — it has already happened.
    stillThere();
    mockUpdateDoc.mockRejectedValueOnce(gone());
    await expect(store.leaveRoom('NS7A5T', 'bo', false)).resolves.toBe(store.ROOM_GONE);
  });

  it('starting a round resolves — nothing awaits it, so a rejection is unhandled', async () => {
    mockUpdateDoc.mockRejectedValueOnce(gone());
    await expect(store.beginRound('NS7A5T')).resolves.toBe(store.ROOM_GONE);
  });

  it('play again resolves for the same reason', async () => {
    mockUpdateDoc.mockRejectedValueOnce(gone());
    await expect(store.nextRound('NS7A5T', 2)).resolves.toBe(store.ROOM_GONE);
  });

  it('leaving still rejects when the write failed for a REAL reason', async () => {
    stillThere();
    mockUpdateDoc.mockRejectedValueOnce(denied());
    await expect(store.leaveRoom('NS7A5T', 'bo', false))
      .rejects.toThrow('Missing or insufficient permissions.');
  });

  it('starting a round still rejects when the write failed for a REAL reason', async () => {
    mockUpdateDoc.mockRejectedValueOnce(denied());
    await expect(store.beginRound('NS7A5T'))
      .rejects.toThrow('Missing or insufficient permissions.');
  });

  it('play again still rejects when the write failed for a REAL reason', async () => {
    mockUpdateDoc.mockRejectedValueOnce(denied());
    await expect(store.nextRound('NS7A5T', 2))
      .rejects.toThrow('Missing or insufficient permissions.');
  });
});

describe('leaving mid-round', () => {
  // The rules let a non-host change the roster only in the lobby: mid-round a
  // dropped rival forced the reveal before they had submitted (found by the
  // security review). So a leaver mid-round takes only their own flags, and
  // the reveal waits its grace for them like any straggler. In the lobby the
  // roster still shrinks, or the lobby would show a ghost.
  const room = (phase) => ({
    exists: () => true,
    data: () => ({ phase, players: [{ uid: 'ann', name: 'A' }, { uid: 'bo', name: 'B' }] }),
  });

  it('TAKES ONLY YOUR OWN FLAGS - the roster is not written', async () => {
    mockGetDoc.mockResolvedValueOnce(room('playing'));
    await store.leaveRoom('NS7A5T', 'bo', false);
    const payload = mockUpdateDoc.mock.calls[0][1];
    expect(payload, 'the roster was written mid-round').not.toHaveProperty('players');
    expect(payload['loaded.bo']).toBe('__delete__');
    expect(payload['ready.bo']).toBe('__delete__');
  });

  it('in the lobby the roster shrinks as before', async () => {
    mockGetDoc.mockResolvedValueOnce(room('lobby'));
    await store.leaveRoom('NS7A5T', 'bo', false);
    const payload = mockUpdateDoc.mock.calls[0][1];
    expect(payload.players).toEqual([{ uid: 'ann', name: 'A' }]);
  });
});
