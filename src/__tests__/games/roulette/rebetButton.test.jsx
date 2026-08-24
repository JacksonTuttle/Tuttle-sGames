/**
 * rebetButton.test.jsx — "Same Bet" is offered exactly when it is useful.
 *
 * The helper working is not the feature. What matters is when the button
 * appears, because it shares its slot with Clear Bets: only ever one of the two
 * does anything (Clear does nothing on an empty board, Same Bet does nothing on
 * a full one), and the row has to stay two buttons wide on a phone where the
 * layout already scrolls sideways.
 *
 * The two ways it could go wrong are both quiet. Offered while chips are on the
 * board, it would wipe bets somebody had just placed by hand. Offered when the
 * purse cannot cover it, it would be a button that does nothing when tapped.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render as rawRender, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/** The screen calls useNavigate for its back button. */
const render = (ui) => rawRender(<MemoryRouter>{ui}</MemoryRouter>);

const h = vi.hoisted(() => ({ coins: 100000, push: null }));

vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('../../../utils/social/guest', () => ({
  isGuest: () => false, can: () => true,
}));
vi.mock('../../../utils/economy/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));
vi.mock('../../../utils/sound', () => ({
  playCardDrawSound: () => {}, playBJWinSound: () => {}, playBJLoseSound: () => {},
}));
vi.mock('../../../utils/announcer', () => ({ announce: () => {}, announceSequence: () => {} }));
vi.mock('../../../utils/preferences', () => ({
  getAnnouncerEnabled: () => false, setAnnouncerEnabled: () => {},
}));
vi.mock('../../../utils/social/friends', () => ({
  setActiveGame: () => {}, clearActiveGame: () => {},
}));
vi.mock('../../../utils/casino/roulette', () => ({ settleRouletteRoll: () => Promise.resolve() }));
// Mocked under the names the screen ACTUALLY imports. A mock naming an export
// the module does not have is a mock that silently does nothing.
vi.mock('../../../utils/economy/coins', () => ({
  listenUserCoins: (uid, cb) => {
    // Kept so a test can push a NEW balance into the live screen, which is the
    // only honest way to check the affordability gate: a fresh mount has no
    // remembered bet at all, so it would hide the button for the wrong reason.
    h.push = (coins) => cb({ coins, lastBonusDate: null, bonusStreak: 0 });
    h.push(h.coins);
    return () => {};
  },
  STARTING_COINS: 1000,
}));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), collection: () => ({}), getDoc: async () => ({ exists: () => false }),
  setDoc: async () => {}, updateDoc: async () => {}, onSnapshot: () => () => {},
  increment: (n) => n, serverTimestamp: () => new Date(), arrayUnion: (...v) => v,
}));

const { default: RouletteGame } = await import('../../../pages/games/roulette/RouletteGame');

const body = () => document.body.textContent;
const sameBet = () => screen.queryByText(/Same Bet/i);
const spinBtn = () => screen.queryByText(/^Spin \(/);

/** Put a chip on a number by clicking its cell. */
const betOn = (label) => {
  const cell = [...document.querySelectorAll('button')]
    .find(b => b.textContent.trim().startsWith(label));
  fireEvent.click(cell);
};

// jsdom has no scrollTo, and the board's scroll hint calls it.
if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => {};

beforeEach(() => { h.coins = 100000; });

describe('the Same Bet button', () => {
  it('IS NOT OFFERED BEFORE THE FIRST SPIN — there is nothing to repeat', () => {
    render(<RouletteGame />);
    expect(sameBet()).toBeNull();
    expect(screen.getByText('Clear Bets')).toBeTruthy();
  });

  it('IS NOT OFFERED WHILE CHIPS ARE ON THE BOARD', () => {
    // The destructive case. Its slot is shared with Clear Bets, and restoring
    // an old board over bets somebody just placed would throw their work away.
    render(<RouletteGame />);
    betOn('17');
    expect(body()).toMatch(/at risk/);
    expect(sameBet()).toBeNull();
  });

  it('APPEARS AFTER A SPIN, NAMING WHAT IT WILL STAKE', async () => {
    render(<RouletteGame />);
    betOn('17');
    await act(async () => { fireEvent.click(spinBtn()); });
    // The wheel overlay resolves on its own timers; drive them.
    await act(async () => { await new Promise(r => setTimeout(r, 6000)); });
    const btn = sameBet();
    expect(btn, 'no Same Bet button after a spin').toBeTruthy();
    expect(btn.textContent).toMatch(/\d/);
  }, 20000);

  it('PUTS THE SAME STAKE BACK WHEN TAPPED', async () => {
    render(<RouletteGame />);
    betOn('17');
    const staked = /Spin \((\d+) at risk\)/.exec(spinBtn().textContent)[1];
    await act(async () => { fireEvent.click(spinBtn()); });
    await act(async () => { await new Promise(r => setTimeout(r, 6000)); });

    fireEvent.click(sameBet());
    expect(spinBtn().textContent).toContain(`${staked} at risk`);
    // And having restored the board, the slot goes back to Clear Bets.
    expect(sameBet()).toBeNull();
    expect(screen.getByText('Clear Bets')).toBeTruthy();
  }, 20000);

  it('IS NOT OFFERED WHEN THE PURSE CANNOT COVER IT', async () => {
    // A button that cannot be honoured should not be there. The spin that was
    // just lost may be exactly what emptied the purse — so the balance is
    // dropped on the SAME live screen that has something remembered, rather
    // than on a fresh one that would hide the button for the wrong reason.
    render(<RouletteGame />);
    betOn('17');
    await act(async () => { fireEvent.click(spinBtn()); });
    await act(async () => { await new Promise(r => setTimeout(r, 6000)); });
    expect(sameBet(), 'nothing remembered, so this proves nothing').toBeTruthy();

    await act(async () => { h.push(0); });
    expect(sameBet()).toBeNull();

    // And it comes back when the purse can cover it again.
    await act(async () => { h.push(100000); });
    expect(sameBet()).toBeTruthy();
  }, 20000);
});
