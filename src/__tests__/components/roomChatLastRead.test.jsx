/**
 * roomChatLastRead.test.jsx — the room chat's badge survives a rejoin.
 *
 * "If I send a message and someone responds it gives me a 1 on the bubble.
 * When I look at that chat it dismisses the notification. Then leave and join
 * back into blackjack, it will re pop up and say I have a notification."
 *
 * The unread figure was a COUNT seeded at zero on every mount, so the whole
 * history was new on every visit. It is a STAMP now, kept per account and
 * room on the device, and a message is unread when it is somebody else's and
 * newer than the stamp. Each case below is one thing the count got wrong.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';

const h = vi.hoisted(() => ({ snapshot: null }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, ...segs) => ({ segs })),
  query: vi.fn((c, ...parts) => ({ c, parts })),
  where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(),
  onSnapshot: vi.fn((q, cb) => { h.snapshot = cb; return () => {}; }),
  doc: vi.fn(), setDoc: vi.fn(), deleteDoc: vi.fn(),
  addDoc: vi.fn(async () => {}),
  serverTimestamp: () => 'NOW',
}));
vi.mock('../../utils/social/blocks', () => ({ useBlockedUids: () => new Set() }));
vi.mock('../../hooks/useTrustedPhoto', () => ({ useTrustedName: (uid) => uid, useTrustedPhoto: () => '' }));
vi.mock('../../components/PlayerAvatar', () => ({ default: ({ name }) => <span>{name}</span> }));

const { default: RoomChat } = await import('../../components/RoomChat');
const { loadRoomRead, saveRoomRead, roomReadKey, countUnread } = await import('../../utils/social/chatRead');
const { formatDayLabel } = await import('../../utils/format');

const KEY = roomReadKey('me', 'blackjackTables', 'main');
/** A message with a server stamp, the shape onSnapshot hands back. */
const msg = (id, uid, ms, text = `${uid} says ${id}`) => ({
  id, data: () => ({ uid, text, createdAt: { toMillis: () => ms, toDate: () => new Date(ms) } }),
});
const arrive = (docs) => act(async () => { h.snapshot({ docs }); });
const badge = () => document.querySelector('.room-chat-badge')?.textContent ?? null;
const mount = () => render(<RoomChat roomCollection="blackjackTables" roomId="main" />);

beforeEach(() => {
  localStorage.clear();
  h.snapshot = null;
  window.HTMLElement.prototype.scrollTo = () => {};
});

describe('the room chat badge', () => {
  it('DOES NOT COME BACK ON A REJOIN for a reply you already read', async () => {
    // Visit one: my message, then their reply. Badge says 1; opening reads it.
    mount();
    await arrive([msg('m1', 'me', 1000)]);
    await arrive([msg('m1', 'me', 1000), msg('m2', 'them', 2000)]);
    expect(badge(), 'their reply was not counted').toBe('1');
    fireEvent.click(screen.getByRole('button', { name: /toggle chat/i }));
    expect(badge()).toBeNull();
    expect(loadRoomRead(KEY), 'the marker was not remembered at the reply').toBe(2000);

    // Leave and come back: same history, nothing new.
    cleanup();
    mount();
    await arrive([msg('m1', 'me', 1000), msg('m2', 'them', 2000)]);
    expect(badge(), 'the reply you read came back as unread on the rejoin').toBeNull();
  });

  it('DOES count what was said while you were away', async () => {
    saveRoomRead(KEY, 2000);
    mount();
    await arrive([msg('m1', 'me', 1000), msg('m2', 'them', 2000), msg('m3', 'them', 3000), msg('m4', 'friend', 4000)]);
    expect(badge(), 'two messages newer than the marker').toBe('2');
  });

  it('treats history on a device that has never had the room as read, and what follows as new', async () => {
    mount();
    await arrive([msg('m1', 'them', 1000), msg('m2', 'them', 2000)]);
    expect(badge(), 'history you were not there for is not a notification').toBeNull();
    expect(loadRoomRead(KEY)).toBe(2000);
    await arrive([msg('m1', 'them', 1000), msg('m2', 'them', 2000), msg('m3', 'them', 3000)]);
    expect(badge()).toBe('1');
  });

  it('keeps the marker moving while the panel is open, and never counts your own words', async () => {
    mount();
    await arrive([msg('m1', 'them', 1000)]);
    fireEvent.click(screen.getByRole('button', { name: /toggle chat/i }));
    await arrive([msg('m1', 'them', 1000), msg('m2', 'them', 2000)]);
    expect(loadRoomRead(KEY), 'a message read with the panel open did not move the marker').toBe(2000);
    fireEvent.click(screen.getByRole('button', { name: /close chat/i }));
    expect(badge()).toBeNull();
    await arrive([msg('m1', 'them', 1000), msg('m2', 'them', 2000), msg('m3', 'me', 3000)]);
    expect(badge(), 'my own message counted as unread').toBeNull();
  });

  it('is one marker per account AND per room: reading the table does not clear a golf room', () => {
    expect(roomReadKey('me', 'golfRooms', 'r1')).not.toBe(roomReadKey('you', 'golfRooms', 'r1'));
    expect(roomReadKey('me', 'golfRooms', 'r1')).not.toBe(roomReadKey('me', 'golfRooms', 'r2'));
    expect(roomReadKey('me', 'golfRooms', 'r1')).not.toBe(roomReadKey('me', 'blackjackTables', 'r1'));
    saveRoomRead(roomReadKey('me', 'blackjackTables', 'main'), 5000);
    expect(loadRoomRead(roomReadKey('me', 'golfRooms', 'r1')), 'the table\'s marker leaked into a golf room').toBeUndefined();
    expect(countUnread([{ uid: 'them', createdAt: { toMillis: () => 5 } }], 'me', null)).toBe(1);
    expect(countUnread([{ uid: 'them', createdAt: null }], 'me', null), 'an unstamped message is a pending write of your own').toBe(0);
  });
});

describe('the date on a message', () => {
  // "I also think we need to time stamp the messages with the date."
  it('puts a day divider above the first message of each day, and a time in the bubble', async () => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 15, 45).getTime();
    const yesterday = today - 24 * 3600 * 1000;
    mount();
    await arrive([msg('a', 'them', yesterday), msg('b', 'them', yesterday + 60000), msg('c', 'me', today)]);
    fireEvent.click(screen.getByRole('button', { name: /toggle chat/i }));
    const days = [...document.querySelectorAll('.room-chat-day')].map(d => d.textContent);
    expect(days, 'one divider per day, not per message').toEqual(['Yesterday', 'Today']);
    const times = [...document.querySelectorAll('.room-chat-time')].map(d => d.textContent);
    expect(times).toHaveLength(3);
    expect(times[2]).toMatch(/3:45/);
    // Yesterday's message shows a clock time only: the day is on the divider.
    expect(times[0]).toMatch(/3:45/);
    expect(times[0], 'the weekday is back in the bubble').not.toMatch(/,/);
  });

  it('names an older day, and adds the year once it is not this one', () => {
    const now = new Date(2026, 8, 15);
    expect(formatDayLabel(new Date(2026, 8, 15, 9), now)).toBe('Today');
    expect(formatDayLabel(new Date(2026, 8, 14, 23), now)).toBe('Yesterday');
    expect(formatDayLabel(new Date(2026, 8, 10), now)).toMatch(/Thu.*Sep.*10/);
    expect(formatDayLabel(new Date(2025, 11, 25), now)).toMatch(/2025/);
    expect(formatDayLabel(null, now)).toBe('');
  });
});
