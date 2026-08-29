/**
 * photoDirectory.test.js — the lookup that replaced six denormalised copies.
 *
 * A photo is moderated in exactly one document, `users/{uid}.photoURL`, which
 * only the setProfilePhoto function can write. Everything else in the app used
 * to render a COPY of it that had been written into a room, a chat message, a
 * friend request or a leaderboard row by an ordinary client — so the moderation
 * was real and the pictures on screen were not necessarily the moderated ones.
 *
 * This is the thing that reads the moderated document instead. What is tested
 * here is mostly its failure behaviour, because the ways this goes wrong are
 * quiet: a bad cache entry means every avatar in the app is missing for ten
 * minutes, and an unbatched lookup means a leaderboard costs twenty queries
 * instead of two, neither of which throws.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockGetDocs = vi.fn();
vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'users'),
  documentId: vi.fn(() => '__name__'),
  query: vi.fn((...parts) => ({ parts })),
  where: vi.fn((field, op, value) => ({ field, op, value })),
  getDocs: (...args) => mockGetDocs(...args),
}));

const {
  photoFor, watchPhoto, primePhoto, _resetPhotoDirectory, TTL_MS,
} = await import('../../utils/social/photoDirectory');

/** The uids a batch asked for, dug out of the `where(documentId(), 'in', ids)`. */
const idsAskedFor = () => mockGetDocs.mock.calls.map(([q]) =>
  q.parts.find(p => p?.op === 'in').value);

const snapshotOf = (docs) => ({
  docs: Object.entries(docs).map(([id, data]) => ({ id, data: () => data })),
});

/** Subscribe, let the batched flush run, and report what the avatar would show. */
async function resolve(uid) {
  const stop = watchPhoto(uid, () => {});
  await vi.advanceTimersByTimeAsync(1);
  const value = photoFor(uid);
  stop();
  return value;
}

beforeEach(() => {
  vi.useFakeTimers();
  mockGetDocs.mockReset();
  _resetPhotoDirectory();
});
afterEach(() => vi.useRealTimers());

describe('where a photo comes from', () => {
  it('reads users/{uid}.photoURL and nothing else', async () => {
    mockGetDocs.mockResolvedValue(snapshotOf({ alice: { photoURL: 'data:image/jpeg;base64,AAA' } }));
    expect(await resolve('alice')).toBe('data:image/jpeg;base64,AAA');
    expect(idsAskedFor()).toEqual([['alice']]);
  });

  it('BATCHES ONE RENDER PASS INTO ONE QUERY', async () => {
    /**
     * A leaderboard mounts twenty avatars in one commit. If each did its own
     * lookup that is twenty round trips for one screen, every time it opens —
     * which nothing would ever report, it would just be slow. The flush is on a
     * timeout rather than a microtask for exactly this reason: a microtask runs
     * BETWEEN the avatars mounting and batches nothing.
     */
    mockGetDocs.mockResolvedValue(snapshotOf({}));
    const uids = Array.from({ length: 12 }, (_, i) => `u${i}`);
    const stops = uids.map(u => watchPhoto(u, () => {}));
    await vi.advanceTimersByTimeAsync(1);
    stops.forEach(s => s());

    // Twelve uids, ten to an `in` query — two queries, not twelve.
    expect(mockGetDocs, 'one lookup per avatar instead of one per batch')
      .toHaveBeenCalledTimes(2);
    expect(idsAskedFor().flat().sort()).toEqual([...uids].sort());
  });

  it('does not ask twice for a uid it already has', async () => {
    mockGetDocs.mockResolvedValue(snapshotOf({ bob: { photoURL: 'photo-b' } }));
    expect(await resolve('bob')).toBe('photo-b');
    expect(await resolve('bob')).toBe('photo-b');
    expect(mockGetDocs).toHaveBeenCalledTimes(1);
  });

  it('caches "this user has no photo" so a missing uid is not asked for forever',
    async () => {
      // A guest, or a deleted account: the `in` query simply returns no
      // document for that id. That is an answer, and not caching it means the
      // same lookup on every render for the life of the session.
      mockGetDocs.mockResolvedValue(snapshotOf({}));
      expect(await resolve('ghost')).toBe(null);
      expect(await resolve('ghost')).toBe(null);
      expect(mockGetDocs, 'a user with no photo was looked up again')
        .toHaveBeenCalledTimes(1);
    });

  it('asks again once the cache has expired, so a takedown actually lands',
    async () => {
      mockGetDocs.mockResolvedValue(snapshotOf({ cara: { photoURL: 'before' } }));
      expect(await resolve('cara')).toBe('before');

      mockGetDocs.mockResolvedValue(snapshotOf({ cara: { photoURL: null } }));
      await vi.advanceTimersByTimeAsync(TTL_MS + 1);
      expect(await resolve('cara'), 'a cleared photo stayed on screen').toBe(null);
    });

  it('KEEPS SHOWING A STALE PHOTO WHILE ITS REFRESH IS IN FLIGHT', async () => {
    // Otherwise every avatar on screen blinks back to initials on the
    // ten-minute boundary and then blinks back, which looks like a fault.
    mockGetDocs.mockResolvedValue(snapshotOf({ dan: { photoURL: 'still-here' } }));
    expect(await resolve('dan')).toBe('still-here');
    await vi.advanceTimersByTimeAsync(TTL_MS + 1);
    expect(photoFor('dan'), 'the avatar blanked while it revalidated').toBe('still-here');
  });
});

describe('when the lookup fails', () => {
  it('DOES NOT CACHE A FAILURE AS "no photo"', async () => {
    /**
     * Offline, or a rules change, or a quota. If the rejection were written
     * into the cache the way a real answer is, every avatar in the app would
     * sit on initials for a full TTL after the network came back — and nobody
     * would connect the two.
     */
    mockGetDocs.mockRejectedValueOnce(new Error('offline'));
    expect(await resolve('erin')).toBe(null);

    mockGetDocs.mockResolvedValue(snapshotOf({ erin: { photoURL: 'back-online' } }));
    expect(await resolve('erin'), 'a network failure was cached as "no photo"')
      .toBe('back-online');
  });

  it('never throws at a caller, whatever comes back', async () => {
    mockGetDocs.mockRejectedValue(new Error('boom'));
    await expect(resolve('frank')).resolves.toBe(null);
    expect(photoFor(null)).toBe(null);
    expect(photoFor(undefined)).toBe(null);
    expect(watchPhoto(null, () => {})).toBeInstanceOf(Function);
  });
});

describe('telling the avatars', () => {
  it('wakes the components showing that uid, and only those', async () => {
    mockGetDocs.mockResolvedValue(snapshotOf({ gil: { photoURL: 'g' } }));
    const onGil = vi.fn();
    const onOther = vi.fn();
    const stopGil = watchPhoto('gil', onGil);
    const stopOther = watchPhoto('hana', onOther);
    await vi.advanceTimersByTimeAsync(1);
    stopGil(); stopOther();

    expect(onGil).toHaveBeenCalled();
    // hana came back with no document, so her value did not change from the
    // null the avatar already rendered — waking her row would be a wasted
    // render on every leaderboard full of players without photos.
    expect(onOther).not.toHaveBeenCalled();
  });

  it('stops telling a component that has unmounted', async () => {
    mockGetDocs.mockResolvedValue(snapshotOf({ ivy: { photoURL: 'i' } }));
    const cb = vi.fn();
    watchPhoto('ivy', cb)();               // subscribe and immediately unsubscribe
    await vi.advanceTimersByTimeAsync(1);
    expect(cb).not.toHaveBeenCalled();
  });

  it('primePhoto shows your own new picture without waiting for the cache', () => {
    // Called only after setProfilePhoto has ACCEPTED and written the photo, so
    // the value being seeded is the one the server chose. Without it, changing
    // your picture leaves the old one on every other screen for ten minutes.
    const cb = vi.fn();
    const stop = watchPhoto('me', cb);
    primePhoto('me', 'brand-new');
    expect(photoFor('me')).toBe('brand-new');
    expect(cb).toHaveBeenCalled();
    stop();
  });

  it('and primePhoto(uid, null) takes one down the same way', () => {
    primePhoto('me', 'something');
    primePhoto('me', null);
    expect(photoFor('me')).toBe(null);
  });
});
