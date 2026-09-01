import { describe, it, expect, vi, beforeEach } from 'vitest';
import { joinRoomByCode, findRoomByCode } from '../../utils/social/joinRoom';
import { GAME_INFO } from '../../utils/gameInfo';

vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('../../utils/social/profilePhoto', () => ({ fetchUserPhotoURL: vi.fn(async () => null) }));

const mockGetDoc = vi.fn();
const mockUpdateDoc = vi.fn();

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, col, id) => ({ _col: col, _id: id })),
  getDoc: (...args) => mockGetDoc(...args),
  updateDoc: (...args) => mockUpdateDoc(...args),
  arrayUnion: vi.fn(v => ({ __union: v })),
}));

beforeEach(() => vi.clearAllMocks());

const user = { uid: 'me' };
const displayName = 'TestUser';

describe('joinRoomByCode', () => {
  it('throws when the room does not exist', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => false });
    await expect(
      joinRoomByCode({ roomCollection: 'golfRooms', gameRoute: '/golf', code: 'ABC123', user, displayName })
    ).rejects.toThrow('Room not found');
  });

  it('throws when the game is already in progress and the user is not in it', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({ status: 'playing', players: [] }) });
    await expect(
      joinRoomByCode({ roomCollection: 'golfRooms', gameRoute: '/golf', code: 'ABC123', user, displayName })
    ).rejects.toThrow('already in progress');
  });

  it('returns the game route when the user is already in an in-progress game', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ status: 'playing', players: [{ uid: 'me' }] }),
    });
    const route = await joinRoomByCode({ roomCollection: 'golfRooms', gameRoute: '/golf', code: 'ABC123', user, displayName });
    expect(route).toBe('/golf/game/ABC123');
  });

  it('throws when the room is full', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ status: 'waiting', players: [{ uid: 'p1' }, { uid: 'p2' }], maxHumanPlayers: 2 }),
    });
    await expect(
      joinRoomByCode({ roomCollection: 'golfRooms', gameRoute: '/golf', code: 'ABC123', user, displayName })
    ).rejects.toThrow('full');
  });

  it('adds the user to the room and returns the lobby route', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ status: 'waiting', players: [{ uid: 'host' }], maxHumanPlayers: 6 }),
    });
    mockUpdateDoc.mockResolvedValue();

    const route = await joinRoomByCode({ roomCollection: 'golfRooms', gameRoute: '/golf', code: 'ABC123', user, displayName });

    expect(mockUpdateDoc).toHaveBeenCalledTimes(1);
    expect(route).toBe('/golf/lobby/ABC123');
  });

  it('skips the arrayUnion when the user is already in the waiting room', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ status: 'waiting', players: [{ uid: 'me' }], maxHumanPlayers: 6 }),
    });
    const route = await joinRoomByCode({ roomCollection: 'golfRooms', gameRoute: '/golf', code: 'ABC123', user, displayName });
    expect(mockUpdateDoc).not.toHaveBeenCalled();
    expect(route).toBe('/golf/lobby/ABC123');
  });
});

describe('findRoomByCode', () => {
  // Every room collection, in the order GAME_INFO declares them. Written out
  // by hand on purpose — the last case below compares this against GAME_INFO,
  // and deriving it from GAME_INFO would make that comparison a tautology that
  // passes however many collections go missing.
  const cols = ['golfRooms', 'fivecrownRooms', 'grandPrixRooms', 'wordHuntRooms'];
  const onlyIn = (col, data) => mockGetDoc.mockImplementation(ref =>
    Promise.resolve(ref._col === col
      ? { exists: () => true, data: () => data }
      : { exists: () => false }));

  it('rejects a code that is not six characters without touching Firestore', async () => {
    expect(await findRoomByCode('ABC')).toBeNull();
    expect(mockGetDoc).not.toHaveBeenCalled();
  });

  it('returns null when no game has the code', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => false });
    expect(await findRoomByCode('ABC123')).toBeNull();
  });

  it.each(cols)('finds a room that lives in %s', async (col) => {
    onlyIn(col, { status: 'waiting' });
    const found = await findRoomByCode('ABC123');
    expect(found.collection).toBe(col);
    expect(found.route).toBe(GAME_INFO[found.game].route);
  });

  it('asks every game at once rather than one after another', async () => {
    // Serial lookups would make the miss case as slow as the number of games.
    mockGetDoc.mockResolvedValue({ exists: () => false });
    await findRoomByCode('ABC123');
    expect(mockGetDoc).toHaveBeenCalledTimes(cols.length);
  });

  it('uppercases and trims the code, matching how rooms are keyed', async () => {
    onlyIn('golfRooms', { status: 'waiting' });
    const found = await findRoomByCode('  abc123 ');
    expect(found.collection).toBe('golfRooms');
  });

  it('survives a lookup that is denied, so one closed game cannot break join', async () => {
    mockGetDoc.mockImplementation(ref => ref._col === 'golfRooms'
      ? Promise.reject(new Error('permission-denied'))
      : Promise.resolve({ exists: () => true, data: () => ({ status: 'waiting' }) }));
    const found = await findRoomByCode('ABC123');
    expect(found.collection).toBe('fivecrownRooms');
  });

  it('prefers a room still taking players over a finished one', async () => {
    mockGetDoc.mockImplementation(ref => Promise.resolve(
      ref._col === 'golfRooms'
        ? { exists: () => true, data: () => ({ status: 'finished' }) }
        : { exists: () => true, data: () => ({ status: 'waiting' }) }));
    const found = await findRoomByCode('ABC123');
    expect(found.data.status).toBe('waiting');
  });

  it('covers every joinable game, so no game is unreachable from Join a Game', async () => {
    // The join screen is now the ONLY way in. A room collection missing from
    // GAME_INFO would leave that game's codes permanently "not found".
    expect(Object.values(GAME_INFO).map(i => i.collection).sort()).toEqual([...cols].sort());
  });
});
