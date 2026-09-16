/**
 * wordHuntInviteWhileHosting.test.jsx — accepting an invite from the room you
 * host takes you to the other room.
 *
 * "When a player is in a room that they hosted and they get an invite to
 * join another game they couldn't join." Both /word-hunt/friends and
 * /word-hunt/friends/lobby/:code render WordHuntFriendsGame, and the code
 * was read from the URL ONCE, into state. A host's screen has no code in
 * the URL (createRoom puts it in state), so when joinRoomByCode moved the
 * URL to the invited room the screen kept the hosted one. Cases: the screen
 * follows the URL to the new room; the old room is closed on the way out
 * (it does not migrate, and its lobby could not start without its host);
 * the new room is not read as "mine" off the old room's state before its
 * own snapshot lands. Sabotage: `useState(codeFromUrl)` back in place of
 * the derived code and the first case fails.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom';

const h = vi.hoisted(() => ({ subscribed: [], left: [], rooms: {} }));

vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', isAnonymous: false } } }));
vi.mock('firebase/auth', () => ({ signOut: vi.fn(async () => {}) }));
vi.mock('../../../components/PlayerAvatar', () => ({ default: ({ name }) => <span>{name}</span> }));
vi.mock('../../../components/InviteFriendButton', () => ({ default: () => null }));
vi.mock('../../../components/RoomChat', () => ({ default: () => null }));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../../utils/economy/shop', async (io) => ({ ...(await io()), fetchEquipped: async () => ({}) }));
vi.mock('../../../utils/daily/dailyWordHunt', async (io) => ({ ...(await io()), loadDictionary: async () => new Set(['STAR']) }));
vi.mock('../../../utils/sound', async (io) => ({
  ...(await io()), playCardPlaceSound: vi.fn(), playBJWinSound: vi.fn(), playCountdownTick: vi.fn(), playRoundEndSound: vi.fn(),
}));
vi.mock('../../../pages/games/wordHunt/utils/wordHuntRoomStore', async (io) => ({
  ...(await io()),
  createRoom: vi.fn(async () => 'AAAA'),
  listenRoom: (code, cb) => { h.subscribed.push(code); cb(h.rooms[code] || null); return () => {}; },
  listenEntries: (code, cb) => { cb([]); return () => {}; },
  leaveRoom: vi.fn(async (code, uid, isHost) => { h.left.push({ code, uid, isHost }); }),
}));

const { default: Friends } = await import('../../../pages/games/wordHunt/WordHuntFriendsGame');

/** The invite toast's Join, reduced to its effect on this screen: the URL moves. */
function Invite({ to }) {
  const navigate = useNavigate();
  return <button onClick={() => navigate(`/word-hunt/friends/lobby/${to}`)}>JOIN INVITE</button>;
}

const mount = async () => {
  render(
    <MemoryRouter initialEntries={['/word-hunt/friends']}>
      <Invite to="BBBB" />
      <Routes>
        <Route path="/word-hunt/friends" element={<Friends />} />
        <Route path="/word-hunt/friends/lobby/:code" element={<Friends />} />
      </Routes>
    </MemoryRouter>,
  );
  await act(async () => {});
};

beforeEach(() => {
  h.subscribed = []; h.left = [];
  h.rooms = {
    AAAA: { code: 'AAAA', hostUid: 'me', phase: 'lobby', status: 'waiting', players: [{ uid: 'me', name: 'Me' }], ready: {}, loaded: {} },
    BBBB: { code: 'BBBB', hostUid: 'them', phase: 'lobby', status: 'waiting', players: [{ uid: 'them', name: 'Brayden' }, { uid: 'me', name: 'Me' }], ready: {}, loaded: {} },
  };
});

describe('an invite accepted while hosting', () => {
  it('TAKES THE HOST TO THE OTHER ROOM - the screen follows the URL', async () => {
    await mount();
    await act(async () => { fireEvent.click(screen.getByText('Host a room')); });
    expect(screen.getByText('AAAA'), 'the hosted room did not open').toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByText('JOIN INVITE')); });
    expect(h.subscribed, 'the invited room was never streamed').toContain('BBBB');
    expect(screen.getByText('BBBB'), 'the screen stayed on the hosted room').toBeTruthy();
    expect(screen.queryByText('AAAA')).toBeNull();
    expect(screen.getAllByText('Brayden').length, "the other host's lobby did not draw").toBeGreaterThan(0);
  });

  it('CLOSES THE ROOM THEY WERE HOSTING on the way out, and only that one', async () => {
    await mount();
    await act(async () => { fireEvent.click(screen.getByText('Host a room')); });
    await act(async () => { fireEvent.click(screen.getByText('JOIN INVITE')); });
    expect(h.left).toEqual([{ code: 'AAAA', uid: 'me', isHost: true }]);
  });

  it('does not read the new room as mine off the old room\'s state', async () => {
    // The old room's last snapshot (hostUid: me) sits in state until the new
    // one arrives. Hold the new one back and check nothing host-only shows.
    await mount();
    await act(async () => { fireEvent.click(screen.getByText('Host a room')); });
    const bbbb = h.rooms.BBBB; h.rooms.BBBB = null;
    await act(async () => { fireEvent.click(screen.getByText('JOIN INVITE')); });
    expect(screen.queryByText('AAAA'), 'the old room is still drawn under the new URL').toBeNull();
    expect(screen.queryByText('Me'), "the old room's roster is still drawn under the new URL").toBeNull();
    h.rooms.BBBB = bbbb;
  });

  it('a member arriving by invite alone is unaffected', async () => {
    render(
      <MemoryRouter initialEntries={['/word-hunt/friends/lobby/BBBB']}>
        <Routes><Route path="/word-hunt/friends/lobby/:code" element={<Friends />} /></Routes>
      </MemoryRouter>,
    );
    await act(async () => {});
    expect(screen.getByText('BBBB')).toBeTruthy();
    expect(h.left).toEqual([]);
  });
});
