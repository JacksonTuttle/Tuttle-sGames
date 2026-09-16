/**
 * wordHuntGuestHost.test.jsx — a guest cannot host a Word Hunt room.
 *
 * "A guest user is able to host a word hunt room. They shouldn't be able to
 * do this." Golf, Five Crowns and Grand Prix host from their own screens,
 * which sit behind the hostRoom guest gate; Word Hunt hosts from a button on
 * the friends screen, and nothing gated the button. The rule (roomCreateOk,
 * tested in the emulator suite) is the control; this is the screen half: a
 * guest's tap opens the account pitch and creates nothing, and a member's
 * tap still creates the room.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import fs from 'fs';

const h = vi.hoisted(() => ({ anonymous: false, created: [] }));

vi.mock('../../../firebase', () => ({
  db: {}, auth: { get currentUser() { return { uid: 'me', displayName: 'Me', isAnonymous: h.anonymous }; } },
}));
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
  createRoom: vi.fn(async (uid) => { h.created.push(uid); return 'ABCD'; }),
  listenRoom: (code, cb) => { cb(null); return () => {}; },
  listenEntries: (code, cb) => { cb([]); return () => {}; },
}));
vi.mock('react-router-dom', async (io) => ({ ...(await io()), useNavigate: () => () => {} }));

const { default: Friends } = await import('../../../pages/games/wordHunt/WordHuntFriendsGame');

const mount = async () => {
  render(
    <MemoryRouter initialEntries={['/word-hunt/friends']}>
      <Routes><Route path="/word-hunt/friends" element={<Friends />} /></Routes>
    </MemoryRouter>,
  );
  await act(async () => {});
};

beforeEach(() => { h.anonymous = false; h.created = []; });

describe('hosting a Word Hunt room', () => {
  it('A GUEST GETS THE ACCOUNT PITCH AND NO ROOM', async () => {
    h.anonymous = true;
    await mount();
    // Said in words: on the green the dimmed button read as enabled in a
    // screenshot, so a guest's button carries the lock and "Members Only".
    const btn = screen.getByText(/Host a room/);
    expect(btn.textContent).toMatch(/Members Only/);
    expect(btn.className).toMatch(/guest-locked/);
    expect(screen.getByText(/Join from/), 'no pointer to where joining lives').toBeTruthy();
    await act(async () => { fireEvent.click(btn); });
    expect(h.created, 'a guest created a room').toEqual([]);
    expect(screen.getByText(/Create an account to host/)).toBeTruthy();
  });

  it('a member still hosts', async () => {
    await mount();
    expect(screen.queryByText(/Members Only/), 'a member saw the lock').toBeNull();
    await act(async () => { fireEvent.click(screen.getByText('Host a room')); });
    expect(h.created).toEqual(['me']);
    expect(screen.queryByText(/Create an account to host/)).toBeNull();
  });

  it('THE RULE REFUSES A GUEST TOO - the screen is advice, the rule is the control', () => {
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const fn = rules.slice(rules.indexOf('function roomCreateOk()'), rules.indexOf('match /golfRooms/{roomId}'));
    expect(fn).toMatch(/!isGuest\(\)/);
    for (const col of ['golfRooms', 'fivecrownRooms', 'grandPrixRooms', 'wordHuntRooms']) {
      const m = new RegExp(`match /${col}/\\{roomId\\} \\{[^}]*allow create: if roomCreateOk\\(\\);`).exec(rules);
      expect(m, `${col} does not create through roomCreateOk`).toBeTruthy();
    }
  });
});
