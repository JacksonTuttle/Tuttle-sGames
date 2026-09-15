/**
 * dmNewMessagesLine.test.jsx — the DM thread shows where you left off.
 *
 * "I feel like we should add that feature [last read] in the DMs as well."
 * The thread keeps a lastRead stamp per party (dms.js). Opening the view
 * marks it read and gets the PREVIOUS stamp back; the NEW MESSAGES line sits
 * above the first message from the friend newer than that, and stays put
 * while you read even though every arriving message marks read again.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';

const h = vi.hoisted(() => ({ deliver: null, marks: [], previous: [] }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('../../components/PlayerAvatar', () => ({ default: () => <i /> }));
vi.mock('../../utils/errorLog', () => ({ logClientError: vi.fn() }));
vi.mock('../../utils/social/dms', () => ({
  dmThreadId: (a, b) => [a, b].sort().join('_'),
  sendDM: async () => {},
  listenDMMessages: (id, cb) => { h.deliver = cb; return () => {}; },
  // Each call answers with the next scripted "previous stamp".
  markDMRead: async (id, uid) => { h.marks.push(uid); return h.previous.shift() ?? null; },
}));

const { default: DMChatView } = await import('../../components/DMChatView');

const stamp = (ms) => ({ toMillis: () => ms, toDate: () => new Date(ms) });
const now = Date.now();
const m = (id, uid, ms) => ({ id, uid, text: `${id}`, createdAt: stamp(ms) });
const lineBefore = () => {
  const line = document.querySelector('.dm-chat-new');
  return line ? line.nextElementSibling?.querySelector('.dm-chat-text')?.textContent : null;
};
const friend = { uid: 'them', displayName: 'Them' };

beforeEach(() => { h.deliver = null; h.marks = []; h.previous = []; });

describe('the NEW MESSAGES line', () => {
  it('SITS ABOVE THE FIRST OF THEIR MESSAGES YOU HAD NOT READ, and stays there as more arrive', async () => {
    h.previous = [stamp(now - 5000), stamp(now + 60000)];   // where I left off; then the stamp this open wrote
    render(<DMChatView friend={friend} onClose={() => {}} />);
    await act(async () => {
      h.deliver([m('a', 'them', now - 9000), m('b', 'me', now - 7000), m('c', 'them', now - 3000), m('d', 'them', now - 1000)]);
    });
    expect(lineBefore(), 'the line is not above the first unread message from them').toBe('c');
    expect(document.querySelectorAll('.dm-chat-new'), 'one line, not one per unread message').toHaveLength(1);

    // A new message arrives: the view marks read again, whose "previous" is
    // now this open's own stamp. The line must not jump to the new message.
    await act(async () => {
      h.deliver([m('a', 'them', now - 9000), m('b', 'me', now - 7000), m('c', 'them', now - 3000), m('d', 'them', now - 1000), m('e', 'them', now)]);
    });
    expect(h.marks.length, 'arrivals no longer mark the thread read').toBeGreaterThanOrEqual(2);
    expect(lineBefore(), 'the line moved after the thread was marked read again').toBe('c');
  });

  it('draws no line when the thread never had a stamp for you, or when nothing is new', async () => {
    h.previous = [null];
    render(<DMChatView friend={friend} onClose={() => {}} />);
    await act(async () => { h.deliver([m('a', 'them', now - 9000)]); });
    expect(document.querySelector('.dm-chat-new'), 'a line above the whole history says every old message is new').toBeNull();
  });

  it('treats a message stamped exactly at the marker as read, not new', async () => {
    h.previous = [stamp(now - 5000)];
    render(<DMChatView friend={friend} onClose={() => {}} />);
    await act(async () => { h.deliver([m('a', 'them', now - 9000), m('b', 'them', now - 5000), m('c', 'them', now - 1000)]); });
    expect(lineBefore(), 'the line sat above the message the marker was taken from').toBe('c');
  });

  it('ignores your own messages when looking for the first new one', async () => {
    h.previous = [stamp(now - 5000)];
    render(<DMChatView friend={friend} onClose={() => {}} />);
    await act(async () => { h.deliver([m('a', 'them', now - 9000), m('b', 'me', now - 1000)]); });
    expect(document.querySelector('.dm-chat-new')).toBeNull();
  });

  it('labels each day once and shows the clock time under each message', async () => {
    h.previous = [null];
    const day = 24 * 3600 * 1000;
    render(<DMChatView friend={friend} onClose={() => {}} />);
    await act(async () => { h.deliver([m('a', 'them', now - 2 * day), m('b', 'me', now - 2 * day + 1000), m('c', 'them', now)]); });
    const days = [...document.querySelectorAll('.dm-chat-day')].map(d => d.textContent);
    expect(days).toHaveLength(2);
    expect(days[1]).toBe('Today');
    expect(document.querySelectorAll('.dm-chat-time')).toHaveLength(3);
    // The weekday-plus-time form is gone: the day is on the divider now.
    expect(document.querySelector('.dm-chat-time').textContent).not.toMatch(/,/);
  });
});
