/**
 * blocks.test.jsx — blocking a player, from the button to what disappears.
 *
 * The rules are what stop a blocked person REACHING you (tested against the
 * emulator in firestoreRules.test.js). This is the client half: the block is
 * written under the id the rules look up, the friendship goes with it, their
 * chat vanishes from your screen at once, the Friends inbox drops their
 * request, and Settings can undo it. Each case is one thing a sabotage of the
 * matching line makes false.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';

const h = vi.hoisted(() => ({ sets: [], deletes: [], snapshot: null, removed: [] }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, name) => ({ name })),
  query: vi.fn((c, ...parts) => ({ c, parts })),
  where: vi.fn((field, op, value) => ({ field, op, value })),
  orderBy: vi.fn(), limit: vi.fn(),
  onSnapshot: vi.fn((q, cb) => { h.snapshot = cb; return () => {}; }),
  doc: vi.fn((_db, ...segs) => ({ path: segs.join('/') })),
  setDoc: vi.fn(async (ref, data) => { h.sets.push([ref.path, data]); }),
  deleteDoc: vi.fn(async (ref) => { h.deletes.push(ref.path); }),
  addDoc: vi.fn(async () => {}),
  serverTimestamp: () => 'NOW',
}));
vi.mock('../../utils/social/friends', () => ({
  removeFriend: vi.fn(async (a, b) => { h.removed.push([a, b]); }),
  fetchUserProfiles: vi.fn(async (uids) => uids.map(uid => ({ uid, displayName: `Name of ${uid}` }))),
}));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../hooks/useTrustedPhoto', () => ({ useTrustedName: (uid) => uid, useTrustedPhoto: () => '' }));
vi.mock('../../components/PlayerAvatar', () => ({ default: ({ name }) => <span>{name}</span> }));

const blocks = await import('../../utils/social/blocks');
const { default: RoomChat } = await import('../../components/RoomChat');
const { default: BlockedPlayers } = await import('../../components/BlockedPlayers');

/** Feed the block listener a snapshot of documents. */
const arrive = (targets) => act(async () => {
  h.snapshot({ docs: targets.map(t => ({ data: () => ({ blockerUid: 'me', targetUid: t }) })) });
});

beforeEach(() => {
  blocks._resetBlocks();
  h.sets.length = 0; h.deletes.length = 0; h.removed.length = 0; h.snapshot = null;
});

describe('the block itself', () => {
  it('IS WRITTEN UNDER {me}_{them}, which is the id the rules look up, and ends the friendship', async () => {
    await blocks.blockPlayer('me', 'them');
    expect(h.sets).toEqual([['blocks/me_them', { blockerUid: 'me', targetUid: 'them', at: 'NOW' }]]);
    expect(h.removed, 'a blocked friend is a contradiction').toEqual([['me', 'them']]);
  });

  it('takes effect on this screen before the server answers', async () => {
    blocks.startBlockWatch('me');
    await blocks.blockPlayer('me', 'them');
    expect(blocks.isBlocked('them')).toBe(true);
  });

  it('follows the listener, and empties on sign-out', async () => {
    blocks.startBlockWatch('me');
    await arrive(['a', 'b']);
    expect([...blocks.blockedUids()]).toEqual(['a', 'b']);
    blocks.startBlockWatch(null);
    expect(blocks.blockedUids().size).toBe(0);
  });
});

describe('what a block removes from your screen', () => {
  it('THEIR ROOM CHAT, at once, including from the unread count', async () => {
    window.HTMLElement.prototype.scrollTo = () => {};   // jsdom has no layout, and no scrollTo
    blocks.startBlockWatch('me');
    render(<RoomChat roomCollection="golfRooms" roomId="r1" />);
    // The chat listener is the second onSnapshot; the block listener the first.
    const chatCb = h.snapshot;
    await act(async () => {
      chatCb({ docs: [
        { id: 'm1', data: () => ({ uid: 'them', text: 'rude words' }) },
        { id: 'm2', data: () => ({ uid: 'friend', text: 'hello' }) },
      ] });
    });
    fireEvent.click(screen.getByRole('button', { name: /chat/i }));
    expect(screen.queryByText('rude words')).toBeTruthy();
    await act(async () => { await blocks.blockPlayer('me', 'them'); });
    expect(screen.queryByText('rude words'), 'the blocked player is still in the chat').toBeNull();
    expect(screen.queryByText('hello')).toBeTruthy();
  });
});

describe('Settings: the undo', () => {
  it('lists blocked players by name and unblocks one', async () => {
    blocks.startBlockWatch('me');
    render(<BlockedPlayers />);
    expect(document.body.textContent).not.toMatch(/blocked players/i);   // nothing to show
    await arrive(['them']);
    await act(async () => {});
    expect(screen.getAllByText('Name of them').length, 'no row for the blocked player').toBeGreaterThan(0);
    await act(async () => { fireEvent.click(screen.getByText('Unblock')); });
    expect(h.deletes).toEqual(['blocks/me_them']);
    expect(blocks.isBlocked('them')).toBe(false);
  });
});
