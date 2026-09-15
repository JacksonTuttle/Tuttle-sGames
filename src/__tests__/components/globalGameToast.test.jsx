/**
 * globalGameToast.test.jsx — invites and friend requests reach you in a game.
 *
 * "Can we ensure that game notifications can appear (like invites) like how
 * it is when on the home page, to display even if you are playing a game."
 * The home page's toasts were the home page's listeners; this component is
 * mounted in the app shell and runs them on every other route. Cases: a new
 * request pops with Accept/Decline and Accept answers it; a new invite pops
 * with Join/Dismiss and Join takes you to the room; what was already pending
 * when the screen mounted does NOT pop; and it runs on /home as well, since
 * the home page's own copy is gone.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import fs from 'fs';

const h = vi.hoisted(() => ({ requestsCb: null, onFresh: null, responded: [], dismissed: [], joined: [], path: '' }));

vi.mock('../../firebase', () => ({ auth: { currentUser: { uid: 'me', displayName: 'Me' } }, db: {} }));
vi.mock('../../utils/social/friends', () => ({
  listenIncomingRequests: (uid, cb) => { h.requestsCb = cb; return () => {}; },
  respondToFriendRequest: async (r, accept) => { h.responded.push([r.id, accept]); },
  dismissGameInvite: async (id) => { h.dismissed.push(id); },
}));
// The hook's listener-delivery callback is the toast's only input for invites.
vi.mock('../../hooks/useGameInvites', () => ({ useGameInvites: (uid, onFresh) => { h.onFresh = onFresh; return []; } }));
vi.mock('../../utils/social/joinRoom', () => ({
  joinRoomByCode: async ({ code, gameRoute }) => { h.joined.push(code); return `${gameRoute}/lobby/${code}`; },
}));
vi.mock('../../utils/sound', () => ({ playLobbyPing: vi.fn() }));

const { default: GlobalGameToast } = await import('../../components/GlobalGameToast');

function WhereAmI() { const l = useLocation(); h.path = l.pathname; return null; }
const mount = (path, ui) => render(
  <MemoryRouter initialEntries={[path]}>
    <GlobalGameToast />
    <WhereAmI />
    <Routes><Route path="*" element={ui || null} /></Routes>
  </MemoryRouter>,
);
const requests = (list) => act(async () => { h.requestsCb?.(list); });
const invites = (list) => act(async () => { h.onFresh?.(list); });
const REQ = { id: 'r1', fromUid: 'them', fromName: 'Brayden Tuttle' };
const INV = { id: 'i1', fromUid: 'them', fromName: 'Brayden Tuttle', game: 'golf', roomCode: 'ABCD' };

beforeEach(() => { h.requestsCb = null; h.onFresh = null; h.responded = []; h.dismissed = []; h.joined = []; h.path = ''; });

describe('on a game screen', () => {
  it('POPS A NEW FRIEND REQUEST with Accept and Decline, and Accept answers it', async () => {
    mount('/blackjack');
    await requests([]);                         // the seed: what was pending at mount
    expect(screen.queryByText(/friend request/)).toBeNull();
    await requests([REQ]);
    expect(screen.getByText(/Brayden T\. sent you a friend request/)).toBeTruthy();
    fireEvent.click(screen.getByText('Accept'));
    expect(h.responded).toEqual([['r1', true]]);
    expect(screen.queryByText(/friend request/), 'the toast stayed after Accept').toBeNull();
  });

  it('does not announce a request that was already pending when the screen mounted', async () => {
    mount('/blackjack');
    await requests([REQ]);
    expect(screen.queryByText(/friend request/)).toBeNull();
  });

  it('POPS A NEW GAME INVITE with Join and Dismiss, and Join goes to the room', async () => {
    mount('/blackjack');
    await invites([]);                          // the seed
    await invites([INV]);
    expect(screen.getByText(/Brayden T\. invited you to Golf \(Cards\)/)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByText('Join')); });
    expect(h.joined).toEqual(['ABCD']);
    expect(h.dismissed).toEqual(['i1']);
    expect(h.path, 'Join did not leave the table for the room').toBe('/golf/lobby/ABCD');
  });

  it('does not announce an invite that was already pending when the screen mounted', async () => {
    mount('/blackjack');
    await invites([INV]);
    expect(screen.queryByText(/invited you/)).toBeNull();
  });
});

describe('where it lives', () => {
  it('IS MOUNTED IN THE APP SHELL, beside the DM toast, and the home page has no copy left', () => {
    const app = fs.readFileSync('src/App.jsx', 'utf8');
    expect(app).toContain('<GlobalGameToast />');
    const home = fs.readFileSync('src/pages/HomePage.jsx', 'utf8');
    expect(home, 'the home page still pops its own invite toast').not.toMatch(/invited you to/);
    expect(home).not.toMatch(/sent you a friend request/);
  });
});

describe('on the home page', () => {
  it('pops there too - the home page no longer runs a copy of its own', async () => {
    mount('/home');
    await requests([]);
    await requests([REQ]);
    expect(screen.getByText(/sent you a friend request/)).toBeTruthy();
  });
});
