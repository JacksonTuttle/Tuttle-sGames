/**
 * eggEndToEnd.test.jsx — the easter egg, tapped on the real screens.
 *
 * ── WHY THIS EXISTS, WRITTEN AFTER THE FACT ─────────────────────────────────
 *
 * "I have not been able to reproduce this."
 *
 * The first set of tests for this feature proved the state machine, proved the
 * bound, proved the prize renders, and proved — by scanning the source — that
 * the three screens call noteEggStep. Every one of them passed. The feature
 * still did not work on a phone, because the thing none of them did was TAP
 * THE ACTUAL CONTROLS and see what came out.
 *
 * A source scan can tell you a screen calls noteEggStep. It cannot tell you
 * the token it passes is the token the sequence is waiting for, or that the
 * button is reachable in the state the player is in when they get there. Both
 * of those were wrong.
 *
 * So this drives the real components in the real order, through one module
 * singleton, exactly as navigating between three routes does.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({ coins: 100000, fired: 0, openGroups: {}, prize: 0 }));

// ── the two screens' shared backdrop ──────────────────────────────────────
vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } }, app: {} }));
vi.mock('../../utils/social/guest', () => ({
  isGuest: () => false, can: () => true, guestBlock: () => null,
}));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));
vi.mock('../../utils/sound', () => ({
  playCardDrawSound: () => {}, playBJWinSound: () => {}, playBJLoseSound: () => {},
  playWinSound: () => {}, playLobbyPing: () => {}, playDMSound: () => {},
  playCardPlaceSound: () => {}, playTurnChime: () => {},
}));
vi.mock('../../utils/announcer', () => ({ announce: () => {}, announceSequence: () => {} }));
vi.mock('../../utils/preferences', () => ({
  getAnnouncerEnabled: () => false, setAnnouncerEnabled: () => {},
  getSoundEnabled: () => false, setSoundEnabled: () => {},
}));
// Partially mocked: FriendsPage reaches into this module for a dozen things
// through its own hooks, and naming them by hand is a list that goes stale
// the moment one is added. Only the listeners that would open a socket are
// replaced.
vi.mock('../../utils/social/friends', async (io) => ({
  ...(await io()),
  setActiveGame: () => {}, clearActiveGame: () => {},
  listenFriendUids: (uid, cb) => { cb([]); return () => {}; },
  fetchUserProfiles: async () => ({}),
  listenUserProfiles: () => () => {},
  listenGameInvites: (uid, cb) => { cb([]); return () => {}; },
  listenIncomingRequests: (uid, cb) => { cb([]); return () => {}; },
  listenOutgoingRequests: (uid, cb) => { cb([]); return () => {}; },
  dismissGameInvite: () => {}, syncFriendUids: () => {},
}));
vi.mock('../../utils/casino/roulette', () => ({ settleRouletteRoll: () => Promise.resolve() }));
vi.mock('../../utils/economy/coins', () => ({
  listenUserCoins: (uid, cb) => { cb({ coins: h.coins, lastBonusDate: null, bonusStreak: 0 }); return () => {}; },
  STARTING_COINS: 1000,
}));
/**
 * The prize's own network call. What this file is about is the TAPS reaching
 * the end of the sequence, so the claim is stubbed and the modal is the proof.
 *
 * THE AMOUNT COMES OUT OF h, not out of a literal, and it used to be a
 * literal: 1,000,000,000, left behind through two prize changes. It never
 * failed, because the modal printed the CLIENT's EGG_PRIZE constant and the
 * assertion below compared against the same constant — the mock's answer was
 * never on screen and the case was checking a number against itself. The
 * modal prints the server's amount now, and the stale literal fell out
 * immediately.
 */
vi.mock('../../utils/easterEggClaim', () => ({
  claimEasterEgg: async () => {
    h.fired += 1;
    return { paid: true, amount: h.prize, youAreFirst: true, firstName: null };
  },
}));
vi.mock('../../utils/errorLog', () => ({ logClientError: () => Promise.resolve(true) }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), collection: () => ({}), query: (...p) => p, where: () => ({}),
  orderBy: () => ({}), limit: () => ({}),
  getDoc: async () => ({ exists: () => false, data: () => ({}) }),
  getDocs: async () => ({ docs: [], empty: true }),
  setDoc: async () => {}, updateDoc: async () => {}, deleteDoc: async () => {},
  onSnapshot: (_ref, cb) => { cb({ exists: () => false, data: () => ({}), docs: [] }); return () => {}; },
  writeBatch: () => ({ set() {}, update() {}, delete() {}, commit: async () => {} }),
  increment: (n) => n, serverTimestamp: () => new Date(),
  arrayUnion: (...v) => v, arrayRemove: (...v) => v, deleteField: () => undefined,
}));

const { default: RouletteGame } = await import('../../pages/games/roulette/RouletteGame');
const { default: ShopPage } = await import('../../pages/ShopPage');
const { default: FriendsPage } = await import('../../pages/FriendsPage');
const { __resetEggProgress, eggProgress, EGG_SEQUENCE, noteEggStep, EGG_PRIZE } =
  await import('../../utils/easterEgg');

// Set once the real module is loaded, so the stub pays what the app actually
// promises rather than a number typed here that can go stale behind it.
h.prize = EGG_PRIZE;

const paint = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);
const tap = (el) => act(() => { fireEvent.click(el); });
/** The prize claims through a dynamic import, so the tap that completes the
 *  sequence settles a microtask later. */
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
  __resetEggProgress();
  h.fired = 0;
  try { localStorage.clear(); } catch { /* jsdom */ }
});

/**
 * ── STEP ONE: THE DEALER VOICE ──────────────────────────────────────────────
 */
describe('step one, on the real Roulette screen', () => {
  it('COUNTS FIVE TAPS OF THE DEALER-VOICE BUTTON', () => {
    const { container, unmount } = paint(<RouletteGame />);
    const btn = container.querySelector('.roulette-voice-btn');
    expect(btn, 'the dealer-voice button is not on the screen any more').toBeTruthy();
    for (let i = 0; i < 5; i++) tap(btn);
    expect(eggProgress().at, 'five taps did not advance the sequence to five').toBe(5);
    unmount();
  });

  it('AND TELLS THEM THEY HAVE STARTED SOMETHING, on the real screen', () => {
    /**
     * "So they know they started it." The toast has its own cases in
     * eggStepToast.test.jsx; what this adds is that Roulette actually mounts
     * it, which a component test cannot see — the same gap that let the shop
     * bug ship.
     *
     * Sabotage: take <EggStepToast /> out of RouletteGame and this fails
     * while every case in eggStepToast.test.jsx stays green.
     */
    const { container } = paint(<RouletteGame />);
    const btn = container.querySelector('.roulette-voice-btn');
    for (let i = 0; i < 4; i++) tap(btn);
    expect(document.querySelector('.egg-toast'), 'it spoke before step one was done').toBeNull();
    tap(btn);
    expect(document.querySelector('.egg-toast'), 'nothing told them they had started').toBeTruthy();
    expect(document.body.textContent).toMatch(/started something/i);
  });
});

/**
 * ── STEP TWO: THE FRIENDS TABS ──────────────────────────────────────────────
 */
describe('step two, on the real Friends screen', () => {
  it('COUNTS ADD, STATS, REQUESTS, FRIENDS, ADD', () => {
    const t0 = Date.now();
    for (let i = 0; i < 5; i++) noteEggStep('sound', t0 + i);
    expect(eggProgress().at).toBe(5);

    const { container, unmount } = paint(<FriendsPage />);
    const tabs = [...container.querySelectorAll('.friends-subtab-btn')];
    expect(tabs.length, 'the Friends sub-tabs are not on the screen').toBeGreaterThan(3);
    const byName = (label) => {
      const el = tabs.find(b => b.textContent.trim().startsWith(label));
      expect(el, `no ${label} tab`).toBeTruthy();
      return el;
    };
    for (const label of ['Add', 'Stats', 'Requests', 'Friends', 'Add']) tap(byName(label));
    expect(eggProgress().at, 'the Friends tabs did not advance the sequence').toBe(10);
    // And the second nudge, on the screen step two actually ends on.
    expect(document.querySelector('.egg-toast'), 'nothing marked the end of step two').toBeTruthy();
    expect(document.body.textContent).toMatch(/two down/i);
    unmount();
  });
});

/**
 * ── STEP THREE: THE SHOP ────────────────────────────────────────────────────
 *
 * Driven on its own as well as end-to-end, because it is three different
 * controls and a failure in any one of them looks identical from the outside:
 * nothing happens.
 */
describe('step three, on the real Shop screen', () => {
  /**
   * Walk the sequence up to the shop without the other two screens.
   *
   * SEEDED ON THE REAL CLOCK, which the first version of this helper was not —
   * it used 0..9, and the taps that followed used Date.now(), so the run read
   * as an hour overdue and reset on the first tap. The window is real and it
   * measures against whatever clock the taps are on; a fixture that mixes two
   * of them tests the fixture.
   */
  const atShop = async () => {
    const t0 = Date.now();
    EGG_SEQUENCE.slice(0, 10).forEach((t, i) => noteEggStep(t, t0 + i));
    expect(eggProgress().at).toBe(10);
  };

  it('COUNTS FIVE TAPS ON THE COIN BALANCE', async () => {
    await atShop();
    const { container } = paint(<ShopPage />);
    const pill = container.querySelector('.shop-coins');
    expect(pill, 'the balance pill is not on the shop screen').toBeTruthy();
    for (let i = 0; i < 5; i++) tap(pill);
    expect(eggProgress().at, 'the balance taps were not counted').toBe(15);
  });

  it('COUNTS EXPAND ALL, INVENTORY AND COLLAPSE ALL — and pays out', async () => {
    /**
     * The one that matters, and the one the source scan could not do. Each of
     * these three taps has to emit the token the NEXT step is waiting for, in
     * the state the screen is actually in when it is tapped.
     */
    await atShop();
    const { container } = paint(<ShopPage />);
    const pill = container.querySelector('.shop-coins');
    for (let i = 0; i < 5; i++) tap(pill);

    const expand = screen.getByText('Expand all');
    tap(expand);
    expect(eggProgress().at, 'Expand all did not register').toBe(16);

    tap(screen.getByText(/^Inventory/));
    expect(eggProgress().at, 'the Inventory tab did not register').toBe(17);

    const collapse = screen.getByText('Collapse all');
    expect(collapse, 'there is no Collapse all button on the Inventory tab').toBeTruthy();
    tap(collapse);
    await settle();
    expect(h.fired, 'the sequence finished and nothing claimed the prize').toBe(1);
  });

  it('AND THE PRIZE APPEARS ON THE SCREEN', async () => {
    // The payout is the server's; being TOLD is the Shop's, and a billion
    // landing in silence is indistinguishable from the egg not working.
    await atShop();
    const { container } = paint(<ShopPage />);
    const pill = container.querySelector('.shop-coins');
    for (let i = 0; i < 5; i++) tap(pill);
    tap(screen.getByText('Expand all'));
    tap(screen.getByText(/^Inventory/));
    tap(screen.getByText('Collapse all'));
    await act(async () => { await Promise.resolve(); });
    expect(document.body.textContent).toMatch(/Easter egg found/i);
    // Read out of the constant, not typed. Three copies of the figure were
    // typed into these files and all three went stale the hour the prize
    // changed, which is the same way the rules tests' ceilings went stale.
    expect(document.body.textContent).toContain(EGG_PRIZE.toLocaleString());
  });

  it('WORKS WITH SECTIONS ALREADY OPEN, which is how a real shopper arrives', async () => {
    /**
     * The shop remembers which sections you left open, in localStorage, per
     * device. So the button somebody actually meets says "Collapse all" as
     * often as it says "Expand all" — and a sequence that only admits one of
     * those readings is a sequence most players cannot finish.
     */
    localStorage.setItem('shopOpenGroups', JSON.stringify({ golfBall: true }));
    await atShop();
    const { container } = paint(<ShopPage />);
    const pill = container.querySelector('.shop-coins');
    for (let i = 0; i < 5; i++) tap(pill);
    // What is on the button here is "Collapse all", not "Expand all".
    tap(container.querySelector('.shop-expand-all'));
    tap(screen.getByText(/^Inventory/));
    tap(container.querySelector('.shop-expand-all'));
    await settle();
    expect(h.fired, 'a player with a section left open cannot finish the egg').toBe(1);
  });
});
