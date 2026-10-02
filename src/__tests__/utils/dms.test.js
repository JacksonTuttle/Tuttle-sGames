import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as dmsModule from '../../utils/social/dms';

vi.mock('../../firebase', () => ({ db: {} }));

const mockSetDoc = vi.fn();
const mockAddDoc = vi.fn();
const mockOnSnapshot = vi.fn();
const mockGetDoc = vi.fn(async () => ({ exists: () => false, data: () => undefined }));
// The direction of the sort decides WHICH fifty messages the limit keeps, so
// it is recorded rather than thrown away. See the listenDMMessages case.
const recorded = { orderBy: null, limit: null };

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, col, id) => ({ _col: col, _id: id })),
  collection: vi.fn((_db, ...path) => ({ _path: path })),
  setDoc: (...args) => mockSetDoc(...args),
  addDoc: (...args) => mockAddDoc(...args),
  getDoc: (...args) => mockGetDoc(...args),
  onSnapshot: (...args) => mockOnSnapshot(...args),
  query: vi.fn(q => q),
  where: vi.fn(),
  orderBy: vi.fn((...a) => { recorded.orderBy = a; return { __orderBy: a }; }),
  limit: vi.fn(n => { recorded.limit = n; return { __limit: n }; }),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  increment: vi.fn(n => ({ __increment: n })),
}));

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('dmThreadId', () => {
  it('returns a deterministic sorted-pair id regardless of argument order', () => {
    expect(dmsModule.dmThreadId('z', 'a')).toBe('a_z');
    expect(dmsModule.dmThreadId('a', 'z')).toBe('a_z');
  });
});

describe('sendDM', () => {
  it('adds a message and upserts the thread doc with unread counts', async () => {
    mockAddDoc.mockResolvedValue({ id: 'm1' });
    mockSetDoc.mockResolvedValue();

    await dmsModule.sendDM({ fromUid: 'a', toUid: 'b', text: '  hello  ' });

    expect(mockAddDoc).toHaveBeenCalledTimes(1);
    const [, msgData] = mockAddDoc.mock.calls[0];
    expect(msgData.uid).toBe('a');
    expect(msgData.text).toBe('hello');
    expect(msgData.createdAt).toBe('SERVER_TS');

    expect(mockSetDoc).toHaveBeenCalledTimes(1);
    const [threadRef, threadData, opts] = mockSetDoc.mock.calls[0];
    expect(threadRef._id).toBe('a_b');
    expect(threadData.uids).toEqual(['a', 'b']);
    expect(threadData.lastMessage).toBe('hello');
    expect(threadData.unread.b).toEqual({ __increment: 1 });
    expect(threadData.unread.a).toBe(0);
    // Sending is reading: the sender's marker moves, the recipient's does not.
    expect(threadData.lastRead).toEqual({ a: 'SERVER_TS' });
    expect(opts).toEqual({ merge: true });
  });

  it('is a no-op for empty or whitespace-only text', async () => {
    await dmsModule.sendDM({ fromUid: 'a', toUid: 'b', text: '   ' });
    expect(mockAddDoc).not.toHaveBeenCalled();
    expect(mockSetDoc).not.toHaveBeenCalled();
  });

  it('is a no-op when either uid is missing', async () => {
    await dmsModule.sendDM({ fromUid: null, toUid: 'b', text: 'hi' });
    expect(mockAddDoc).not.toHaveBeenCalled();
  });

  it('truncates overly long messages', async () => {
    mockAddDoc.mockResolvedValue({ id: 'm1' });
    mockSetDoc.mockResolvedValue();
    const longText = 'x'.repeat(600);
    await dmsModule.sendDM({ fromUid: 'a', toUid: 'b', text: longText });
    const [, msgData] = mockAddDoc.mock.calls[0];
    expect(msgData.text).toHaveLength(500);
  });
});

describe('markDMRead', () => {
  it('merges a zeroed unread count AND a fresh lastRead stamp for the given uid', async () => {
    mockSetDoc.mockResolvedValue();
    await dmsModule.markDMRead('a_b', 'a');
    const [ref, data, opts] = mockSetDoc.mock.calls[0];
    expect(ref._id).toBe('a_b');
    expect(data.unread.a).toBe(0);
    expect(data.lastRead).toEqual({ a: 'SERVER_TS' });
    expect(opts).toEqual({ merge: true });
  });

  it('RESOLVES TO THE STAMP THAT WAS THERE BEFORE THE WRITE - where the reader left off', async () => {
    mockSetDoc.mockResolvedValue();
    mockGetDoc.mockResolvedValueOnce({ exists: () => true, data: () => ({ lastRead: { a: 'OLD_A', b: 'OLD_B' } }) });
    await expect(dmsModule.markDMRead('a_b', 'a')).resolves.toBe('OLD_A');
    // Read before written: the order is the whole point.
    expect(mockGetDoc.mock.invocationCallOrder[0]).toBeLessThan(mockSetDoc.mock.invocationCallOrder[0]);
  });

  it('resolves to null for a thread with no stamp, and still moves the marker', async () => {
    mockSetDoc.mockResolvedValue();
    await expect(dmsModule.markDMRead('a_b', 'a')).resolves.toBeNull();
    expect(mockSetDoc).toHaveBeenCalledTimes(1);
  });

  it('is a no-op when threadId or uid is missing', async () => {
    await dmsModule.markDMRead(null, 'a');
    await dmsModule.markDMRead('a_b', null);
    expect(mockSetDoc).not.toHaveBeenCalled();
  });

  it('swallows errors from either the read or the write', async () => {
    mockSetDoc.mockRejectedValue(new Error('offline'));
    await expect(dmsModule.markDMRead('a_b', 'a')).resolves.toBeNull();
    mockGetDoc.mockRejectedValueOnce(new Error('offline'));
    mockSetDoc.mockResolvedValue();
    await expect(dmsModule.markDMRead('a_b', 'a')).resolves.toBeNull();
    expect(mockSetDoc).toHaveBeenCalledTimes(2);
  });
});

describe('listenDMUnreadTotal', () => {
  it('sums unread counts across all threads for the given uid', () => {
    const docs = [
      { data: () => ({ unread: { a: 2 } }) },
      { data: () => ({ unread: { a: 3, b: 5 } }) },
      { data: () => ({}) },
    ];
    mockOnSnapshot.mockImplementation((_q, onNext) => {
      onNext({ forEach: (fn) => docs.forEach(fn) });
      return () => {};
    });

    const cb = vi.fn();
    dmsModule.listenDMUnreadTotal('a', cb);
    expect(cb).toHaveBeenCalledWith(5);
  });

  it('returns a no-op unsubscribe and calls back with 0 when uid is missing', () => {
    const cb = vi.fn();
    const unsub = dmsModule.listenDMUnreadTotal(null, cb);
    expect(cb).not.toHaveBeenCalled();
    expect(typeof unsub).toBe('function');
  });
});

describe('listenDMMessages', () => {
  it('ASKS FOR THE NEWEST MESSAGES AND HANDS THEM BACK OLDEST FIRST', () => {
    /**
     * `orderBy('createdAt', 'asc')` under a `limit` is the FIRST fifty
     * messages, not the most recent fifty - which is what the function says
     * it streams. A thread past the limit therefore froze: the window stayed
     * pinned to the oldest half and nothing new was ever delivered. A game
     * room is short enough to hide that; a DM thread with a family is not.
     * Found next door, in RoomChat, when the room chat stopped raising its
     * unread badge.
     *
     * Both halves are asserted, because they only work as a pair: the query
     * comes back newest-first and every reader below it - the day dividers,
     * the scroll to the bottom, the new-messages line - reads oldest-first.
     *
     * Sabotage: drop the 'desc' and the first expectation fails; drop the
     * .reverse() and the second does.
     */
    const docs = [
      { id: 'c', data: () => ({ uid: 'b', text: 'newest' }) },
      { id: 'b', data: () => ({ uid: 'a', text: 'middle' }) },
      { id: 'a', data: () => ({ uid: 'b', text: 'oldest' }) },
    ];
    mockOnSnapshot.mockImplementation((_q, onNext) => { onNext({ docs }); return () => {}; });

    const cb = vi.fn();
    dmsModule.listenDMMessages('a_b', cb);
    expect(recorded.orderBy, 'the oldest fifty messages again').toEqual(['createdAt', 'desc']);
    expect(cb.mock.calls[0][0].map(m => m.text), 'the thread came out backwards')
      .toEqual(['oldest', 'middle', 'newest']);
  });
});
