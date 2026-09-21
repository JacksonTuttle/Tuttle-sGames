/**
 * stakeStillInFlight.test.jsx — the roulette half of the Craps refusal.
 *
 * The reported fault was "craps stake refused" (see the craps file of this
 * name for the whole account), but the hole is in the shape both tables share:
 * the stake is not deducted when it is placed, the round settles afterwards as
 * one net delta, and until that settlement reaches the database the Firestore
 * listener is still showing the PRE-spin balance. Here it is WORSE, because
 * Same Bet puts the entire last stake back in a single tap — the tap a player
 * who just lost is most likely to make, and the one they make fastest.
 *
 * The settlement promise is deliberately left hanging: that hanging promise is
 * the window. A mock that resolves at once is a table whose coins move
 * instantly, which is the one thing a phone never has.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render as rawRender, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const render = (ui) => rawRender(<MemoryRouter>{ui}</MemoryRouter>);

const h = vi.hoisted(() => ({ push: null, settles: [] }));

vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('../../../utils/social/guest', () => ({ isGuest: () => false, can: () => true }));
vi.mock('../../../utils/economy/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));
vi.mock('../../../utils/sound', () => ({
  playCardDrawSound: () => {}, playBJWinSound: () => {}, playBJLoseSound: () => {},
}));
vi.mock('../../../utils/announcer', () => ({ announce: () => {}, announceSequence: () => {} }));
vi.mock('../../../utils/preferences', () => ({
  getAnnouncerEnabled: () => false, setAnnouncerEnabled: () => {},
}));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: () => {}, clearActiveGame: () => {} }));
vi.mock('../../../utils/casino/roulette', () => ({
  settleRouletteRoll: (uid, delta) => new Promise(resolve => { h.settles.push({ delta, resolve }); }),
}));
vi.mock('../../../utils/economy/coins', () => ({
  listenUserCoins: (uid, cb) => {
    h.push = (coins) => cb({ coins, lastBonusDate: null, bonusStreak: 0 });
    h.push(100);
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

// jsdom has no scrollTo, and the board's scroll hint calls it.
if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => {};

const spinBtn = () => [...document.querySelectorAll('button')].find(b => /^Spin \(/.test(b.textContent));
const atRisk = () => Number(/Spin \((\d+) at risk\)/.exec(spinBtn().textContent)[1]);
const sameBet = () => screen.queryByText(/Same Bet/i);

const chip = (amount) => {
  const btn = [...document.querySelectorAll('.roulette-denom-chip')]
    .find(b => b.textContent.trim() === String(amount));
  fireEvent.click(btn);
};
const betOn = (label) => {
  const cell = [...document.querySelectorAll('button')]
    .find(b => b.textContent.trim().startsWith(label));
  fireEvent.click(cell);
};

const spin = async () => {
  await act(async () => { fireEvent.click(spinBtn()); });
  await act(async () => { await new Promise(r => setTimeout(r, 6000)); });
};

beforeEach(() => { h.settles.length = 0; });
afterEach(() => { vi.restoreAllMocks(); });

describe('a roulette stake that is already lost', () => {
  it('CANNOT BE BET AGAIN WHILE THE LOSS IS STILL IN FLIGHT', async () => {
    // Pocket 0 with the whole purse on 17: everything loses, whatever the
    // wheel does with the rest of its randomness.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    render(<RouletteGame />);
    chip(100);
    betOn('17');
    expect(atRisk(), 'the whole purse should be on 17').toBe(100);

    await spin();
    expect(h.settles.map(s => s.delta), 'the spin did not settle as a loss').toEqual([-100]);
    expect(document.querySelector('.roulette-coins').textContent,
      'the balance on screen is still the old one').toContain('100');

    chip(1);
    betOn('17');
    expect(atRisk(), 'the board accepted a bet against coins already lost').toBe(0);
  }, 20000);

  it('DOES NOT OFFER SAME BET FOR A STAKE THE PLAYER NO LONGER HAS', async () => {
    // The one-tap door. Same Bet already refuses to offer a stake the purse
    // cannot cover (rebetButton.test.jsx) — but it was asking the listener,
    // and the spin that emptied the purse is exactly the one it has not heard
    // about yet.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    render(<RouletteGame />);
    chip(100);
    betOn('17');
    await spin();

    expect(sameBet(), 'Same Bet would re-stake 100 coins that are gone').toBeNull();

    // And it comes back the moment the refusal says the coins never moved.
    await act(async () => { h.settles[0].resolve(false); });
    expect(sameBet(), 'a refused write left the board unable to repeat a bet it can afford').toBeTruthy();
  }, 20000);
});
