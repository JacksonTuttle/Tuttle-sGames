import { describe, it, expect, vi, beforeEach } from 'vitest';
import { joinRoomByCode } from '../../utils/joinRoom';

vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('../../utils/profilePhoto', () => ({ fetchUserPhotoURL: vi.fn(async () => null) }));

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
