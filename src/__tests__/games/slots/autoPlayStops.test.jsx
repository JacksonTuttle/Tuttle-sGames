/**
 * autoPlayStops.test.jsx — auto play gives way to a jackpot.
 *
 * The auto-play loop only ever asked two questions: are the reels spinning, and
 * is the pick-em open. A jackpot is neither. So a tier landed, the celebration
 * came up, and 700ms later the machine queued the next spin and ran it
 * UNDERNEATH the overlay — reels moving behind the thing you were reading, the
 * win scrolling away, and your coins still going in while you looked at what
 * you had just been paid.
 *
 * WHAT IS ACTUALLY CHECKED IS THAT NO FURTHER SPIN HAPPENS. The toggle turning
 * itself off is the visible half and the easy half; a version that flipped the
 * button but left a spin already queued would look completely right and still
 * take one more stake. So these count settlement writes, which is where a real
 * spin shows up whatever the button says.
 *
 * The other direction matters just as much: an ordinary win must NOT stop it.
 * Auto play that halts on any payout is auto play that halts constantly, which
 * is the same as not having it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { useEffect } from 'react';

const h = vi.hoisted(() => ({
  spins: [], jackpotWins: [], coins: 500000, admin: true,
  // Free spins roll their own grids inside the component, so a tier can't be
  // forced from outside the way the admin row forces one in the base game.
  // When this is set, that free spin comes back carrying a tier.
  tierOnFreeSpin: 0, freeSpinsSeen: 0, payEverySpin: false, plainSpins: true,
  // When set, the NEXT non-forced server draw returns a grand hit. Off by
  // default so a base-game case is never interrupted by a genuine draw.
  grandNextRoll: false,
}));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../../utils/social/admin', async (io) => ({ ...(await io()), isAdmin: () => h.admin }));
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
// EVERY settled spin is recorded. That list is the assertion — a spin that
// happens under the overlay lands here whatever the toggle says. placeSlotsBet
// is the pre-spin stake; it counts as a spin write, and its resolution is what
// the base-game grand draw waits on, so it resolves true (the stake landed).
vi.mock('../../../utils/casino/slots', () => ({
  settleSlotsSpin: (uid, net) => { h.spins.push(net); return Promise.resolve(); },
  placeSlotsBet: (uid, bet, cost) => { h.spins.push(-cost); return Promise.resolve(true); },
}));
vi.mock('../../../utils/casino/slotsJackpot', async (io) => ({
  ...(await io()),
  listenSlotsJackpot: (cb) => { cb(1000000); return () => {}; },
  growSlotsJackpotIfNeeded: async () => {},
  // The grand tier is the server's now. The admin 5💎 button forces it; the
  // real one is drawn per paid spin. Here it only fires when a test asks, so
  // the base-game cases are not randomly interrupted by a genuine 1-in-11M hit.
  rollSlotsJackpot: ({ force } = {}) => {
    if (!force && !h.grandNextRoll) return Promise.resolve(null);
    h.grandNextRoll = false;
    const hit = { tier: 'jackpot', amount: 1000000 };
    h.jackpotWins.push(hit);
    return Promise.resolve(hit);
  },
  settleSlotsJackpotWin: (uid, tier, amount) => {
    h.jackpotWins.push({ tier, amount });
    return Promise.resolve();
  },
}));

// The pick-em waits for a person to choose three coins, so left real it stalls
// the auto-play loop for ever and every "it kept spinning" assertion below
// would pass for the wrong reason. Resolved on a timer instead — NOT straight
// out of the effect. Child effects run before parent effects, and the game
// reads the pending bonus through a ref that a parent effect fills in, so an
// immediate onDone arrives before the game knows which spin it belongs to, is
// dropped, and leaves the machine spinning for ever.
function FakePickEm({ onDone }) {
  useEffect(() => {
    const t = setTimeout(() => onDone?.(0), 10);
    return () => clearTimeout(t);
  }, [onDone]);
  return <div data-testid="pickem" />;
}
vi.mock('../../../pages/games/slots/components/BonusPickOverlay', () => ({
  default: FakePickEm,
}));

// Everything real except the free-spin evaluation, which can be told to hand
// back a tier on a chosen spin of the session. Off unless a test asks for it.
vi.mock('../../../pages/games/slots/utils/gameLogic', async (io) => {
  const real = await io();
  // The grids the admin row forced. Only those may carry a tier under
  // `plainSpins`; see the note on evaluateSpin.
  const forced = new WeakSet();
  return {
    ...real,
    spinReelsForcedJackpot: (n) => {
      const out = real.spinReelsForcedJackpot(n);
      forced.add(out.grid);
      return out;
    },
    /**
     * Two knobs, both there to stop these cases passing or failing on a dice
     * roll rather than on the behaviour they are named after.
     *
     * `plainSpins` suppresses the pick-em and the free spins. A free-spins
     * round is ten-plus spins of animation — the better part of a minute — so
     * one landing early swallows a whole window and the auto-play loop looks
     * stalled when it is simply busy. It also suppresses a tier the REELS
     * rolled on their own, and only those: the admin row's forced grids keep
     * theirs, because forcing a tier is the entire point elsewhere. This
     * used to leave every tier alone, which was safe while the diamond odds
     * scaled with the bet (a one-coin spin could not land one). Once the
     * ladder went to flat odds, a Mini came up about one spin in 150, and
     * the control case below - twenty spins of "nothing special" - saw one
     * often enough to stop auto play and fail on a dice roll.
     *
     * `payEverySpin` makes ordinary spins pay, so "an ordinary win must not
     * stop auto play" is never met by a window in which nothing won.
     */
    evaluateSpin: (grid, bet) => {
      let out = real.evaluateSpin(grid, bet);
      if (h.plainSpins && (out.pickEmTriggered || out.freeSpinsTriggered)) {
        out = { ...out, pickEmTriggered: false, freeSpinsTriggered: false };
      }
      if (h.plainSpins && out.jackpotLevel && !forced.has(grid)) {
        out = { ...out, jackpotLevel: null, jackpotCount: 0 };
      }
      if (h.payEverySpin && !out.jackpotLevel && !out.pickEmTriggered
        && !out.freeSpinsTriggered) {
        out = { ...out, totalWin: Math.max(out.totalWin, bet * 10) };
      }
      return out;
    },
    evaluateFreeSpin: (...args) => {
      const out = real.evaluateFreeSpin(...args);
      h.freeSpinsSeen += 1;
      if (h.tierOnFreeSpin && h.freeSpinsSeen === h.tierOnFreeSpin) {
        return { ...out, jackpotCount: 3, jackpotLevel: 'minor' };
      }
      return out;
    },
  };
});

const { default: SlotsGame } = await import('../../../pages/games/slots/SlotsGame');

const autoBtn = () => document.querySelector('.slots-auto-btn');
const isAutoOn = () => autoBtn().className.includes('active');
/** The admin row's force buttons — the only way to make a tier land on demand. */
const forceBtn = (label) =>
  [...document.querySelectorAll('.slots-admin-row button')]
    .find(b => b.textContent.startsWith(label));
/**
 * Forces a tier at the first moment the machine is idle.
 *
 * A forced spin is an ordinary spin underneath, so it is refused outright while
 * the reels are already turning — and with auto play running they usually are.
 * Clicking at a fixed moment therefore lands the tier only sometimes, which is
 * exactly how these cases first came to pass four runs in five.
 */
const forceWhenIdle = async (label) => {
  for (let i = 0; i < 300; i++) {
    if (!document.querySelector('.slots-spin-btn')?.disabled) {
        await act(async () => { forceBtn(label).click(); });
      return true;
    }
    await settle(100);
  }
  return false;
};

/** Buys the turtle bonus — the only way to start a free-spins round on demand. */
const buyBonusBtn = () =>
  [...document.querySelectorAll('.slots-buy-btn')]
    .find(b => /BUY BONUS/.test(b.textContent));

/**
 * Time passes in small slices, each its own `act`.
 *
 * NOT a style choice. One big `advanceTimersByTimeAsync` runs the whole reel
 * animation inside a single act, and React commits once at the end — so
 * `spinning` goes true and back to false without a render ever seeing it true.
 * The auto-play effect's dependencies then look unchanged, it never re-runs,
 * and it never queues the next spin: the loop stalls after one spin and the
 * control case below fails for a reason that has nothing to do with the game.
 */
const settle = async (ms) => {
  for (let left = ms; left > 0; left -= 100) {
    await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(100, left)); });
  }
  if (ms <= 0) await act(async () => { await vi.advanceTimersByTimeAsync(0); });
};

beforeEach(() => {
  vi.useFakeTimers();
  h.spins = []; h.jackpotWins = []; h.coins = 500000; h.admin = true;
  h.tierOnFreeSpin = 0; h.freeSpinsSeen = 0; h.payEverySpin = false;
  h.plainSpins = true; h.grandNextRoll = false;
});
afterEach(() => { vi.useRealTimers(); });

describe('auto play and a jackpot', () => {
  it('MOUNTS with auto play off and an admin force row', async () => {
    render(<SlotsGame />);
    await settle(0);
    expect(autoBtn(), 'no auto play button').toBeTruthy();
    expect(isAutoOn()).toBe(false);
    expect(forceBtn('3💎'), 'no admin force row to drive a tier from').toBeTruthy();
  });

  it('keeps spinning on its own while nothing special happens', async () => {
    // The control. Auto play has to actually loop, or every assertion below
    // about it stopping is met by a feature that never ran.
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { autoBtn().click(); });
    // Generous: a spin's reel choreography is about three seconds, and a free
    // spins session that lands in here runs a good deal longer.
    await settle(60000);
    expect(h.spins.length, 'auto play never queued a spin').toBeGreaterThan(2);
    expect(isAutoOn()).toBe(true);
  });

  it('STOPS THE MOMENT A TIER LANDS, and queues nothing after it', async () => {
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { autoBtn().click(); });
    await settle(4000);

    // Force a three-diamond screen: Mini or Minor.
    expect(await forceWhenIdle('3💎'), 'never got a chance to force a tier').toBe(true);
    await settle(12000);

    expect(h.jackpotWins.length, 'no tier was awarded — nothing to stop for')
      .toBeGreaterThan(0);

    // The half that matters goes FIRST. Asserting the button before this would
    // mask it: every way of breaking the stop also leaves the button lit, so
    // the lit-button failure would be the only one ever reported and the
    // stronger check would never be seen to fail.
    const after = h.spins.length;
    await settle(30000);
    expect(h.spins.length, 'it kept spinning underneath the celebration').toBe(after);
    expect(isAutoOn(), 'the auto play button is still lit').toBe(false);
  });

  it('STOPS ON THE TOP TIER TOO — the one worth reading', async () => {
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { autoBtn().click(); });
    await settle(4000);
    expect(await forceWhenIdle('5💎'), 'never got a chance to force a tier').toBe(true);
    await settle(12000);

    expect(h.jackpotWins.at(-1)?.tier).toBe('jackpot');
    const after = h.spins.length;
    await settle(30000);
    expect(h.spins.length, 'it kept spinning underneath the celebration').toBe(after);
    expect(isAutoOn(), 'the auto play button is still lit').toBe(false);
  });

  it('DOES NOT STOP FOR AN ORDINARY WIN', async () => {
    // Auto play that halts on any payout halts constantly, which is the same
    // as not having it. Every spin here pays, so there is no question of the
    // case passing because nothing ever won.
    h.payEverySpin = true;
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { autoBtn().click(); });
    await settle(40000);
    // Each paid spin is now two writes — the stake (negative) then the win
    // (positive) — so the assertion is that wins actually landed, not that
    // every write is positive.
    const wins = h.spins.filter(net => net > 0);
    expect(wins.length, 'auto play never paid a win — this proves nothing').toBeGreaterThan(2);
    expect(h.jackpotWins).toHaveLength(0);
    expect(isAutoOn(), 'an ordinary win switched auto play off').toBe(true);
  });

  it('STOPS FOR A TIER THAT LANDS INSIDE THE FREE SPINS — but lets the round finish', async () => {
    // The second place a tier is paid, and the one the base-game cases never
    // reach. Two things have to be true at once and they pull opposite ways:
    // the free spins were paid for and are owed, so the session must run to the
    // end; and nothing new may be staked once it does.
    h.tierOnFreeSpin = 2;
    h.plainSpins = false; // this case is the free spins
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { buyBonusBtn().click(); });
    // Armed mid-session: the reels are already turning, so this queues nothing
    // now and would only bite when the session ends.
    await settle(2000);
    await act(async () => { autoBtn().click(); });
    expect(isAutoOn(), 'auto play would not arm during the round').toBe(true);

    // WAIT FOR THE ROUND TO ACTUALLY END, rather than for a fixed window.
    //
    // This failed on CI and passed eight times out of eight locally, and the
    // reason is the retrigger: two turtles on a free spin add more spins, so a
    // lucky session runs well past any window picked in advance. The old fixed
    // wait ended mid-session, took its "nothing more was staked" baseline
    // before the session had paid out at all, and then watched the payout land
    // and called it a new spin.
    //
    // The session settles in ONE write when it finishes, so that write is the
    // signal — no guessing at durations.
    for (let i = 0; i < 60 && h.spins.length === 0; i++) await settle(5000);
    expect(h.spins.length, 'the free spins round never finished').toBeGreaterThan(0);

    // Three diamonds split between Mini and Minor on a roll, so either is right.
    expect(['mini', 'minor'], 'no tier landed in the bonus')
      .toContain(h.jackpotWins.at(-1)?.tier);
    // The round was owed and was not cut short.
    expect(h.freeSpinsSeen, 'the session stopped early').toBeGreaterThanOrEqual(10);
    expect(isAutoOn(), 'auto play was still lit after a bonus tier').toBe(false);

    const after = h.spins.length;
    await settle(30000);
    expect(h.spins.length, 'it started spinning again after the round').toBe(after);
  });

  it('picks back up once the celebration is dismissed and auto play is re-armed', async () => {
    // Stopping must not be a dead end — the button has to work again.
    render(<SlotsGame />);
    await settle(0);
    await act(async () => { autoBtn().click(); });
    await settle(4000);
    expect(await forceWhenIdle('3💎'), 'never got a chance to force a tier').toBe(true);
    await settle(12000);
    expect(isAutoOn()).toBe(false);

    await act(async () => { screen.getByText('Awesome!').click(); });
    await act(async () => { autoBtn().click(); });
    const before = h.spins.length;
    await settle(30000);
    expect(h.spins.length, 'auto play could not be started again').toBeGreaterThan(before);
  });
});
