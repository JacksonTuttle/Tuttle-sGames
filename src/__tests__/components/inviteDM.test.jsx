/**
 * inviteDM.test.jsx — messaging a friend from a lobby's invite panel.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "Can we make it so that we can DM people through this as well? So I can
 * message my friends to join my lobby." Sent from a Word Hunt room sitting at
 * 1 of 10, with two friends listed and nothing on the screen that could reach
 * anybody who was not already looking at the app.
 *
 * ── THE PART THAT WAS A DEAD END, AND IS THE REAL FIX ───────────────────────
 *
 * The panel listed ONLINE friends only, and its empty state read "None of your
 * friends are online right now" — a dead end dressed as a status. The person
 * you most need when you are alone in a lobby is precisely the one who has not
 * opened the app, so a message button on an online-only list would have been
 * decoration: everybody it could reach was already reachable.
 *
 * So the case that matters here is not "a button exists". It is that an
 * OFFLINE friend is listed and can be messaged.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ friends: [], invites: [], dmProps: [] }));

vi.mock('../../firebase', () => ({
  db: {},
  auth: { currentUser: { uid: 'me', displayName: 'Jackson', email: 'me@example.com' } },
}));
vi.mock('../../utils/social/friends', () => ({
  listenFriendUids: (uid, cb) => { cb(h.friends.map(f => f.uid)); return () => {}; },
  fetchUserProfiles: async () => h.friends,
  sendGameInvite: async (args) => { h.invites.push(args); },
}));
/**
 * The conversation is stubbed, not rendered. What this file is about is
 * WHETHER it opens and WHO with — the thread itself has its own tests, and
 * mounting the real one here would drag a Firestore listener into a case about
 * a button.
 */
vi.mock('../../components/DMChatView', () => ({
  default: (props) => {
    h.dmProps.push(props);
    return <div data-testid="dm">{`to:${props.friend?.uid} text:${props.initialText}`}</div>;
  },
}));
vi.mock('../../components/PlayerAvatar', () => ({ default: () => <span /> }));

const { default: InviteFriendButton } = await import('../../components/InviteFriendButton');

const NOW = Date.now();
/**
 * `toDate`, not `toMillis`. format.js reads a Firestore stamp through
 * `timestamp.toDate()` and falls back to `new Date(timestamp)` — and
 * `new Date({toMillis})` is an Invalid Date, which `isOnline` reports as
 * OFFLINE. A fixture of the wrong shape made every friend look offline, so
 * the ordering case passed its own stub rather than the component.
 */
const stamp = (ms) => ({ toDate: () => new Date(ms) });
const online = (uid, displayName) => ({ uid, displayName, lastSeen: stamp(NOW) });
const offline = (uid, displayName) => ({
  uid, displayName, lastSeen: stamp(NOW - 7 * 24 * 60 * 60 * 1000),
});

beforeEach(() => { h.friends = []; h.invites = []; h.dmProps = []; });

const openPanel = async () => {
  render(<InviteFriendButton game="wordHunt" gameLabel="Word Hunt" roomCode="RYKHSQ" players={[]} />);
  fireEvent.click(screen.getByText('Invite a Friend'));
  await waitFor(() => expect(document.querySelector('.golf-player-list')).toBeTruthy());
};

describe('messaging a friend from a lobby', () => {
  it('LISTS A FRIEND WHO IS NOT ONLINE, which is the whole point', async () => {
    /**
     * Sabotage: put `.filter(f => isOnline(f.lastSeen))` back and this fails.
     * Without it the message button can only reach people who are already
     * here, which is nobody worth messaging.
     */
    h.friends = [offline('grant', 'Grant D.')];
    await openPanel();
    expect(screen.getByText('Grant D.'), 'an offline friend is unreachable').toBeTruthy();
  });

  it('OPENS A CONVERSATION WITH THAT FRIEND, pre-filled with the room code',
    async () => {
      // "Tell them the code" is the entire job, and the screen already knows
      // it. An empty box would make the player type what is on the wall
      // behind them.
      h.friends = [offline('grant', 'Grant D.')];
      await openPanel();
      fireEvent.click(screen.getByLabelText('Message Grant D.'));
      const dm = await screen.findByTestId('dm');
      expect(dm.textContent).toContain('to:grant');
      expect(dm.textContent, 'the draft does not carry the room code')
        .toContain('RYKHSQ');
    });

  it('PUTS THE ONLINE FRIENDS FIRST, without hiding the others', async () => {
    // Sorted rather than filtered: the useful order, and nobody missing.
    h.friends = [offline('a', 'Anna'), online('z', 'Zoe'), offline('b', 'Ben')];
    await openPanel();
    const names = [...document.querySelectorAll('.golf-player-item')]
      .map(r => r.textContent.replace(/[^A-Za-z. ]/g, '').trim());
    expect(names[0], 'an online friend is not at the top').toContain('Zoe');
    expect(names).toHaveLength(3);
  });

  it('STILL SENDS AN ORDINARY INVITE, to an offline friend too', async () => {
    // An invite waits in their inbox, so it is worth sending to somebody who
    // is not watching — and it was always possible to invite a friend who
    // went offline a second later.
    h.friends = [offline('grant', 'Grant D.')];
    await openPanel();
    fireEvent.click(screen.getByText('Invite'));
    await waitFor(() => expect(h.invites).toHaveLength(1));
    expect(h.invites[0]).toMatchObject({ toUid: 'grant', roomCode: 'RYKHSQ', game: 'wordHunt' });
  });

  it('LEAVES OUT ANYBODY ALREADY IN THE LOBBY', async () => {
    // They do not need telling, and a message button next to somebody sitting
    // in the room reads as a bug.
    h.friends = [offline('grant', 'Grant D.'), online('zoe', 'Zoe')];
    render(<InviteFriendButton game="wordHunt" gameLabel="Word Hunt" roomCode="RYKHSQ"
      players={[{ uid: 'zoe' }]} />);
    fireEvent.click(screen.getByText('Invite a Friend'));
    await waitFor(() => expect(document.querySelector('.golf-player-list')).toBeTruthy());
    expect(screen.queryByText('Zoe'), 'somebody in the room was offered an invite').toBeNull();
    expect(screen.getByText('Grant D.')).toBeTruthy();
  });

  it('SAYS SOMETHING TRUE WHEN THERE IS NOBODY TO LIST', async () => {
    // The old line was "None of your friends are online right now", which
    // after this change would be false as often as not.
    h.friends = [];
    render(<InviteFriendButton game="wordHunt" gameLabel="Word Hunt" roomCode="RY" players={[]} />);
    fireEvent.click(screen.getByText('Invite a Friend'));
    await waitFor(() => expect(screen.getByText(/not added any friends/i)).toBeTruthy());
    expect(document.body.textContent).not.toMatch(/online right now/i);
  });
});
