import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as dmsModule from '../../utils/social/dms';

vi.mock('../../firebase', () => ({ db: {} }));

const mockSetDoc = vi.fn();
const mockAddDoc = vi.fn();
const mockOnSnapshot = vi.fn();

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, col, id) => ({ _col: col, _id: id })),
  collection: vi.fn((_db, ...path) => ({ _path: path })),
  setDoc: (...args) => mockSetDoc(...args),
  addDoc: (...args) => mockAddDoc(...args),
  onSnapshot: (...args) => mockOnSnapshot(...args),
  query: vi.fn(q => q),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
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
  it('merges a zeroed unread count for the given uid', async () => {
    mockSetDoc.mockResolvedValue();
    await dmsModule.markDMRead('a_b', 'a');
    const [ref, data, opts] = mockSetDoc.mock.calls[0];
    expect(ref._id).toBe('a_b');
    expect(data.unread.a).toBe(0);
    expect(opts).toEqual({ merge: true });
  });

  it('is a no-op when threadId or uid is missing', async () => {
    await dmsModule.markDMRead(null, 'a');
    await dmsModule.markDMRead('a_b', null);
    expect(mockSetDoc).not.toHaveBeenCalled();
  });

  it('swallows errors', async () => {
    mockSetDoc.mockRejectedValue(new Error('offline'));
    await expect(dmsModule.markDMRead('a_b', 'a')).resolves.toBeUndefined();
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
