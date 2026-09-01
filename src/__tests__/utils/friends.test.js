import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as friendsModule from '../../utils/social/friends';

// ── Shared mock setup ─────────────────────────────────────────────────────────

// `auth` is needed because friends.js now asks guest.js whether the current
// session is a guest before sending a request. currentUser is null here,
// which reads as a signed-in member — the path these tests exercise.
vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));

// We mock firebase/firestore functions that friends.js calls, replacing them
// per-test via vi.mocked / mockResolvedValue / mockImplementation.
const mockGetDoc = vi.fn();
const mockSetDoc = vi.fn();
const mockUpdateDoc = vi.fn();
const mockAddDoc = vi.fn();
const mockDeleteDoc = vi.fn();
const mockDocs = vi.fn();
const mockOnSnapshot = vi.fn();

/**
 * The admin play counter rides on setActiveGame — see the note there. Mocked so
 * the tests below can assert the CALL happens without the real module reaching
 * for Firestore; its own behaviour is covered in gamePlayLog.test.js.
 */
const mockNote = vi.fn();
const mockEnd = vi.fn();
vi.mock('../../utils/stats/gamePlayLog', () => ({
  noteGamePlay: (...a) => mockNote(...a),
  endGamePlay: (...a) => mockEnd(...a),
}));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, col, id) => ({ _col: col, _id: id })),
  collection: vi.fn((_db, col) => ({ _col: col })),
  getDoc: (...args) => mockGetDoc(...args),
  getDocs: (...args) => mockDocs(...args),
  setDoc: (...args) => mockSetDoc(...args),
  updateDoc: (...args) => mockUpdateDoc(...args),
  addDoc: (...args) => mockAddDoc(...args),
  deleteDoc: (...args) => mockDeleteDoc(...args),
  onSnapshot: (...args) => mockOnSnapshot(...args),
  query: vi.fn(q => q),
  where: vi.fn(),
  documentId: vi.fn(),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  arrayUnion: vi.fn(v => ({ __arrayUnion: v })),
  arrayRemove: vi.fn(v => ({ __arrayRemove: v })),
}));

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

// ── findUidByFriendCode ────────────────────────────────────────────────────────

describe('findUidByFriendCode', () => {
  it('returns the uid when a matching code exists', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({ uid: 'abc123' }) });
    const uid = await friendsModule.findUidByFriendCode('ABC123');
    expect(uid).toBe('abc123');
  });

  it('returns null when the code has no owner', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => false });
    const uid = await friendsModule.findUidByFriendCode('XXXXXX');
    expect(uid).toBeNull();
  });

  it('returns null for codes shorter than 6 characters', async () => {
    const uid = await friendsModule.findUidByFriendCode('AB');
    expect(uid).toBeNull();
    expect(mockGetDoc).not.toHaveBeenCalled();
  });

  it('trims whitespace and uppercases before lookup', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({ uid: 'u1' }) });
    await friendsModule.findUidByFriendCode('  abc123  ');
    const ref = mockGetDoc.mock.calls[0][0];
    expect(ref._id).toBe('ABC123');
  });
});

// ── fetchOrCreateFriendCode ───────────────────────────────────────────────────

describe('fetchOrCreateFriendCode', () => {
  it('returns an existing friend code without creating a new one', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ friendCode: 'EXIST1', displayName: 'Alice' }),
    });
    const code = await friendsModule.fetchOrCreateFriendCode('uid1', { displayName: 'Alice' });
    expect(code).toBe('EXIST1');
    expect(mockSetDoc).not.toHaveBeenCalled();
  });

  it('generates and claims a new code when none exists', async () => {
    // First getDoc = user doc (no friendCode), second = friendCodes lookup (not taken)
    mockGetDoc
      .mockResolvedValueOnce({ exists: () => true, data: () => ({}) })
      .mockResolvedValueOnce({ exists: () => false });
    mockSetDoc.mockResolvedValue();

    const code = await friendsModule.fetchOrCreateFriendCode('uid1', { displayName: 'Bob' });

    expect(typeof code).toBe('string');
    expect(code).toHaveLength(6);
    // displayName sync + friendCodes/{code} claim + users/uid1 friendCode write
    expect(mockSetDoc).toHaveBeenCalledTimes(3);
  });

  it('retries when the first code candidate is already taken', async () => {
    mockGetDoc
      .mockResolvedValueOnce({ exists: () => true, data: () => ({}) }) // user doc: no friendCode
      .mockResolvedValueOnce({ exists: () => true })   // first candidate: taken
      .mockResolvedValueOnce({ exists: () => false });  // second candidate: free
    mockSetDoc.mockResolvedValue();

    const code = await friendsModule.fetchOrCreateFriendCode('uid2');
    expect(typeof code).toBe('string');
    expect(code).toHaveLength(6);
  });
});

// ── sendFriendRequest ─────────────────────────────────────────────────────────

describe('sendFriendRequest', () => {
  it('creates a deterministic friendRequests doc with the correct fields', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => false });     // not already friends
    mockDocs.mockResolvedValue({ empty: true, docs: [] });     // no reverse request
    mockSetDoc.mockResolvedValue();

    await friendsModule.sendFriendRequest({
      fromUid: 'a', fromName: 'Alice', fromPhotoURL: null,
      toUid: 'b', toName: 'Bob', toPhotoURL: null,
    });

    const [ref, data] = mockSetDoc.mock.calls[0];
    expect(ref._id).toBe('a_b');   // deterministic id — duplicate sends overwrite, never multiply
    expect(data.fromUid).toBe('a');
    expect(data.toUid).toBe('b');
    expect(data.status).toBe('pending');
    expect(data.createdAt).toBe('SERVER_TS');
  });

  it('does nothing when the two users are already friends', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => true });      // friendship doc exists
    await friendsModule.sendFriendRequest({ fromUid: 'a', toUid: 'b' });
    expect(mockSetDoc).not.toHaveBeenCalled();
    expect(mockAddDoc).not.toHaveBeenCalled();
  });

  it('refuses a request aimed at a guest', async () => {
    // Guests share lobbies with members, so a member's "Add Friend" button
    // sat right next to them and fired happily — at a session with no
    // friends list to receive it.
    // Read order: the target's profile (the guest check) comes first,
    // before the already-friends lookup — nothing proceeds for a guest.
    mockGetDoc.mockResolvedValueOnce({ exists: () => true, data: () => ({ guest: true }) });
    mockDocs.mockResolvedValue({ empty: true, docs: [] });

    await expect(friendsModule.sendFriendRequest({ fromUid: 'a', toUid: 'guest1' }))
      .rejects.toThrow(/guest/i);
    expect(mockSetDoc).not.toHaveBeenCalled();
  });

  it('WRITES NO PHOTO ONTO THE REQUEST, AND DOES NOT GO LOOKING FOR ONE', async () => {
    /**
     * These two assertions used to say the opposite: the function fetched the
     * sender's real photo from users/{uid} and stamped it on the request,
     * because callers kept passing auth.currentUser.photoURL, which this app
     * never writes.
     *
     * All of it is gone. A friendRequest is written by an ordinary client
     * under ordinary rules, so a picture copied onto it is an UNMODERATED
     * image displayed next to a name — the same hole closed everywhere else.
     * FriendsPage renders <PlayerAvatar uid={req.fromUid} /> and looks the
     * moderated photo up itself.
     *
     * The second half matters as much as the first: no photo field AND no
     * extra read. That lookup ran on every single friend request.
     */
    mockGetDoc
      .mockResolvedValueOnce({ exists: () => true, data: () => ({}) })   // target: not a guest
      .mockResolvedValueOnce({ exists: () => false });                   // not friends
    mockDocs.mockResolvedValue({ empty: true, docs: [] });
    mockSetDoc.mockResolvedValue();

    await friendsModule.sendFriendRequest({ fromUid: 'a', toUid: 'b', toName: 'Bob' });

    const [, data] = mockSetDoc.mock.calls[0];
    expect(Object.keys(data).some(k => /photo/i.test(k)),
      `a photo was written onto the request: ${Object.keys(data).join(', ')}`).toBe(false);
    // Two reads: the guest check and the already-friends check. A third would
    // be the profile lookup coming back.
    expect(mockGetDoc.mock.calls.length,
      'an extra profile read crept back in to fetch a photo nothing renders').toBe(2);
    // And the parts that ARE read as a label survive.
    expect(data.fromUid).toBe('a');
    expect(data.toName).toBe('Bob');
  });

  it('still allows a request aimed at an account with no guest flag', async () => {
    // Every profile predating guest mode has no `guest` field at all, and
    // must stay addable.
    mockGetDoc
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ displayName: 'Bob' }) }) // target: no flag
      .mockResolvedValueOnce({ exists: () => false });                                     // not friends
    mockDocs.mockResolvedValue({ empty: true, docs: [] });
    mockSetDoc.mockResolvedValue();

    await friendsModule.sendFriendRequest({ fromUid: 'a', toUid: 'b', toName: 'Bob' });
    expect(mockSetDoc).toHaveBeenCalled();
  });
});

// ── respondToFriendRequest ────────────────────────────────────────────────────

describe('respondToFriendRequest', () => {
  it('creates a sorted friendship doc and deletes the request on accept', async () => {
    mockSetDoc.mockResolvedValue();
    mockDeleteDoc.mockResolvedValue();

    const request = { id: 'req1', fromUid: 'z', toUid: 'a' };
    await friendsModule.respondToFriendRequest(request, true);

    // friendship doc id should be sorted uids joined by _
    const friendshipRef = mockSetDoc.mock.calls[0][0];
    expect(friendshipRef._id).toBe('a_z'); // sorted: a < z

    expect(mockDeleteDoc).toHaveBeenCalledTimes(1);
  });

  it('only deletes the request on decline (no friendship doc)', async () => {
    mockDeleteDoc.mockResolvedValue();

    await friendsModule.respondToFriendRequest({ id: 'req2', fromUid: 'a', toUid: 'b' }, false);

    expect(mockSetDoc).not.toHaveBeenCalled();
    expect(mockDeleteDoc).toHaveBeenCalledTimes(1);
  });
});

// ── removeFriend ──────────────────────────────────────────────────────────────

describe('removeFriend', () => {
  it('deletes the correct sorted-pair friendship doc', async () => {
    mockDeleteDoc.mockResolvedValue();
    await friendsModule.removeFriend('z', 'a');
    const ref = mockDeleteDoc.mock.calls[0][0];
    expect(ref._id).toBe('a_z');
  });
});

// ── setActiveGame / clearActiveGame ───────────────────────────────────────────

describe('setActiveGame / clearActiveGame', () => {
  it('merges activeGame info onto the user doc', async () => {
    mockSetDoc.mockResolvedValue();
    await friendsModule.setActiveGame('uid1', { game: 'golf', roomCode: 'ABC123', status: 'lobby' });
    const [, data, opts] = mockSetDoc.mock.calls[0];
    expect(data.activeGame.game).toBe('golf');
    expect(opts).toEqual({ merge: true });
  });

  it('clears activeGame to null', async () => {
    mockSetDoc.mockResolvedValue();
    await friendsModule.clearActiveGame('uid1');
    const [, data] = mockSetDoc.mock.calls[0];
    expect(data.activeGame).toBeNull();
  });

  it('is a no-op when uid is falsy', async () => {
    await friendsModule.setActiveGame(null, {});
    await friendsModule.clearActiveGame(undefined);
    expect(mockSetDoc).not.toHaveBeenCalled();
  });
});


/**
 * ── THE PLAY COUNTER'S CHOKE POINT ──────────────────────────────────────────
 *
 * "Can you also make an admin stat where it tells me what is the most
 * frequently played games?"
 *
 * The count is taken here rather than from twenty-five screens calling a
 * logGamePlay() of their own, precisely so a twenty-sixth screen cannot forget
 * it. That design is only worth anything while this call actually exists, and
 * deleting it breaks NOTHING otherwise: every game still plays, every rejoin
 * card still works, and the admin panel just quietly reports smaller numbers.
 *
 * The same trap the Grand Prix physics carries a comment about — an invisible
 * per-frame call that a screen can omit while looking completely normal.
 */
describe('setActiveGame feeds the play counter', () => {
  it('tells the counter which game was opened', async () => {
    mockSetDoc.mockResolvedValue();
    await friendsModule.setActiveGame('ann', { game: 'blackjack', status: 'playing' });
    // Deferred with a dynamic import to keep it off the first-load chunk, so
    // the call lands several ticks after the write rather than inline — one
    // `await Promise.resolve()` is not enough and this failed on exactly that.
    await vi.waitFor(() => expect(mockNote, 'nothing is counting game plays any more')
      .toHaveBeenCalledWith('ann', { game: 'blackjack', status: 'playing' }));
  });

  it('still writes the rejoin card when the counter throws', async () => {
    // The counter is a stat; the rejoin card is the feature. A stats failure
    // must never be able to take a game screen's presence write with it.
    mockNote.mockImplementationOnce(() => { throw new Error('boom'); });
    mockSetDoc.mockResolvedValue();
    await friendsModule.setActiveGame('ann', { game: 'craps', status: 'playing' });
    await vi.waitFor(() => expect(mockNote).toHaveBeenCalled());
    expect(mockSetDoc).toHaveBeenCalled();
  });

  it('ends the visit when the screen is left', async () => {
    // Without this the next visit to the same game is deduped away as a
    // re-render and never counted at all.
    mockSetDoc.mockResolvedValue();
    await friendsModule.clearActiveGame('ann');
    await vi.waitFor(() => expect(mockEnd, 'leaving a game no longer ends the counted visit')
      .toHaveBeenCalled());
  });
});
