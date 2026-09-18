/**
 * globalMarketToast.test.jsx - a sale finds its seller wherever they are.
 *
 * "When someone completes a trade/buy in the market, give the player like a
 * pop up saying 'someone bought your item' or 'someone traded with you!' and
 * display what they got in the trade." Cases: a sale pops with who, what and
 * the price, and Collect takes delivery and says what was banked; a trade
 * says what came back; Later answers it for good, across a remount, while a
 * different sale still pops; a sale that was already sold at mount pops too
 * (made while the seller was away - the opposite of the invite toast's
 * seeding); a listing that vanishes from the snapshot (collected on the
 * market page) drops without asking; an open listing pops nothing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';

const h = vi.hoisted(() => ({ cb: null, collected: [], unsubscribed: 0 }));

vi.mock('../../firebase', () => ({ auth: { currentUser: { uid: 'me', displayName: 'Me' } }, db: {} }));
vi.mock('../../utils/economy/marketplace', async (io) => ({
  ...(await io()),
  listenMyListings: (uid, cb) => { h.cb = cb; return () => { h.unsubscribed += 1; }; },
  collectSale: async (uid, l) => { h.collected.push(l.id); },
}));
vi.mock('../../utils/sound', () => ({ playLobbyPing: vi.fn() }));

const { default: GlobalMarketToast } = await import('../../components/GlobalMarketToast');

const SALE = { id: 'me__car_gold', sellerUid: 'me', itemId: 'car_gold', kind: 'coins', price: 1500, status: 'sold', buyerUid: 'them', buyerName: 'Brayden Tuttle' };
const TRADE = { id: 'me__car_usa', sellerUid: 'me', itemId: 'car_usa', kind: 'trade', price: 0, wantItemId: 'car_turtle', status: 'sold', buyerUid: 'them', buyerName: 'Lillian Johansson' };
const OPEN = { id: 'me__car_turtle', sellerUid: 'me', itemId: 'car_turtle', kind: 'coins', price: 10, status: 'open' };

// The component fetches the market module before it listens, so give that
// import a tick to land before handing the listener a snapshot.
const deliver = async (list) => {
  await act(async () => {});
  await act(async () => { h.cb?.(list); });
};

beforeEach(() => { h.cb = null; h.collected = []; localStorage.clear(); });

describe('a sale, announced', () => {
  it('POPS WHO BOUGHT WHAT FOR HOW MUCH, and Collect takes delivery', async () => {
    render(<GlobalMarketToast />);
    await deliver([OPEN]);
    expect(screen.queryByRole('status')).toBeNull();
    await deliver([OPEN, SALE]);
    expect(screen.getByText('Brayden T. bought your Gold Car!')).toBeTruthy();
    expect(screen.getByText('1,500 coins are waiting for you.')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByText('Collect')); });
    expect(h.collected).toEqual(['me__car_gold']);
    expect(screen.getByText('+1,500 coins banked.')).toBeTruthy();
  });

  it('SAYS WHAT CAME BACK IN A TRADE', async () => {
    render(<GlobalMarketToast />);
    await deliver([TRADE]);
    expect(screen.getByText('Lillian J. traded with you!')).toBeTruthy();
    expect(screen.getByText('Their Turtle Car for your USA Car.')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByText('Collect')); });
    expect(screen.getByText('Turtle Car is in your inventory.')).toBeTruthy();
  });

  it('LATER ANSWERS IT FOR GOOD, across a remount, and a different sale still pops', async () => {
    const { unmount } = render(<GlobalMarketToast />);
    await deliver([SALE]);
    fireEvent.click(screen.getByText('Later'));
    expect(screen.queryByRole('status')).toBeNull();
    await deliver([SALE]);                                   // the echo
    expect(screen.queryByRole('status'), 'asked again after Later').toBeNull();
    unmount();
    render(<GlobalMarketToast />);
    await deliver([SALE, TRADE]);
    expect(screen.queryByText(/bought your Gold Car/), 'asked again after a reload').toBeNull();
    expect(screen.getByText(/traded with you/)).toBeTruthy();
  });

  it('POPS A SALE MADE WHILE THE SELLER WAS AWAY - sold before this screen mounted', async () => {
    render(<GlobalMarketToast />);
    await deliver([SALE]);                                   // the very first delivery
    expect(screen.getByText(/bought your Gold Car/)).toBeTruthy();
  });

  it('DROPS A SALE THE MARKET PAGE COLLECTED, without asking', async () => {
    render(<GlobalMarketToast />);
    await deliver([SALE]);
    expect(screen.getByText(/bought your Gold Car/)).toBeTruthy();
    await deliver([]);                                       // collected: the listing is deleted
    expect(screen.queryByRole('status')).toBeNull();
    expect(h.collected).toEqual([]);
  });

  it('QUEUES TWO SALES ONE AT A TIME', async () => {
    render(<GlobalMarketToast />);
    await deliver([SALE, TRADE]);
    expect(screen.getByText(/bought your Gold Car/)).toBeTruthy();
    expect(screen.queryByText(/traded with you/)).toBeNull();
    fireEvent.click(screen.getByText('Later'));
    expect(screen.getByText(/traded with you/)).toBeTruthy();
  });
});
