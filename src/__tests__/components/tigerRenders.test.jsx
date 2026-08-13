/**
 * tigerRenders.test.jsx — the Tiger screen actually runs.
 *
 * Written before the game shipped rather than after it broke, which is the
 * only difference between this file and the one Daily Golf got. That one
 * exists because a useCallback named a const declared further down — valid
 * syntax so the build passed, not modelled by rules-of-hooks so eslint passed,
 * and the feature's own tests read the file as TEXT so they passed too. The
 * page was blank for everybody.
 *
 * This game has more moving parts than any screen in the app: two timers, a
 * fight that runs on refs, and a pile of coins that banks itself. So the
 * assertions go past "it mounts" into the two things that would actually lose
 * somebody money — that the pending pile is banked when you walk away, and
 * that the fight stops paying when the day's budget is spent.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

const h = vi.hoisted(() => ({ tiger: null, coins: 500000, user: {}, calls: [] }));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../utils/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../utils/coins', () => ({
  STARTING_COINS: 100,
  listenUserCoins: (uid, cb) => { cb({ coins: h.coins, ...h.user }); return () => {}; },
}));
vi.mock('../../utils/tiger', async (importOriginal) => {
  // The real maths and a stubbed wire, same shape as the turtle's render
  // tests: the screen's numbers must come from the model, not from a second
  // copy of it written inline in the JSX.
  const real = await importOriginal();
  return {
    ...real,
    listenTiger: (uid, cb) => { cb(h.tiger); return () => {}; },
    createTiger: async (uid, name) => { h.calls.push(['create', name]); },
    claimCoins: async (uid, t, amount, user, kills) => {
      h.calls.push(['claim', Math.round(amount), kills]);
      return Math.round(amount);
    },
    upgradeTrack: async (uid, t, id) => { h.calls.push(['upgrade', id]); return 2; },
  };
});

const { default: TigerGame } = await import('../../pages/games/tiger/TigerGame');
const real = await vi.importActual('../../utils/tiger');

const tiger = (over = {}) => ({
  uid: 'me', name: 'Rajah', power: 1, speed: 1, fury: 1, kills: 0,
  claimedAt: { toMillis: () => Date.now() - 1000 }, ...over,
});

beforeEach(() => { h.tiger = null; h.coins = 500000; h.user = {}; h.calls = []; });
afterEach(() => { vi.useRealTimers(); });
const body = () => document.body.textContent;

describe('the naming screen, for somebody with no tiger', () => {
  it('MOUNTS WITHOUT THROWING', async () => {
    const { container } = render(<TigerGame />);
    await waitFor(() => expect(container.querySelector('.tg-screen')).toBeTruthy());
    expect(body()).toMatch(/come out of the trees/i);
  });

  it('explains the loop before asking for anything', async () => {
    render(<TigerGame />);
    await waitFor(() => expect(body()).toMatch(/How this works/i));
    expect(body()).toMatch(/Tap the creature/i);
    expect(body()).toMatch(/limit to what he can earn in a day/i);
  });

  it('refuses a bad name rather than writing one', async () => {
    render(<TigerGame />);
    await waitFor(() => expect(screen.getByText('Take him in')).toBeTruthy());
    fireEvent.change(document.querySelector('.tg-input'), { target: { value: '<script>' } });
    fireEvent.click(screen.getByText('Take him in'));
    await waitFor(() => expect(body()).toMatch(/letters/i));
    expect(h.calls).toHaveLength(0);
  });

  it('takes an ordinary one', async () => {
    render(<TigerGame />);
    await waitFor(() => expect(screen.getByText('Take him in')).toBeTruthy());
    fireEvent.change(document.querySelector('.tg-input'), { target: { value: 'Rajah' } });
    fireEvent.click(screen.getByText('Take him in'));
    await waitFor(() => expect(h.calls).toContainEqual(['create', 'Rajah']));
  });
});

describe('the fight', () => {
  it('MOUNTS WITHOUT THROWING, with a creature and a health bar', async () => {
    h.tiger = tiger();
    const { container } = render(<TigerGame />);
    await waitFor(() => expect(container.querySelector('.tg-foe')).toBeTruthy());
    expect(container.querySelector('.tg-hpfill')).toBeTruthy();
    expect(body()).toMatch(/Rajah/);
  });

  it('takes health off when you tap it', async () => {
    h.tiger = tiger();
    render(<TigerGame />);
    await waitFor(() => expect(document.querySelector('.tg-foe')).toBeTruthy());
    const before = document.querySelector('.tg-hpfill').style.width;
    fireEvent.click(document.querySelector('.tg-foe'));
    await waitFor(() => {
      expect(document.querySelector('.tg-hpfill').style.width).not.toBe(before);
    });
  });

  it('shows the damage it did', async () => {
    h.tiger = tiger();
    render(<TigerGame />);
    await waitFor(() => expect(document.querySelector('.tg-foe')).toBeTruthy());
    fireEvent.click(document.querySelector('.tg-foe'));
    await waitFor(() => expect(document.querySelector('.tg-hit')).toBeTruthy());
  });

  it('KILLS AND RESETS rather than going negative', async () => {
    // A creature stuck at zero health is a game that pays once and then stops.
    h.tiger = tiger();
    render(<TigerGame />);
    await waitFor(() => expect(document.querySelector('.tg-foe')).toBeTruthy());
    const foe = document.querySelector('.tg-foe');
    // A fresh creature has 30 health and a tap does 8, so this is well past it.
    for (let i = 0; i < 12; i++) fireEvent.click(foe);
    await waitFor(() => {
      const w = parseFloat(document.querySelector('.tg-hpfill').style.width);
      expect(w).toBeGreaterThan(0);
    });
  });

  it("shows the day's budget, and how much of it is gone", async () => {
    h.tiger = tiger();
    h.user = { tgDate: real.todayKey(), tgEarnedToday: 500 };
    render(<TigerGame />);
    await waitFor(() => expect(body()).toMatch(/Today/));
    expect(body()).toMatch(/500/);
    expect(body()).toMatch(new RegExp(real.dailyBudget(h.tiger).toLocaleString()));
  });

  it('SAYS SO when the day is spent, and keeps rendering', async () => {
    // The screen must not seize up at the cap — he keeps fighting, the coins
    // just stop.
    h.tiger = tiger();
    h.user = { tgDate: real.todayKey(), tgEarnedToday: 999999 };
    render(<TigerGame />);
    await waitFor(() => expect(body()).toMatch(/hunting is done/i));
    fireEvent.click(document.querySelector('.tg-foe'));
    expect(document.querySelector('.tg-foe')).toBeTruthy();
  });
});

describe('banking what was earned', () => {
  it('BANKS THE PILE WHEN THE SCREEN GOES AWAY', async () => {
    // The one that loses somebody a session. Coins accumulate locally and are
    // written on a timer; without the unmount bank, walking away mid-fight
    // throws away everything since the last one.
    h.tiger = tiger();
    const { unmount } = render(<TigerGame />);
    await waitFor(() => expect(document.querySelector('.tg-foe')).toBeTruthy());
    const foe = document.querySelector('.tg-foe');
    for (let i = 0; i < 30; i++) fireEvent.click(foe);
    await waitFor(() => expect(body()).toMatch(/not banked yet/i));

    unmount();
    await waitFor(() => expect(h.calls.some(c => c[0] === 'claim')).toBe(true));
    const claim = h.calls.find(c => c[0] === 'claim');
    expect(claim[1]).toBeGreaterThan(0);
    expect(claim[2]).toBeGreaterThan(0);   // and the kills went with it
  });

  it('banks on its own timer without being asked', async () => {
    vi.useFakeTimers();
    h.tiger = tiger();
    render(<TigerGame />);
    await act(async () => { vi.advanceTimersByTime(50); });
    const foe = document.querySelector('.tg-foe');
    for (let i = 0; i < 30; i++) fireEvent.click(foe);
    await act(async () => { vi.advanceTimersByTime(16000); });
    expect(h.calls.some(c => c[0] === 'claim')).toBe(true);
  });

  it('DOES NOT WRITE ONCE THE DAY IS SPENT', async () => {
    // He keeps swinging at the cap — that is deliberate, the screen must not
    // seize up — but a capped player must not be writing to Firestore every
    // fifteen seconds for zero coins, forever, for the rest of the day.
    vi.useFakeTimers();
    h.tiger = tiger({ claimedAt: { toMillis: () => Date.now() } });
    h.user = { tgDate: real.todayKey(), tgEarnedToday: 999999 };
    render(<TigerGame />);
    await act(async () => { vi.advanceTimersByTime(60000); });
    expect(h.calls.filter(c => c[0] === 'claim')).toHaveLength(0);
  });

  it('offers what piled up while the app was shut', async () => {
    h.tiger = tiger({
      power: 10, speed: 10, fury: 10,
      claimedAt: { toMillis: () => Date.now() - 6 * 3600000 },
    });
    render(<TigerGame />);
    await waitFor(() => expect(body()).toMatch(/While you were away/i));
    fireEvent.click(screen.getByText(/Collect .* coins/));
    await waitFor(() => expect(h.calls.some(c => c[0] === 'claim')).toBe(true));
  });

  it('offers nothing when he was only just collected from', async () => {
    h.tiger = tiger({ claimedAt: { toMillis: () => Date.now() - 500 } });
    render(<TigerGame />);
    await waitFor(() => expect(document.querySelector('.tg-foe')).toBeTruthy());
    expect(body()).not.toMatch(/While you were away/i);
  });
});

describe('upgrades', () => {
  it('MOUNTS the upgrade tab with every track', async () => {
    h.tiger = tiger();
    render(<TigerGame />);
    await waitFor(() => expect(screen.getByText('Upgrades')).toBeTruthy());
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(body()).toMatch(/Power/));
    for (const t of real.TRACKS) expect(body()).toMatch(new RegExp(t.name));
  });

  it('buys one', async () => {
    h.tiger = tiger();
    render(<TigerGame />);
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(screen.getAllByText(/Upgrade — /).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText(/Upgrade — /)[0]);
    await waitFor(() => expect(h.calls).toContainEqual(['upgrade', 'power']));
  });

  it('BANKS BEFORE IT SPENDS', async () => {
    // An upgrade re-reads the balance. Spending before the pile lands means a
    // player can be told they cannot afford something they just earned.
    h.tiger = tiger();
    render(<TigerGame />);
    await waitFor(() => expect(document.querySelector('.tg-foe')).toBeTruthy());
    const foe = document.querySelector('.tg-foe');
    for (let i = 0; i < 30; i++) fireEvent.click(foe);
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(screen.getAllByText(/Upgrade — /).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText(/Upgrade — /)[0]);
    await waitFor(() => expect(h.calls).toContainEqual(['upgrade', 'power']));
    const claimAt = h.calls.findIndex(c => c[0] === 'claim');
    const upgradeAt = h.calls.findIndex(c => c[0] === 'upgrade');
    expect(claimAt).toBeGreaterThanOrEqual(0);
    expect(claimAt).toBeLessThan(upgradeAt);
  });

  it('will not offer one that cannot be afforded', async () => {
    h.tiger = tiger();
    h.coins = 0;
    render(<TigerGame />);
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(body()).toMatch(/Needs/));
    expect(screen.getAllByText(/Needs/)[0].closest('button').disabled).toBe(true);
  });
});
