/**
 * eggHintInPaytable.test.jsx — the easter egg's last hint, behind a button in
 * the slots paytable.
 *
 * ── WHAT WAS ASKED FOR ──────────────────────────────────────────────────────
 *
 * "After when someone completes step 1/2, for them to find the answer to step
 * 3, have a little hint button that shows up and when they click on it it
 * tells them how to complete step 3. I want this to be right underneath
 * 'Payouts are multiples of your line bet…'."
 *
 * ── WHY THIS RENDERS THE WHOLE MACHINE ──────────────────────────────────────
 *
 * Because the ask is about a POSITION, and a position is the one thing a
 * component rendered on its own cannot be asked about. "Right underneath the
 * payouts note" is checked by finding both nodes in one real document and
 * comparing them; a source scan for `<EggStepThreeHint />` next to the note
 * would pass with the component inside a branch that never renders, or in the
 * wrong drawer entirely.
 *
 * The egg's own correctness — which taps, in which order — is easterEgg.test.js's
 * job and is not re-checked here.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';

const h = vi.hoisted(() => ({ coins: 500000 }));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../../utils/social/admin', async (io) => ({ ...(await io()), isAdmin: () => false }));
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
  settleSlotsSpin: () => Promise.resolve(),
  placeSlotsBet: () => Promise.resolve(true),
}));
vi.mock('../../../utils/casino/slotsJackpot', async (io) => ({
  ...(await io()),
  listenSlotsJackpot: (cb) => { cb(1000000); return () => {}; },
  growSlotsJackpotIfNeeded: async () => {},
  rollSlotsJackpot: () => Promise.resolve(null),
  settleSlotsJackpotWin: () => Promise.resolve(),
}));

const { default: SlotsGame } = await import('../../../pages/games/slots/SlotsGame');
const { noteEggStep, __resetEggProgress, EGG_SEQUENCE, EGG_STEP_ENDS, eggStepTaps } =
  await import('../../../utils/easterEgg');

/** Walk the run up to `n` taps, exactly as the three screens would. */
const tapTo = (n) => act(() => {
  for (const t of EGG_SEQUENCE.slice(0, n)) noteEggStep(t);
});

/** The paytable is a drawer and starts shut, like a player finds it. */
const openPayouts = async () => {
  await act(async () => {
    fireEvent.click(screen.getByText(/^PAYOUTS/));
  });
};

const note = () => document.querySelector('.slots-paytable-note');
const button = () => document.querySelector('.slots-egg-hint-btn');
const answer = () => document.querySelector('.slots-egg-hint');

beforeEach(() => { __resetEggProgress(); });
afterEach(() => { __resetEggProgress(); vi.useRealTimers(); });

describe('to everybody else', () => {
  it('THE PAYTABLE SHOWS NOTHING EXTRA AT ALL', async () => {
    /**
     * This drawer is one of the most-read panels in the game. A secret
     * printed here for every player is not a secret.
     *
     * Sabotage: drop the `if (step !== 3) return null` and this fails.
     */
    render(<SlotsGame />);
    await openPayouts();
    expect(note(), 'the payouts note has gone').toBeTruthy();
    expect(button(), 'the hint button is offered to somebody who never started')
      .toBeNull();
    expect(answer()).toBeNull();
  });

  it('and not part-way through either step one or step two', async () => {
    // Everything short of ten taps. The hint is for the LAST step, and
    // offering it earlier would skip the two the player is actually on.
    for (const n of [1, 4, 5, 7, 9]) {
      __resetEggProgress();
      tapTo(n);
      const { unmount } = render(<SlotsGame />);
      await openPayouts();
      expect(button(), `the hint showed after ${n} taps`).toBeNull();
      unmount();
    }
  });
});

describe('to somebody on step three', () => {
  it('OFFERS A BUTTON, AND SAYS NOTHING UNTIL IT IS PRESSED', async () => {
    /**
     * The shape that was asked for, and the right one: this is the last step,
     * and somebody who has done ten deliberate taps across two screens may
     * want to work out the rest themselves. Printing the answer unasked takes
     * the end of the hunt from the person who nearly finished it.
     */
    tapTo(EGG_STEP_ENDS[1]);
    render(<SlotsGame />);
    await openPayouts();
    expect(button(), 'somebody on the last step is offered nothing').toBeTruthy();
    expect(answer(), 'the answer was printed without being asked for').toBeNull();
    for (const line of eggStepTaps(3)) {
      expect(document.body.textContent, `the paytable already gives away "${line}"`)
        .not.toContain(line);
    }
  });

  it('AND TELLS THEM THE WHOLE OF STEP THREE WHEN IT IS', async () => {
    tapTo(EGG_STEP_ENDS[1]);
    render(<SlotsGame />);
    await openPayouts();
    await act(async () => { fireEvent.click(button()); });
    expect(answer(), 'pressing the hint button said nothing').toBeTruthy();
    expect(answer().textContent).toMatch(/Shop/i);
    for (const line of eggStepTaps(3)) {
      expect(answer().textContent, `the hint leaves out "${line}"`).toContain(line);
    }
  });

  it('SITS DIRECTLY UNDER THE PAYOUTS NOTE, where it was asked for', async () => {
    /**
     * Measured in the real document rather than scanned for in the source: a
     * source check passes with the component mounted in the wrong drawer, or
     * inside a branch that never runs.
     *
     * Node.DOCUMENT_POSITION_FOLLOWING is 4 — "the hint comes after the note"
     * — and `nextElementSibling` pins the "directly".
     */
    tapTo(EGG_STEP_ENDS[1]);
    render(<SlotsGame />);
    await openPayouts();
    expect(note().compareDocumentPosition(button()) & 4,
      'the hint is somewhere above the payouts note').toBeTruthy();
    expect(note().nextElementSibling, 'something got in between the note and the hint')
      .toBe(button());
  });

  it('and the folded repeat is what makes it readable', () => {
    /**
     * Step three is five taps of one control followed by three others.
     * Spelled out it starts "the coin balance, the coin balance, the coin
     * balance, the coin balance, the coin balance", which is five
     * instructions where there is one — nobody follows that without losing
     * count, and losing count is a wrong tap that starts them over.
     */
    expect(eggStepTaps(3)).toEqual([
      'the coin balance 5 times', 'Expand/Collapse all', 'Inventory', 'Expand/Collapse all',
    ]);
  });
});

describe('after the egg is finished', () => {
  it('IS GONE, because there is nothing left to hint at', async () => {
    // The run resets to idle on the eighteenth tap. A hint still offering to
    // explain the step they have just completed would be a button that does
    // nothing but confuse.
    tapTo(EGG_SEQUENCE.length);
    render(<SlotsGame />);
    await openPayouts();
    expect(button()).toBeNull();
    expect(answer()).toBeNull();
  });

  it('BUT A FUMBLE IN STEP THREE KEEPS IT, which is when it is worth most', async () => {
    /**
     * This case used to assert the opposite, and the opposite used to be
     * right: a wrong tap cost the whole run. Steps are banked now, so a
     * fumble leaves them at the start of step three — which is precisely the
     * moment somebody comes looking for the order again.
     *
     * Step three is eight taps and the longest of the three, so this is the
     * step most likely to be fumbled and the hint most likely to be needed
     * twice.
     */
    tapTo(EGG_STEP_ENDS[1]);
    act(() => { noteEggStep('shop:coins'); noteEggStep('friends:stats'); });
    render(<SlotsGame />);
    await openPayouts();
    expect(button(), 'a fumble in step three took the step-three hint away')
      .toBeTruthy();
  });
});
