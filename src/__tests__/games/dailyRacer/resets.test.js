/**
 * resets.test.js — what an admin reset actually clears.
 *
 * A player's racing day lives in three collections, and a reset that only
 * cleared the official run left the job half-done: the old practice lap
 * stayed on Best Times, and if it was the day's fastest they remained the
 * ghost everyone else raced.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: null } }));

const mockDeleteDoc = vi.fn();
const mockGetDoc = vi.fn();
const mockGetDocs = vi.fn();
const mockBatchDelete = vi.fn();
const mockCommit = vi.fn();

vi.mock('firebase/firestore', () => ({
  doc: (_db, coll, id) => ({ _path: `${coll}/${id}` }),
  collection: (_db, coll) => ({ _coll: coll }),
  query: (c) => c,
  where: () => ({}),
  orderBy: () => ({}),
  limit: () => ({}),
  deleteDoc: (...a) => mockDeleteDoc(...a),
  getDoc: (...a) => mockGetDoc(...a),
  getDocs: (...a) => mockGetDocs(...a),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  onSnapshot: vi.fn(),
  serverTimestamp: () => 'SERVER_TS',
  increment: (n) => ({ _inc: n }),
  runTransaction: vi.fn(),
  writeBatch: () => ({ delete: mockBatchDelete, commit: mockCommit }),
}));

const racer = await import('../../../utils/daily/dailyRacer');

const deletedPaths = () => mockDeleteDoc.mock.calls.map(c => c[0]._path);

beforeEach(() => {
  vi.clearAllMocks();
  mockDeleteDoc.mockResolvedValue();
  mockCommit.mockResolvedValue();
});

describe('resetDailyRacerTime', () => {
  it('clears the official run AND the practice best', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => false });
    await racer.resetDailyRacerTime('u1');

    const paths = deletedPaths();
    expect(paths.some(p => p.startsWith('dailyRacerTimes/'))).toBe(true);
    expect(paths.some(p => p.startsWith('dailyRacerBests/'))).toBe(true);
  });

  it("clears the day's ghost when it belongs to that player", async () => {
    mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({ uid: 'u1' }) });
    await racer.resetDailyRacerTime('u1');
    expect(deletedPaths().some(p => p.startsWith('dailyRacerGhosts/'))).toBe(true);
  });

  it("leaves someone else's ghost alone", async () => {
    // The ghost is one shared doc for the whole day — resetting one racer
    // must not wipe the lap another player set.
    mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({ uid: 'someone-else' }) });
    await racer.resetDailyRacerTime('u1');
    expect(deletedPaths().some(p => p.startsWith('dailyRacerGhosts/'))).toBe(false);
  });

  it('still succeeds when the ghost lookup fails', async () => {
    mockGetDoc.mockRejectedValue(new Error('offline'));
    await expect(racer.resetDailyRacerTime('u1')).resolves.toBe(true);
    expect(deletedPaths().some(p => p.startsWith('dailyRacerBests/'))).toBe(true);
  });

  it('reports failure when the real deletes are rejected', async () => {
    mockDeleteDoc.mockRejectedValue(new Error('permission-denied'));
    await expect(racer.resetDailyRacerTime('u1')).resolves.toBe(false);
  });
});

describe('resetAllDailyRacerTimes', () => {
  it('batch-deletes both the times and the bests for today', async () => {
    mockGetDocs
      .mockResolvedValueOnce({ docs: [{ ref: { _path: 'dailyRacerTimes/a' } }] })
      .mockResolvedValueOnce({ docs: [{ ref: { _path: 'dailyRacerBests/a' } }] });

    await expect(racer.resetAllDailyRacerTimes()).resolves.toBe(true);
    const batched = mockBatchDelete.mock.calls.map(c => c[0]._path);
    expect(batched).toContain('dailyRacerTimes/a');
    expect(batched).toContain('dailyRacerBests/a');
    expect(mockCommit).toHaveBeenCalledTimes(1);   // one atomic commit
  });
});

describe('clearLocalRacerPractice', () => {
  it('removes the local attempt counter for the given day', () => {
    const removed = [];
    vi.stubGlobal('localStorage', {
      removeItem: (k) => removed.push(k),
      getItem: () => null,
      setItem: () => {},
    });
    racer.clearLocalRacerPractice('2026-08-09');
    expect(removed).toEqual(['dailyRacer_2026-08-09']);
    vi.unstubAllGlobals();
  });

  it('never throws when storage is unavailable', () => {
    // Private browsing and quota errors must not break an admin reset.
    vi.stubGlobal('localStorage', {
      removeItem: () => { throw new Error('denied'); },
    });
    expect(() => racer.clearLocalRacerPractice('2026-08-09')).not.toThrow();
    vi.unstubAllGlobals();
  });
});
