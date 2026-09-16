/**
 * homeGuestShop.test.jsx — the Shop tab is for members.
 *
 * "Guests shouldn't be able to see the shop or leaderboards." A guest used to
 * browse the whole catalogue with a zero balance and a banner. Now the tab
 * shows the account pitch in the shop's place, the way the Friends tab
 * already does, and dismissing it moves the tab back to the games. A member
 * still gets the shop.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';

const h = vi.hoisted(() => ({ anonymous: false }));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('firebase/auth', () => ({ signOut: async () => {} }));
vi.mock('../../firebase', () => ({
  db: {}, auth: { get currentUser() { return { uid: 'me', displayName: 'Me', isAnonymous: h.anonymous }; } },
}));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), getDoc: async () => ({ exists: () => false, data: () => ({}) }),
}));
vi.mock('../../utils/social/friends', () => ({
  listenIncomingRequests: () => () => {}, clearActiveGame: vi.fn(), fetchUserProfiles: async () => ({}),
  listenFriendUids: (uid, cb) => { cb([]); return () => {}; }, listenUserProfiles: () => () => {},
}));
vi.mock('../../utils/social/dms', () => ({ listenDMThreads: () => () => {} }));
vi.mock('../../hooks/useGameInvites', () => ({ useGameInvites: () => [] }));
vi.mock('../../utils/sound', () => ({ playLobbyPing: vi.fn(), playDMSound: vi.fn() }));
vi.mock('../../pages/GamesPage', () => ({ default: () => <div data-testid="games" /> }));
vi.mock('../../pages/ShopPage', () => ({ default: () => <div data-testid="shop">THE SHOP</div> }));

const { default: HomePage } = await import('../../pages/HomePage');

const openShop = async () => {
  render(<HomePage />);
  await act(async () => {});
  fireEvent.click(screen.getByText(/Shop/, { selector: 'button' }));
  // The tab is a lazy route: let the (mocked) chunk resolve.
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve(); });
};

beforeEach(() => { h.anonymous = false; });

describe('the Shop tab', () => {
  it('SHOWS A GUEST THE ACCOUNT PITCH, NOT THE SHOP', async () => {
    h.anonymous = true;
    await openShop();
    expect(screen.queryByTestId('shop'), 'a guest got the shop').toBeNull();
    expect(screen.getByText('Create an account to visit the shop')).toBeTruthy();
  });

  it('dismissing the pitch goes back to the games, since home cannot navigate home', async () => {
    h.anonymous = true;
    await openShop();
    fireEvent.click(screen.getByText('Keep Looking Around'));
    await act(async () => {});
    expect(screen.getByTestId('games')).toBeTruthy();
    expect(screen.queryByText('Create an account to visit the shop')).toBeNull();
  });

  it('a member still gets the shop', async () => {
    await openShop();
    expect(screen.getByTestId('shop')).toBeTruthy();
    expect(screen.queryByText(/Create an account/)).toBeNull();
  });
});
