/**
 * inviteDM.test.jsx — messaging a friend from a lobby's invite panel.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "Can we make it so that we can DM people through this as well? So I can
 * message my friends to join my lobby." Sent from a Word Hunt room sitting at
 * 1 of 10.
 *
 * ── WHO IS LISTED, AND WHY THIS FILE CHANGED ITS MIND ───────────────────────
 *
 * The first version of this listed EVERY friend, online ones first, on the
 * reasoning that the person you most need when you are alone in a lobby is the
 * one who has not opened the app. That was asked for back the way it was:
 * "for when inviting someone, only show who is online please" — and it is the
 * better call for what this panel is for. A lobby is a thing happening NOW.
 * Somebody offline will not join this room however nicely they are asked, so
 * listing them is listing people who cannot help, and it buries the ones who
 * can.
 *
 * So the case that matters is the opposite of the one that used to be here:
 * an offline friend must NOT be listed. The cost — you cannot message an
 * offline friend from this panel — is deliberate and is noted in the
 * component, because a future reader will otherwise see the filter as the
 * oversight it originally was.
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
 * a button. The draft reaching the box is pinned over in dmSendFailure, on the
 * real view, because a stub can only prove the prop was passed.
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
 * offline. A fixture of the wrong shape made every friend look offline once,
 * and the ordering case passed its own stub rather than the component.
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

describe('who a lobby invite panel lists', () => {
  it('SHOWS ONLY THE FRIENDS WHO ARE ONLINE', async () => {
    /**
     * Asked for directly. A lobby is happening now, so an offline friend is
     * somebody who cannot join it — and listing them buries the ones who can.
     *
     * Sabotage: drop `&& isOnline(f.lastSeen)` and this fails.
     */
    h.friends = [online('zoe', 'Zoe'), offline('grant', 'Grant D.')];
    await openPanel();
    expect(screen.getByText('Zoe')).toBeTruthy();
    expect(screen.queryByText('Grant D.'), 'an offline friend was listed').toBeNull();
  });

  it('LEAVES OUT ANYBODY ALREADY IN THE LOBBY', async () => {
    // They do not need telling, and a message button next to somebody sitting
    // in the room reads as a bug.
    h.friends = [online('zoe', 'Zoe'), online('ben', 'Ben')];
    render(<InviteFriendButton game="wordHunt" gameLabel="Word Hunt" roomCode="RYKHSQ"
      players={[{ uid: 'zoe' }]} />);
    fireEvent.click(screen.getByText('Invite a Friend'));
    await waitFor(() => expect(document.querySelector('.golf-player-list')).toBeTruthy());
    expect(screen.queryByText('Zoe'), 'somebody in the room was offered an invite').toBeNull();
    expect(screen.getByText('Ben')).toBeTruthy();
  });

  it('SAYS SO WHEN NOBODY IS AROUND, rather than looking broken', async () => {
    // The empty state has to match the filter above it. It briefly read "you
    // have not added any friends yet", which was false for anybody whose
    // friends were simply asleep.
    h.friends = [offline('grant', 'Grant D.')];
    render(<InviteFriendButton game="wordHunt" gameLabel="Word Hunt" roomCode="RY" players={[]} />);
    fireEvent.click(screen.getByText('Invite a Friend'));
    await waitFor(() => expect(screen.getByText(/none of your friends are online/i)).toBeTruthy());
  });
});

describe('messaging a friend from a lobby', () => {
  it('OPENS A CONVERSATION WITH THEM, pre-filled with the room code', async () => {
    // "Tell them the code" is the entire job, and the screen already knows it.
    // An empty box would make the player type what is on the wall behind them.
    h.friends = [online('zoe', 'Zoe')];
    await openPanel();
    fireEvent.click(screen.getByLabelText('Message Zoe'));
    const dm = await screen.findByTestId('dm');
    expect(dm.textContent).toContain('to:zoe');
    expect(dm.textContent, 'the draft does not carry the room code').toContain('RYKHSQ');
  });

  it('STILL SENDS AN ORDINARY INVITE', async () => {
    h.friends = [online('zoe', 'Zoe')];
    await openPanel();
    fireEvent.click(screen.getByText('Invite'));
    await waitFor(() => expect(h.invites).toHaveLength(1));
    expect(h.invites[0]).toMatchObject({ toUid: 'zoe', roomCode: 'RYKHSQ', game: 'wordHunt' });
  });

  it('OFFERS BOTH ON EVERY ROW, because they do different jobs', async () => {
    // The invite puts a join button in front of them; the message is the nudge
    // that gets them to use it. A row with only one of the two is half a row.
    h.friends = [online('zoe', 'Zoe'), online('ben', 'Ben')];
    await openPanel();
    expect(document.querySelectorAll('.invite-dm-btn')).toHaveLength(2);
    expect(screen.getAllByText('Invite')).toHaveLength(2);
  });
});
