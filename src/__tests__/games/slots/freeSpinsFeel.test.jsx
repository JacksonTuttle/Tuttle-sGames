/**
 * freeSpinsFeel.test.jsx — the free spins are a place, and coins pay in it.
 *
 * Two reports in one message. "If someone gets the 3 coins during the free
 * spins they don't get the coin bonus... I feel like they should." And: "make
 * it more like a true slot machine of how it displays/feels like winning the
 * free spins... how it transforms into a new setting/view."
 *
 * So: the round opens with a full-screen card and the reels WAIT for it; the
 * screen carries the free-spins setting for the whole round; a pick-em that
 * lands mid-round opens, and its coins are in the round's one settlement; and
 * the round closes with a card. The harness is autoPlayStops' - real engine,
 * fake timers, a pick-em that resolves itself - with two dials added: which
 * free spin carries three coins, and what the pick-em pays.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { useEffect } from 'react';

const h = vi.hoisted(() => ({
  spins: [], coins: 500000, freeSpinsSeen: 0, jackpotWins: [],
  pickEmOnFreeSpin: 0, pickEmCoins: 0, tierOnFreeSpin: 0, freeSpinBase: 0, seenText: new Set(), spinsAtCard: -1, bonusText: '', panelMax: 0, caps: new Set(), cardSub: '',
}));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../../utils/social/admin', async (io) => ({ ...(await io()), isAdmin: () => true }));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../../utils/economy/coinLog', () => ({ logCoins: vi.fn() }));
vi.mock('../../../utils/sound', () => ({
  playCardDrawSound: vi.fn(), playBJWinSound: vi.fn(), playBJLoseSound: vi.fn(),
  playWinSound: vi.fn(), playTurnChime: vi.fn(),
}));
vi.mock('../../../utils/economy/coins', () => ({
  STARTING_COINS: 1000,
  listenUserCoins: (uid, cb) => { cb({ coins: h.coins }); return () => {}; },
}));
vi.mock('../../../utils/casino/slots', () => ({
  settleSlotsSpin: (uid, net) => { h.spins.push(net); return Promise.resolve(); },
  placeSlotsBet: (uid, bet, cost) => { h.spins.push(-cost); return Promise.resolve(true); },
}));
vi.mock('../../../utils/casino/slotsJackpot', async (io) => ({
  ...(await io()),
  listenSlotsJackpot: (cb) => { cb(1000000); return () => {}; },
  growSlotsJackpotIfNeeded: async () => {},
  rollSlotsJackpot: () => Promise.resolve(null),
  settleSlotsJackpotWin: (uid, tier, amount) => { h.jackpotWins.push({ tier, amount }); return Promise.resolve(); },
}));
function FakePickEm({ onDone }) {
  useEffect(() => {
    const t = setTimeout(() => onDone?.(h.pickEmCoins), 10);
    return () => clearTimeout(t);
  }, [onDone]);
  return <div data-testid="pickem" />;
}
vi.mock('../../../pages/games/slots/components/BonusPickOverlay', () => ({ default: FakePickEm }));
vi.mock('../../../pages/games/slots/utils/gameLogic', async (io) => {
  const real = await io();
  return {
    ...real,
    // Base-game spins never trigger on their own here; the bonus is bought.
    evaluateSpin: (grid, bet) => {
      const out = real.evaluateSpin(grid, bet);
      return { ...out, pickEmTriggered: false, jackpotLevel: null, jackpotCount: 0 };
    },
    evaluateFreeSpin: (...args) => {
      const out = real.evaluateFreeSpin(...args);
      h.freeSpinsSeen += 1;
      const coins = h.pickEmOnFreeSpin && h.freeSpinsSeen === h.pickEmOnFreeSpin;
      const tier = h.tierOnFreeSpin && h.freeSpinsSeen === h.tierOnFreeSpin;
      // A forced line win: the paytable figure and its double, as the engine
      // would return them for a real winning grid.
      const forced = h.freeSpinBase ? { baseWin: h.freeSpinBase, totalWin: h.freeSpinBase * real.FREE_SPIN_WIN_MULT } : {};
      return {
        ...out, extraSpins: 0, ...forced,
        jackpotLevel: tier ? 'minor' : null, jackpotCount: tier ? 3 : 0,
        pickEmTriggered: coins ? true : out.pickEmTriggered && false,
      };
    },
  };
});

const { default: SlotsGame } = await import('../../../pages/games/slots/SlotsGame');

const buyBonusBtn = () => [...document.querySelectorAll('.slots-buy-btn')].find(b => /BUY BONUS/.test(b.textContent));
const settle = async (ms) => {
  for (let left = ms; left > 0; left -= 100) {
    await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(100, left)); });
    const t = document.body.textContent;
    if (/FREE SPINS COMPLETE/.test(t)) h.seenText.add('end');
    // The bang matters: the tagline says "COIN BONUS" on every screen.
    if (/COIN BONUS!/.test(t)) { h.seenText.add('coinbonus'); h.bonusText = t; }
    if (/MINOR JACKPOT/.test(t)) h.seenText.add('tiercard');
    const panelNum = document.querySelector('.slots-fs-num.gold')?.textContent.replace(/[^0-9]/g, '');
    if (panelNum) h.panelMax = Math.max(h.panelMax, Number(panelNum));
    for (const c of document.querySelectorAll('.slots-fs-cap')) h.caps.add(c.textContent);
    const sub = document.querySelector('.slots-fs-splash.start .slots-fs-sub');
    if (sub) h.cardSub = sub.textContent;
    const card = document.querySelector('.slots-fs-splash.start');
    if (card) {
      if (!h.seenText.has('start')) h.spinsAtCard = h.freeSpinsSeen;   // reels must be idle under it
      h.seenText.add('start');
      if (document.querySelector('.slots-scope')?.className.includes('free-spins-mode')) h.seenText.add('mode');
      if (document.querySelector('.slots-freespins-panel')) h.seenText.add('panel');
    } else if (h.seenText.has('start')) {
      h.seenText.add('cardLeft');
    }
  }
  if (ms <= 0) await act(async () => { await vi.advanceTimersByTimeAsync(0); });
};

beforeEach(() => {
  vi.useFakeTimers();
  h.spins = []; h.freeSpinsSeen = 0; h.pickEmOnFreeSpin = 0; h.pickEmCoins = 0; h.tierOnFreeSpin = 0; h.freeSpinBase = 0; h.jackpotWins = []; h.seenText = new Set(); h.spinsAtCard = -1; h.bonusText = ''; h.panelMax = 0; h.caps = new Set(); h.cardSub = '';
});
afterEach(() => { vi.useRealTimers(); });

describe('winning the free spins', () => {
  it('OPENS WITH A CARD THE REELS WAIT FOR, and the whole screen changes setting', async () => {
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { buyBonusBtn().click(); });
    await settle(14000);                      // the triggering spin (slow-motion tease and all), the card, the first free spins
    expect(h.seenText.has('start'), 'no FREE SPINS card after the trigger').toBe(true);
    expect(h.seenText.has('mode'), 'the cabinet did not change setting under the card').toBe(true);
    expect(h.seenText.has('panel'), 'no free-spins readout panel').toBe(true);
    expect(h.spinsAtCard, 'a free spin ran underneath the card').toBe(0);
    expect(h.seenText.has('cardLeft'), 'the card never left').toBe(true);
    expect(h.freeSpinsSeen, 'the reels never started after the card').toBeGreaterThan(0);
  });

  it('PAYS THE COIN BONUS INSIDE THE ROUND: the pick-em opens and its coins are in the settlement', async () => {
    h.pickEmOnFreeSpin = 1;
    h.pickEmCoins = 1000;                     // bet is 1, so the clamp allows 500
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { buyBonusBtn().click(); });
    await settle(90000);                      // the whole round, cards included
    expect(h.seenText.has('coinbonus'), 'no COIN BONUS during the free spins').toBe(true);
    // 1,000 raw at a 1-coin bet clamps to 500 (MAX_WIN_MULT x bet), and the
    // round's flash says so; ten 1-coin free spins could not reach 400 on
    // line wins alone, so a settlement that size carries the bonus.
    expect(h.bonusText).toMatch(/\+500/);
    expect(Math.max(...h.spins), 'the pick-em coins never reached the settlement').toBeGreaterThanOrEqual(400);
    expect(document.querySelector('.slots-scope').className, 'the round never ended').not.toMatch(/free-spins-mode/);
  });

  it('closes with a card that says the total', async () => {
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { buyBonusBtn().click(); });
    await settle(90000);
    expect(h.seenText.has('end'), 'no FREE SPINS COMPLETE card').toBe(true);
  });

  it('COUNTS A DIAMOND TIER IN THE ROUND\'S TOTAL, and stops the round for a card', async () => {
    // "If you were to hit the mini/major/minor during it, it doesn't add it
    // to the total won." The tier is paid through its own path (that part
    // was right) and now also shows in what the round won.
    h.tierOnFreeSpin = 2;                     // a Minor on the second free spin: 40 x the 1-coin bet
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { buyBonusBtn().click(); });
    await settle(90000);
    expect(h.jackpotWins, 'the tier was not paid').toEqual([{ tier: 'minor', amount: 40 }]);
    expect(h.seenText.has('tiercard'), 'no MINOR JACKPOT card during the round').toBe(true);
    expect(h.panelMax, 'the panel never showed the tier in the total').toBeGreaterThanOrEqual(40);
  });

  it('SHOWS THE DOUBLING AS A SUM, and says which wins it applies to', async () => {
    // "I am confused with the wording saying all wins doubled." Nothing on
    // screen ever showed a figure being doubled, and "all" was wrong: the
    // coin bonus and the tiers pay their normal amount. Now the card names
    // line wins, and the panel prints the last spin's paytable figure and
    // its double side by side.
    h.freeSpinBase = 10;
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { buyBonusBtn().click(); });
    await settle(30000);
    expect(h.cardSub, 'the opening card still says ALL wins').not.toMatch(/ALL WINS/);
    expect(h.cardSub).toMatch(/LINE WINS/);
    expect([...h.caps].some(c => /10 × 2/.test(c)), `no "10 × 2" caption; saw ${[...h.caps].join(' | ')}`).toBe(true);
    expect(document.body.textContent).toMatch(/\+20/);
  });
});
