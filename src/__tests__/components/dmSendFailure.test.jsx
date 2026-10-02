/**
 * dmSendFailure.test.jsx — a DM the database refuses is SEEN, and the list
 * the rules read is healed at launch.
 *
 * "DMing isn't working." The error log said "no unresolved faults", because
 * a refused send was caught and dropped by both places that send: the text
 * jumped back into the box and nothing was written down anywhere. The rules
 * refuse a new thread unless the RECIPIENT's friendUids names the sender, and
 * that list was only rebuilt when the recipient opened the Friends page. Two
 * fixes, two halves here: the screen says why and the log records it; and
 * every launch rebuilds the launcher's own list from the friendship documents.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ logged: [], sendError: null, friendships: [], me: {}, sets: [] }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('../../components/PlayerAvatar', () => ({ default: () => <i /> }));
vi.mock('../../utils/errorLog', () => ({ logClientError: vi.fn((e) => { h.logged.push(e); return Promise.resolve(true); }) }));
vi.mock('../../utils/social/dms', () => ({
  dmThreadId: (a, b) => [a, b].sort().join('_'),
  listenDMMessages: () => () => {},
  markDMRead: async () => {},
  sendDM: vi.fn(async () => { if (h.sendError) throw h.sendError; }),
}));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, name) => ({ name })),
  query: vi.fn((c) => c), where: vi.fn(), doc: vi.fn((_db, ...segs) => ({ path: segs.join('/') })),
  getDocs: vi.fn(async () => ({ docs: h.friendships.map(u => ({ data: () => ({ uids: u }) })) })),
  getDoc: vi.fn(async () => ({ exists: () => true, data: () => h.me })),
  setDoc: vi.fn(async (ref, data) => { h.sets.push([ref.path, data]); }),
  updateDoc: vi.fn(), deleteDoc: vi.fn(), onSnapshot: vi.fn(() => () => {}),
  serverTimestamp: () => 'NOW', arrayRemove: vi.fn(), arrayUnion: vi.fn(), limit: vi.fn(), orderBy: vi.fn(),
}));

const { default: DMChatView } = await import('../../components/DMChatView');
const { healFriendUids } = await import('../../utils/social/friends');

beforeEach(() => { h.logged.length = 0; h.sendError = null; h.friendships = []; h.me = {}; h.sets.length = 0; });

const send = (text) => act(async () => {
  fireEvent.change(screen.getByPlaceholderText('Message…'), { target: { value: text } });
  fireEvent.click(screen.getByText('Send'));
});

describe('a refused DM', () => {
  it('SAYS SO ON THE SCREEN and is written to the error log', async () => {
    h.sendError = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
    render(<DMChatView friend={{ uid: 'them', displayName: 'Them' }} onClose={() => {}} />);
    await send('hello?');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/couldn't send/i));
    expect(screen.getByRole('alert').textContent, 'a permission refusal is not a connection problem')
      .toMatch(/no longer be friends/i);
    expect(screen.getByPlaceholderText('Message…').value, 'the text was lost').toBe('hello?');
    expect(h.logged.map(l => l.where)).toEqual(['dm-send']);
  });

  it('blames the connection for anything else', async () => {
    h.sendError = new Error('offline');
    render(<DMChatView friend={{ uid: 'them', displayName: 'Them' }} onClose={() => {}} />);
    await send('hi');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/connection/i));
  });

  it('shows nothing when the send works', async () => {
    render(<DMChatView friend={{ uid: 'them', displayName: 'Them' }} onClose={() => {}} />);
    await send('hi');
    expect(screen.queryByRole('alert')).toBe(null);
    expect(h.logged).toEqual([]);
  });
});

describe('healFriendUids, at launch', () => {
  it('REBUILDS MY LIST FROM THE FRIENDSHIP DOCUMENTS when it is missing somebody', async () => {
    h.friendships = [['me', 'a'], ['b', 'me']];
    h.me = { friendUids: ['a'] };          // b accepted from a toast; never opened Friends
    await healFriendUids('me');
    expect(h.sets).toEqual([['users/me', { friendUids: ['a', 'b'] }]]);
  });

  it('writes nothing when the list already matches', async () => {
    h.friendships = [['me', 'a']];
    h.me = { friendUids: ['a'] };
    await healFriendUids('me');
    expect(h.sets).toEqual([]);
  });

  it('OPENS WITH A DRAFT WHEN IT WAS GIVEN ONE, and sends that', async () => {
    /**
     * The lobby invite panel opens this view pre-filled with a room code,
     * because "tell them the code" is the whole job and the screen already
     * knows it.
     *
     * ASSERTED ON THE REAL VIEW, because the panel's own tests stub this
     * component — they can only prove the prop was PASSED. Sabotage found
     * that hole: dropping `useState(initialText)` left every case over there
     * green while the box opened empty.
     */
    render(<DMChatView friend={{ uid: 'them', displayName: 'Them' }} onClose={() => {}}
      initialText="Come play Word Hunt with me — room code RYKHSQ" />);
    const box = screen.getByPlaceholderText('Message…');
    expect(box.value, 'the draft never reached the box').toContain('RYKHSQ');
  });

  it('AND IS STILL EDITABLE — the draft is a suggestion, not a canned send', async () => {
    // Seeded as initial state rather than from an effect on purpose: a prop
    // that kept writing into the box would undo a player typing over it,
    // which is the first thing anybody does with a prepared message.
    render(<DMChatView friend={{ uid: 'them', displayName: 'Them' }} onClose={() => {}}
      initialText="room code RYKHSQ" />);
    const box = screen.getByPlaceholderText('Message…');
    fireEvent.change(box, { target: { value: 'come on then' } });
    expect(box.value, 'the draft was written back over the typing').toBe('come on then');
  });
});
