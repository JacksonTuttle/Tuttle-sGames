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
import { render, act, cleanup } from '@testing-library/react';
import { useEffect } from 'react';

const h = vi.hoisted(() => ({
  spins: [], coins: 500000, freeSpinsSeen: 0, jackpotWins: [],
  pickEmOnFreeSpin: 0, pickEmCoins: 0, pickEmDelay: 10, baseCoins: false, refuseNext: false, lastLineWin: 0, endTotal: 0, tierOnFreeSpin: 0, freeSpinBase: 0, triggerWin: null, seenText: new Set(), spinsAtCard: -1, bonusText: '', panelMax: 0, caps: new Set(), cardSub: '',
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
  // `refuseNext` answers one settlement with false, the way the daily ledger does.
  settleSlotsSpin: (uid, net) => { h.spins.push(net); const ok = !h.refuseNext; h.refuseNext = false; return Promise.resolve(ok); },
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
    const t = setTimeout(() => onDone?.(h.pickEmCoins), h.pickEmDelay);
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
    // `baseCoins` lets a bought spin carry the coin bonus as well.
    evaluateSpin: (grid, bet) => {
      const out = real.evaluateSpin(grid, bet);
      // `triggerWin` pins the bought spin's own line win. The reels are real
      // and random here, so left alone that spin pays 0 most of the time and
      // 1 or 6 the rest - and it SEEDS the round (startFreeSpins opens
      // `accrued` with it), so any case that expects the round's settlement
      // to the coin has to pin it. The resume case failed CI on exactly that:
      // "expected 183 to be 182", and 188 the next run.
      if (h.triggerWin !== null) Object.assign(out, { totalWin: h.triggerWin });
      h.lastLineWin = out.totalWin;            // so a settlement can be checked to the coin
      return { ...out, pickEmTriggered: !!h.baseCoins, jackpotLevel: null, jackpotCount: 0 };
    },
    evaluateFreeSpin: (...args) => {
      const out = real.evaluateFreeSpin(...args);
      h.freeSpinsSeen += 1;
      const coins = h.pickEmOnFreeSpin && h.freeSpinsSeen === h.pickEmOnFreeSpin;
      const tier = h.tierOnFreeSpin && h.freeSpinsSeen === h.tierOnFreeSpin;
      // A forced line win: the paytable figure and its double, as the engine
      // would return them for a real winning grid.
      // Clamped the way the engine clamps, so a forced 300 at a 1-coin bet is
      // the 500 the real evaluateFreeSpin would hand back, not 600.
      const forced = h.freeSpinBase
        ? { baseWin: h.freeSpinBase, totalWin: Math.min(h.freeSpinBase * real.FREE_SPIN_WIN_MULT, real.MAX_WIN_MULT * args[1]) }
        : {};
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
    const endNum = document.querySelector('.slots-fs-splash.end .slots-fs-big')?.textContent.replace(/[^0-9]/g, '');
    if (endNum) h.endTotal = Math.max(h.endTotal, Number(endNum));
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
  h.spins = []; h.freeSpinsSeen = 0; h.pickEmOnFreeSpin = 0; h.pickEmCoins = 0; h.tierOnFreeSpin = 0; h.freeSpinBase = 0; h.triggerWin = null; h.pickEmDelay = 10; h.baseCoins = false; h.refuseNext = false; h.lastLineWin = 0; h.endTotal = 0; localStorage.clear(); h.jackpotWins = []; h.seenText = new Set(); h.spinsAtCard = -1; h.bonusText = ''; h.panelMax = 0; h.caps = new Set(); h.cardSub = '';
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
    expect(h.panelMax, 'WON SO FAR never showed the coin bonus').toBeGreaterThanOrEqual(500);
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

  it('COUNTS THE COIN BONUS WON ON THE TRIGGERING SPIN in the round\'s total', async () => {
    // Coins and turtles on one spin: the pick-em pays first, settled on its
    // own, and the free spins used to open at zero as if it had not
    // happened - "if you get the coin bonus during free spins it doesn't get
    // added to Won so far". It rides along as `carried`.
    h.baseCoins = true;
    h.pickEmCoins = 1000;                     // clamps to 500 at a 1-coin bet
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { buyBonusBtn().click(); });
    await settle(90000);
    expect(h.seenText.has('panel')).toBe(true);
    expect(h.panelMax, 'WON SO FAR opened without the coin bonus just won').toBeGreaterThanOrEqual(500);
    expect(h.endTotal, 'the closing card left the coin bonus out').toBeGreaterThanOrEqual(500);
  });

  it('says only LAST SPIN for a win the clamp cut short - not a sum that does not add up', async () => {
    h.freeSpinBase = 300;                     // 600 would be over the 500 x bet cap
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { buyBonusBtn().click(); });
    await settle(30000);
    expect([...h.caps].some(c => /300 × 2/.test(c)), 'a clamped 500 was captioned as 300 x 2').toBe(false);
    expect(document.body.textContent).toMatch(/\+500/);
  });
});

/**
 * ── LEAVING MID-BONUS ──────────────────────────────────────────────────────
 * "If someone were to leave during a bonus or coin bonus it automatically
 * ends it and they don't get the full outcome. If they come back it should
 * return to where it left off." The screen is unmounted mid-round (the
 * timers die with it, as they do on a real exit) and mounted again.
 */
const leave = () => cleanup();
const settleCount = () => h.spins.length;

describe('leaving in the middle of a bonus', () => {
  it('RESUMES THE FREE SPINS WHERE THEY STOPPED, and settles the round once, for what it earned', async () => {
    // The bought spin pays a known 7 and every free spin a known 20 (10
    // doubled), so the round is worth exactly 207 and the settlement, net of
    // the 18-coin buy, is 189. That figure is what proves the resumed round
    // kept what it had won before the player left - the trigger's own win
    // included, which is what seeds `accrued` - did not replay a spin, and
    // still paid its stake. The trigger's win used to be left to the real
    // reels, and the case expected 182 as if it were always 0: it was 1 or 6
    // about two runs in five, and the rules deploy failed on it.
    h.triggerWin = 7;
    h.freeSpinBase = 10;
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { buyBonusBtn().click(); });
    await settle(22000);                      // the card and a few spins
    const before = h.freeSpinsSeen;
    expect(before, 'no spin had landed before leaving').toBeGreaterThan(1);
    expect(before).toBeLessThan(9);
    expect(settleCount(), 'the round settled before it was over').toBe(0);
    leave();
    h.seenText = new Set();
    render(<SlotsGame />);
    await settle(90000);
    expect(h.seenText.has('panel'), 'the round was not picked up on return').toBe(true);
    expect(h.seenText.has('end'), 'the resumed round never finished').toBe(true);
    // Ten spins in all, plus at most the one that was in the air when they
    // left - not ten more.
    expect(h.freeSpinsSeen, 'the round started over instead of resuming').toBeLessThanOrEqual(11);
    expect(h.freeSpinsSeen).toBeGreaterThanOrEqual(10);
    expect(settleCount(), 'the round did not settle exactly once').toBe(1);
    expect(h.spins[0], 'the resumed round did not pay what it earned, net of its stake').toBe(7 + 10 * 20 - 18);
    expect(h.endTotal, 'the closing card does not say the round\'s total').toBe(207);
    expect(localStorage.getItem('slotsBonusResume:me'), 'a settled round was left on the device').toBeNull();
  });

  it('REOPENS A PICK-EM THAT WAS ON SCREEN, with its coins still in the round', async () => {
    h.pickEmOnFreeSpin = 1;
    h.pickEmCoins = 1000;
    h.pickEmDelay = 60000;                    // nobody picks before leaving
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { buyBonusBtn().click(); });
    for (let i = 0; i < 300 && !document.querySelector('[data-testid="pickem"]'); i++) await settle(100);
    expect(document.querySelector('[data-testid="pickem"]'), 'the pick-em never opened').toBeTruthy();
    leave();
    h.pickEmDelay = 10;
    h.seenText = new Set();
    render(<SlotsGame />);
    for (let i = 0; i < 300 && !document.querySelector('[data-testid="pickem"]'); i++) await settle(100);
    expect(document.querySelector('[data-testid="pickem"]'), 'the pick-em was not reopened on return').toBeTruthy();
    await settle(90000);
    expect(h.seenText.has('end')).toBe(true);
    expect(settleCount()).toBe(1);
    expect(Math.max(...h.spins), 'the reopened pick-em\'s coins never reached the settlement').toBeGreaterThanOrEqual(400);
  });

  it('reopens a base-game pick-em too, and settles that spin once', async () => {
    h.baseCoins = true;
    h.pickEmCoins = 100;
    h.pickEmDelay = 60000;
    render(<SlotsGame />);
    await settle(0);
    const buyCoins = [...document.querySelectorAll('.slots-buy-btn')].find(b => /BUY COINS/.test(b.textContent));
    await act(async () => { buyCoins.click(); });
    for (let i = 0; i < 300 && !document.querySelector('[data-testid="pickem"]'); i++) await settle(100);
    expect(document.querySelector('[data-testid="pickem"]')).toBeTruthy();
    leave();
    h.pickEmDelay = 10;
    render(<SlotsGame />);
    for (let i = 0; i < 300 && !document.querySelector('[data-testid="pickem"]'); i++) await settle(100);
    expect(document.querySelector('[data-testid="pickem"]'), 'the pick-em was not reopened').toBeTruthy();
    await settle(5000);
    expect(settleCount(), 'the spin did not settle exactly once').toBe(1);
    // The line win plus the 100-coin bonus, LESS the 21-coin buy: a resumed
    // pick-em that forgot its stake would be a faucet.
    expect(h.spins[0], 'the resumed pick-em did not charge the spin it came from').toBe(h.lastLineWin + 100 - 21);
    // The snapshot is cleared only once the settlement is KNOWN to have
    // landed - a .then on the write - so it clears a beat after the settle
    // count moves. Asserted after that beat, not in the same tick: the
    // one-tick version failed the full suite once in many runs, on nothing
    // but which microtask came first.
    for (let i = 0; i < 20 && localStorage.getItem('slotsBonusResume:me') !== null; i++) await settle(100);
    expect(localStorage.getItem('slotsBonusResume:me'), 'a settled pick-em was left on the device').toBeNull();
  });

  it('KEEPS A ROUND WHOSE SETTLEMENT WAS REFUSED, and settles it on the next visit', async () => {
    // Cleared the moment the settlement was sent, a refused payout (the
    // daily ledger, or the one-second spacing) lost the whole round.
    h.refuseNext = true;
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { buyBonusBtn().click(); });
    await settle(90000);
    expect(h.seenText.has('end')).toBe(true);
    expect(settleCount()).toBe(1);
    expect(localStorage.getItem('slotsBonusResume:me'), 'a refused round was thrown away').not.toBeNull();
    leave();
    h.seenText = new Set();
    render(<SlotsGame />);
    await settle(10000);
    expect(settleCount(), 'the refused round was not settled again').toBe(2);
    expect(h.spins[1], 'the second settlement is not the same round').toBe(h.spins[0]);
    expect(h.freeSpinsSeen, 'a played-out round spun again').toBeLessThanOrEqual(10);
    expect(localStorage.getItem('slotsBonusResume:me')).toBeNull();
  });

  it('leaves nothing waiting after a round that finished', async () => {
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { buyBonusBtn().click(); });
    await settle(90000);
    expect(h.seenText.has('end')).toBe(true);
    leave();
    h.seenText = new Set();
    render(<SlotsGame />);
    await settle(5000);
    expect(h.seenText.has('panel'), 'a finished round came back').toBe(false);
    expect(settleCount()).toBe(1);
  });
});
