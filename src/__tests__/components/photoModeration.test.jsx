/**
 * photoModeration.test.jsx — the admin panel that takes a photo down.
 *
 * ── WHY THERE IS A HUMAN STEP AT ALL ────────────────────────────────────────
 *
 * setProfilePhoto runs Cloud Vision before a photo is ever written, and that is
 * the thing standing between an upload and everyone else's screen. But the
 * thresholds are a judgement rather than a fact: "racy" is deliberately held at
 * LIKELY, because at POSSIBLE Vision refuses ordinary beach and swimming
 * photographs and this is a family app full of those. A picture that is
 * unpleasant without being explicit therefore gets through BY DESIGN.
 *
 * So the automatic check is not the whole answer and was never meant to be.
 * This is the other half, and what is tested here is mostly that it cannot
 * quietly do nothing — a takedown screen whose button appears to work is worse
 * than no takedown screen, because somebody walks away believing the picture is
 * gone.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';

const mockSetDoc = vi.fn(async () => {});
const mockDeleteDoc = vi.fn(async () => {});
const mockAdminListUsers = vi.fn();

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'admin' } } }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'users'),
  documentId: vi.fn(() => '__name__'),
  query: vi.fn((...parts) => ({ parts })),
  where: vi.fn((field, op, value) => ({ field, op, value })),
  getDocs: vi.fn(async () => ({ docs: [] })),
  doc: vi.fn((_db, col, id) => ({ col, id })),
  setDoc: (...args) => mockSetDoc(...args),
  deleteDoc: (...args) => mockDeleteDoc(...args),
  serverTimestamp: vi.fn(() => 'NOW'),
  writeBatch: vi.fn(() => ({ delete: vi.fn(), commit: vi.fn(async () => {}) })),
}));
vi.mock('../../utils/economy/coins', () => ({
  adminListUsers: (...args) => mockAdminListUsers(...args),
}));

const PhotoModeration = (await import('../../components/PhotoModeration')).default;
const { adminListPhotos } = await import('../../utils/social/photoModeration');
const { photoFor, _resetPhotoDirectory } = await import('../../utils/social/photoDirectory');

const PIC = 'data:image/jpeg;base64,AAAA';
const OTHER_PIC = 'data:image/jpeg;base64,BBBB';

beforeEach(() => {
  mockSetDoc.mockClear();
  mockDeleteDoc.mockClear();
  mockAdminListUsers.mockReset();
  _resetPhotoDirectory();
});

describe('who appears in the panel', () => {
  it('SHOWS EVERY PLAYER WHO HAS A PHOTO, and nobody who does not', async () => {
    // The panel is a gallery rather than a report queue on purpose: a dozen
    // faces is one short scroll and five seconds to look at, whereas a queue
    // for a dozen photos is a screen that is empty every day until the one day
    // it matters — which is a screen nobody has the habit of opening.
    mockAdminListUsers.mockResolvedValue([
      { uid: 'a', displayName: 'Ann', photoURL: PIC },
      { uid: 'b', displayName: 'Ben' },
      { uid: 'c', displayName: 'Cal', photoURL: null },
      { uid: 'd', displayName: 'Dee', photoURL: OTHER_PIC },
    ]);
    const list = await adminListPhotos();
    expect(list.map(p => p.uid), 'somebody without a photo is in the takedown list')
      .toEqual(['a', 'd']);
  });

  it('ignores a photoURL that is not a string, rather than rendering it', async () => {
    // Nothing writes a non-string here, but this list is built from raw user
    // documents and an <img> given an object renders as a broken image with no
    // explanation of where it came from.
    mockAdminListUsers.mockResolvedValue([
      { uid: 'a', displayName: 'Ann', photoURL: { nested: 'oops' } },
      { uid: 'b', displayName: 'Ben', photoURL: 42 },
    ]);
    expect(await adminListPhotos()).toEqual([]);
  });
});

describe('taking one down', () => {
  const loadPanel = async () => {
    mockAdminListUsers.mockResolvedValue([
      { uid: 'a', displayName: 'Ann', photoURL: PIC },
      { uid: 'd', displayName: 'Dee', photoURL: OTHER_PIC },
    ]);
    render(<PhotoModeration />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /load photos/i })); });
    await waitFor(() => expect(screen.getByText('Ann')).toBeTruthy());
  };

  it('ASKS BEFORE REMOVING, because a photo does not come back', async () => {
    await loadPanel();
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: /^remove$/i })[0]); });
    expect(screen.getByRole('button', { name: /yes, remove/i })).toBeTruthy();
    expect(mockSetDoc, 'the first tap already wrote').not.toHaveBeenCalled();
  });

  it('and cancelling really does leave it alone', async () => {
    await loadPanel();
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: /^remove$/i })[0]); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /cancel/i })); });
    expect(mockSetDoc).not.toHaveBeenCalled();
    expect(screen.getByText('Ann')).toBeTruthy();
  });

  it('WRITES null TO THAT PLAYER, and only that player', async () => {
    await loadPanel();
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: /^remove$/i })[0]); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /yes, remove/i })); });

    await waitFor(() => expect(mockSetDoc).toHaveBeenCalledTimes(1));
    const [ref, data, opts] = mockSetDoc.mock.calls[0];
    expect(ref).toEqual({ col: 'users', id: 'a' });
    expect(data).toEqual({ photoURL: null });
    // merge, or the write replaces the whole profile — coins, streak and all.
    expect(opts, 'the takedown overwrote the rest of the profile').toEqual({ merge: true });
  });

  it('drops the row, so the panel cannot show a photo it has just removed', async () => {
    await loadPanel();
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: /^remove$/i })[0]); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /yes, remove/i })); });
    await waitFor(() => expect(screen.queryByText('Ann')).toBe(null));
    expect(screen.getByText('Dee'), 'it removed more than the one row').toBeTruthy();
  });

  it('TELLS THE REST OF THE APP, so the avatar goes too', async () => {
    // The admin is very likely looking at that face somewhere else on screen —
    // the coin list, a leaderboard behind the panel. Without this it sits there
    // for the ten-minute cache life, which reads as the takedown not having
    // worked and invites a second, third and fourth tap.
    await loadPanel();
    expect(photoFor('a')).toBe(PIC);
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: /^remove$/i })[0]); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /yes, remove/i })); });
    await waitFor(() => expect(photoFor('a'),
      'the photo stayed on every other screen after being taken down').toBe(null));
  });

  it('SAYS SO WHEN THE WRITE FAILS instead of looking like it worked', async () => {
    // The failure that matters most on this screen. A takedown that silently
    // does nothing leaves an admin believing a picture is gone.
    await loadPanel();
    mockSetDoc.mockRejectedValueOnce(Object.assign(new Error('nope'), { code: 'permission-denied' }));
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: /^remove$/i })[0]); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /yes, remove/i })); });

    await waitFor(() => expect(screen.getByText(/could not remove/i)).toBeTruthy());
    expect(screen.getByText('Ann'), 'the row vanished although the write failed').toBeTruthy();
  });
});

describe('loading', () => {
  it('says something when the list itself cannot be read', async () => {
    mockAdminListUsers.mockRejectedValue(new Error('offline'));
    render(<PhotoModeration />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /load photos/i })); });
    await waitFor(() => expect(screen.getByText(/could not load photos/i)).toBeTruthy());
  });

  it('and says the list is empty rather than showing nothing at all', async () => {
    mockAdminListUsers.mockResolvedValue([{ uid: 'b', displayName: 'Ben' }]);
    render(<PhotoModeration />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /load photos/i })); });
    await waitFor(() => expect(screen.getByText(/nobody has a profile photo/i)).toBeTruthy());
  });
});
