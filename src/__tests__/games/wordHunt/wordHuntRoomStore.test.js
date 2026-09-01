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
 * The fix is not to reorder nextRound — it is that the deletion never belonged
 * there. A round begins with no entries, and the place that says a round is
 * beginning is beginRound.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls = [];
const mockDeleteDoc = vi.fn(async (ref) => { calls.push(`delete:${ref?._id ?? '?'}`); });
const mockUpdateDoc = vi.fn(async (_ref, data) => { calls.push(`update:${data.phase ?? 'fields'}`); });
const mockGetDocs = vi.fn(async () => {
  calls.push('read-entries');
  return { docs: [{ ref: { _id: 'ann' } }, { ref: { _id: 'bo' } }] };
});

vi.mock('../../../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, ...seg) => ({ _id: seg[seg.length - 1] })),
  collection: vi.fn(() => ({})),
  setDoc: vi.fn(async () => {}),
  updateDoc: (...a) => mockUpdateDoc(...a),
  deleteDoc: (...a) => mockDeleteDoc(...a),
  getDoc: vi.fn(async () => ({ exists: () => false })),
  getDocs: (...a) => mockGetDocs(...a),
  onSnapshot: vi.fn(() => () => {}),
  serverTimestamp: vi.fn(() => 'ts'),
  deleteField: vi.fn(() => '__delete__'),
}));

const store = await import('../../../pages/games/wordHunt/utils/wordHuntRoomStore');

beforeEach(() => { calls.length = 0; vi.clearAllMocks(); });

describe('ending a round', () => {
  it('deletes nothing — it only moves the room out of the reveal', () => {
    /**
     * The bug, stated as the rule that prevents it. Anything this function
     * deletes is deleted while six phones are drawing the final table from it.
     */
    return store.nextRound('ABC123', 1).then(() => {
      expect(mockDeleteDoc, 'nextRound is deleting entries out from under the reveal')
        .not.toHaveBeenCalled();
      expect(mockGetDocs, 'nextRound is still reading the entries to delete them')
        .not.toHaveBeenCalled();
      expect(calls).toEqual(['update:lobby']);
    });
  });

  it('bumps the round and deals a new board', async () => {
    await store.nextRound('ABC123', 3);
    const [, data] = mockUpdateDoc.mock.calls[0];
    expect(data.round).toBe(4);
    expect(data.boardSeed).toBeTruthy();
    expect(data.phase).toBe('lobby');
    expect(data.status).toBe('waiting');
  });

  it('clears ready, so the next round cannot start on last round\'s presses', async () => {
    await store.nextRound('ABC123', 1);
    const [, data] = mockUpdateDoc.mock.calls[0];
    expect(data.ready).toEqual({});
    expect(data.roundEndedAt).toBeNull();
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
