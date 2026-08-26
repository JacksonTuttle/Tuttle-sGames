/**
 * staleFrames.test.jsx — the screen half of the same bug as
 * src/__tests__/hooks/staleFrames.test.jsx.
 *
 * Three screens computed something in an effect that they could have derived
 * while rendering, and an effect runs a frame after the render that triggers
 * it. Each therefore painted one frame of something untrue before correcting
 * itself:
 *
 *  - DMChatView showed the message you had just sent TWICE. It renders the
 *    server's list plus an optimistic copy, and pruned the copy in an effect
 *    keyed on the server's list — so the frame where the real message arrived
 *    held both.
 *  - FriendProfileModal showed the NEW friend's name above the OLD friend's
 *    friend list, which does not read as loading. It reads as a fact about the
 *    wrong person.
 *  - JoinByLinkPage flashed "Joining…" for a link whose game does not exist,
 *    which was knowable from the URL before anything was rendered at all.
 *
 * ── HOW THESE MEASURE A FRAME ───────────────────────────────────────────────
 *
 * Read this before adding a test here, because the obvious version of each one
 * PASSES WITH THE FIX REMOVED.
 *
 * Testing Library flushes effects before an assertion runs. So "send a message,
 * then count the copies on screen" finds one copy either way — the old code has
 * already pruned the duplicate by the time the test looks. The duplicate frame
 * is the entire bug, and that test cannot see it.
 *
 * So every test here wraps the screen in a React <Profiler>, which calls back
 * on EVERY COMMIT, with the DOM already updated. That turns "what did the
 * player see" into a list, and the assertion is about the whole list rather
 * than about its last entry.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Profiler } from 'react';
import { render, act, screen, fireEvent } from '@testing-library/react';

const h = vi.hoisted(() => ({
  deliver: null,          // hand a DM snapshot to the open chat
  sent: [],
  friendLists: {},
  joinResolvers: {},
}));

vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../utils/social/dms', () => ({
  dmThreadId: (a, b) => [a, b].sort().join('_'),
  sendDM: ({ text }) => { h.sent.push(text); return Promise.resolve(); },
  listenDMMessages: (_id, cb) => { h.deliver = cb; cb([]); return () => {}; },
  markDMRead: () => Promise.resolve(),
}));
vi.mock('../../utils/social/friends', () => ({
  fetchFriendUids: (uid) => Promise.resolve(h.friendLists[uid] || []),
  fetchUserProfiles: (uids) => Promise.resolve(uids.map(u => ({ uid: u, displayName: u }))),
  sendFriendRequest: () => Promise.resolve(),
}));
vi.mock('../../utils/social/joinRoom', () => ({
  joinRoomByCode: () => new Promise(() => {}),   // never settles: stays "joining"
}));
vi.mock('react-router-dom', () => ({
  useNavigate: () => () => {},
  useParams: () => h.params,
}));

import DMChatView from '../../components/DMChatView';
import FriendProfileModal from '../../components/FriendProfileModal';
import JoinByLinkPage from '../../pages/JoinByLinkPage';

/**
 * Renders `ui` and writes down the whole document's text after every commit.
 *
 * The document rather than the container: DMChatView and FriendProfileModal
 * both go through createPortal, so nothing they draw is inside it.
 */
/**
 * Types `text` into the chat box and presses Send.
 *
 * fireEvent rather than setting .value and dispatching by hand: the input is
 * controlled, so React ignores a raw assignment and the send goes out empty.
 * The first version of this file did it by hand, and the duplicate-message test
 * passed because nothing was ever sent — it found no duplicates because it
 * found no messages. The "still shows the message" test below is what caught
 * that, and is why it is here.
 */
function sendMessage(text) {
  fireEvent.change(screen.getByPlaceholderText('Message…'), { target: { value: text } });
  fireEvent.click(screen.getByText('Send'));
}

function renderRecording(ui) {
  const frames = [];
  const snap = () => frames.push(document.body.textContent || '');
  const wrap = (node) => (
    <Profiler id="screen" onRender={snap}>{node}</Profiler>
  );
  const { rerender, container } = render(wrap(ui));
  return { frames, container, rerender: (next) => rerender(wrap(next)) };
}

/** How many times `text` appears in a frame. */
const times = (frame, text) => frame.split(text).length - 1;

beforeEach(() => {
  h.deliver = null;
  h.sent = [];
  h.friendLists = { alice: ['ally-1', 'ally-2'], bob: ['bobby-1'] };
  h.params = { game: 'golf', code: 'ABC123' };
});

describe('DMChatView', () => {
  const friend = { uid: 'alice', displayName: 'Alice', lastSeen: null };

  it('NEVER SHOWS A SENT MESSAGE TWICE, not even for one frame', async () => {
    const { frames } = renderRecording(<DMChatView friend={friend} onClose={() => {}} />);

    // Type it and send it — this is the optimistic copy going up.
    await act(async () => { sendMessage('on my way'); });
    expect(times(document.body.textContent, 'on my way'),
      'nothing was sent, so this test had nothing to look at').toBe(1);

    frames.length = 0;
    // Firestore catches up and the real message arrives.
    await act(async () => {
      h.deliver([{ id: 'real-1', uid: 'me', text: 'on my way', createdAt: null }]);
    });

    expect(frames.length, 'no commit was recorded — the probe is broken')
      .toBeGreaterThan(0);
    const doubled = frames.filter(f => times(f, 'on my way') > 1);
    expect(doubled,
      'the message the player just sent appeared twice on screen. That is the '
      + 'optimistic copy and the real one rendered together, which is what '
      + 'pruning the copy in an effect looks like.')
      .toEqual([]);
  });

  it('STAYS SCROLLED TO THE BOTTOM when a sent message is confirmed', async () => {
    // ── THE REGRESSION THIS EXISTS TO CATCH ─────────────────────────────────
    //
    // Reported as "the friends section is all weird". Batching the two writes
    // above — which is what stops the duplicate — also stopped the message
    // COUNT from changing at the moment a sent message is confirmed, and the
    // scroll-to-bottom effect was keyed on that count.
    //
    // The count is not the height. An optimistic copy has no createdAt, so it
    // renders with no timestamp line; the confirmed message has one. Same
    // count, taller list, nothing scrolled — and your own last message sits
    // below the fold.
    //
    // ── A FAKE LAYOUT, BECAUSE JSDOM HAS NONE ───────────────────────────────
    //
    // scrollHeight is 0 for everything in jsdom, which would make this pass no
    // matter what. So the list gets a scrollHeight that actually depends on
    // what is in it: a fixed height per message, plus more for each timestamp.
    // That is the only property of real layout this test needs, and it is the
    // exact one the bug turns on.
    const { container } = renderRecording(
      <DMChatView friend={friend} onClose={() => {}} />,
    );
    const list = document.querySelector('.dm-chat-messages');
    expect(list, 'the message list is not where this test thinks it is').toBeTruthy();
    Object.defineProperty(list, 'scrollHeight', {
      configurable: true,
      get() {
        return this.querySelectorAll('.dm-chat-msg').length * 100
          + this.querySelectorAll('.dm-chat-time').length * 20;
      },
    });

    await act(async () => { sendMessage('are you playing tonight'); });
    expect(list.scrollTop, 'never scrolled for the message being sent at all')
      .toBe(list.scrollHeight);
    const beforeConfirm = list.scrollHeight;

    // The server confirms it, and hands back a createdAt — so the bubble grows
    // by a timestamp line while the number of messages stays the same.
    await act(async () => {
      h.deliver([{
        id: 'real-1', uid: 'me', text: 'are you playing tonight',
        createdAt: { toDate: () => new Date(0) },
      }]);
    });

    expect(list.scrollHeight,
      'the list did not actually get taller, so this test proved nothing')
      .toBeGreaterThan(beforeConfirm);
    expect(list.scrollTop,
      'the chat did not follow the message down. The bubble grew by a timestamp '
      + 'line when the server confirmed it, and the view stayed where the '
      + 'bottom used to be — so your own last message is under the fold.')
      .toBe(list.scrollHeight);
    expect(container).toBeTruthy();
  });

  it('still shows the message — once', async () => {
    // The guard against "fixing" this by never rendering pending messages: the
    // whole point of the optimistic copy is that it appears IMMEDIATELY.
    renderRecording(<DMChatView friend={friend} onClose={() => {}} />);
    await act(async () => { sendMessage('hello'); });
    expect(times(document.body.textContent, 'hello'), 'the sent message never appeared')
      .toBe(1);
    await act(async () => {
      h.deliver([{ id: 'real-1', uid: 'me', text: 'hello', createdAt: null }]);
    });
    expect(times(document.body.textContent, 'hello'), 'it vanished once confirmed')
      .toBe(1);
  });
});

describe('FriendProfileModal', () => {
  const props = { me: { uid: 'me' }, relatedUids: new Set(), onClose: () => {} };
  const alice = { uid: 'alice', displayName: 'Alice', lastSeen: null };
  const bob = { uid: 'bob', displayName: 'Bob', lastSeen: null };

  // The list itself starts collapsed — deliberately, since 25 friends is a long
  // scroll before you reach the buttons the card is for. But the HEADING
  // carries the count, and the count is loaded data, so "Bob's Friends (2)" is
  // the stale frame stated in four characters. Alice has two friends and Bob
  // has one, so the two are never confusable.
  const countFor = (frame, name) => frame.match(new RegExp(`${name}'s Friends \\((\\d+)\\)`))?.[1];

  it('NEVER SHOWS ONE FRIEND\'S NAME OVER ANOTHER\'S FRIEND COUNT', async () => {
    const { frames, rerender } = renderRecording(<FriendProfileModal friend={alice} {...props} />);
    await act(async () => {});          // let Alice's list land
    expect(countFor(document.body.textContent, 'Alice'),
      'Alice\'s friends never loaded, so there was no stale value to carry')
      .toBe('2');

    frames.length = 0;
    // Tapping through from Alice's card to Bob's — the modal stays mounted and
    // only the friend prop changes, which is what made the stale frame visible.
    await act(async () => { rerender(<FriendProfileModal friend={bob} {...props} />); });

    expect(frames.length).toBeGreaterThan(0);
    const mixed = frames
      .map(f => countFor(f, 'Bob'))
      .filter(n => n !== undefined && n !== '1');
    expect(mixed,
      'Bob\'s profile was showing Alice\'s friend count. A viewer cannot tell '
      + 'that from a loaded profile, so it does not read as loading — it reads '
      + 'as a claim about Bob.')
      .toEqual([]);
  });

  it('still loads the friend list it was opened for', async () => {
    renderRecording(<FriendProfileModal friend={bob} {...props} />);
    await act(async () => {});
    expect(countFor(document.body.textContent, 'Bob')).toBe('1');
  });
});

describe('JoinByLinkPage', () => {
  it('SAYS A BAD LINK IS BAD WITHOUT PRETENDING TO JOIN FIRST', async () => {
    h.params = { game: 'not-a-game', code: 'ABC123' };
    const { frames } = renderRecording(<JoinByLinkPage />);
    expect(frames.length).toBeGreaterThan(0);
    const pretended = frames.filter(f => !f.includes('Unknown game'));
    expect(pretended,
      'a link to a game that does not exist rendered a joining screen before '
      + 'admitting it. Whether the game exists is knowable from the URL.')
      .toEqual([]);
  });

  it('does try to join a link that names a real game', async () => {
    // The guard against "fixing" this by refusing everything.
    h.params = { game: 'golf', code: 'ABC123' };
    renderRecording(<JoinByLinkPage />);
    await act(async () => {});
    expect(document.body.textContent).not.toContain('Unknown game');
  });
});
