/**
 * CasinoTracker.test.jsx — the admin screen, rendered.
 *
 * Grepping the file for "summarize" would pass with the component returning
 * null, so this renders it and reads what an admin would actually see: the
 * rows, the numbers on them, and the sign conventions — which are the part
 * most likely to be quietly wrong, because a losing player rendered as a
 * winning one still looks like a perfectly ordinary table.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ bets: [], users: [], pruned: 0 }));

vi.mock('../../utils/casinoLog', async (importOriginal) => {
  // The real arithmetic, a stubbed transport — the point is that the screen's
  // numbers come from summarize()/reconcile() and not from a second copy of
  // the same sums written inline in the JSX.
  const real = await importOriginal();
  return {
    ...real,
    listenCasinoBets: (cb) => { cb(h.bets); return () => {}; },
    pruneCasinoBets: async () => h.pruned,
  };
});
vi.mock('../../utils/coins', () => ({ adminListUsers: async () => h.users }));

const { default: CasinoTracker } = await import('../../components/CasinoTracker');
const { gambDayNumber } = await import('../../utils/gamblingLedger');

const bet = (over = {}) => ({
  id: Math.random().toString(36).slice(2), uid: 'u1', name: 'Ann', game: 'slots',
  stake: 100, net: -100, won: 0, detail: '', ledger: true,
  atMs: Date.UTC(2026, 7, 12, 15, 4, 5), pending: false, ...over,
});

beforeEach(() => { h.bets = []; h.users = []; h.pruned = 0; });

const body = () => document.body.textContent;

describe('the feed', () => {
  it('shows a line per round: who, which game, the bet and the result', () => {
    h.bets = [bet({ name: 'Ann', game: 'craps', stake: 250, net: -250, detail: '3+4 = 7' })];
    render(<CasinoTracker />);
    expect(body()).toContain('Ann');
    expect(body()).toContain('Craps');
    expect(body()).toContain('250');
    expect(body()).toContain('3+4 = 7');
  });

  it('signs a win and a loss differently, which is the whole column', () => {
    h.bets = [bet({ id: 'w', net: 900 }), bet({ id: 'l', net: -100 })];
    const { container } = render(<CasinoTracker />);
    const cells = [...container.querySelectorAll('.ct-num')].map(n => n.textContent);
    expect(cells).toContain('+900');
    expect(cells).toContain('−100');
    expect(container.querySelector('.ct-up')).toBeTruthy();
    expect(container.querySelector('.ct-down')).toBeTruthy();
  });

  it('says so plainly when nothing has been logged', () => {
    render(<CasinoTracker />);
    expect(body()).toMatch(/No bets logged yet/i);
  });
});

describe('the totals', () => {
  it('adds up the rounds, the wagering and the net', () => {
    h.bets = [
      bet({ id: 'a', stake: 100, net: 300 }),
      bet({ id: 'b', stake: 100, net: -100 }),
      bet({ id: 'c', stake: 300, net: -100 }),
    ];
    const { container } = render(<CasinoTracker />);
    const strip = container.querySelector('.ct-totals').textContent;
    expect(strip).toContain('3');        // rounds
    expect(strip).toContain('500');      // wagered
    expect(strip).toContain('+100');     // players up 100
    expect(strip).toContain('-20.0%');   // so the house is DOWN 20%
  });
});

describe('the other two views', () => {
  beforeEach(() => {
    h.bets = [
      bet({ id: 'a', uid: 'u1', name: 'Ann', game: 'slots', stake: 100, net: -100 }),
      bet({ id: 'b', uid: 'u2', name: 'Bo', game: 'craps', stake: 900, net: 50 }),
    ];
  });

  it('lists one row per player', () => {
    render(<CasinoTracker />);
    fireEvent.click(screen.getByText('Players'));
    expect(body()).toContain('Ann');
    expect(body()).toContain('Bo');
    expect(body()).toContain('900');
  });

  it('lists one row per game, with the edge that game is really running', () => {
    render(<CasinoTracker />);
    fireEvent.click(screen.getByText('Games'));
    expect(body()).toContain('Slots');
    expect(body()).toContain('Craps');
    expect(body()).toMatch(/Edge is the house/i);
  });

  it('narrows to one player when their row is tapped', () => {
    const { container } = render(<CasinoTracker />);
    fireEvent.click(screen.getByText('Players'));
    fireEvent.click(screen.getByText('Bo'));
    // Back on the feed, showing only Bo's round.
    expect(container.querySelectorAll('.ct-row:not(.ct-head)').length).toBe(1);
    expect(body()).toContain('Craps');
  });

  it('filters by game', () => {
    const { container } = render(<CasinoTracker />);
    // The filter row's Craps button, not the word "Craps" sitting in a feed
    // row — both are on screen, which is the whole reason the filter exists.
    const chip = [...container.querySelectorAll('.ct-filters button')]
      .find(b => b.textContent === 'Craps');
    fireEvent.click(chip);
    expect(container.querySelectorAll('.ct-row:not(.ct-head)').length).toBe(1);
  });
});

describe('the ledger check', () => {
  // The one claim on the page that is not simply what a client reported.
  it('names a player whose coins moved further than their bets explain', async () => {
    h.bets = [bet({ uid: 'u1', name: 'Ann', net: -100 })];
    h.users = [{ uid: 'u2', displayName: 'Mallory', gambDay: gambDayNumber(), gambNet: 750000 }];
    render(<CasinoTracker />);
    fireEvent.click(screen.getByText('Check against the ledger'));
    await waitFor(() => expect(body()).toContain('Mallory'));
    expect(body()).toContain('+750,000');
  });

  it('says so when everything reconciles', async () => {
    h.bets = [bet({ uid: 'u1', net: -100 })];
    h.users = [{ uid: 'u1', displayName: 'Ann', gambDay: gambDayNumber(), gambNet: -100 }];
    render(<CasinoTracker />);
    fireEvent.click(screen.getByText('Check against the ledger'));
    await waitFor(() => expect(body()).toMatch(/matches the bets they logged/i));
  });

  it('says what the check does NOT cover, next to every result', () => {
    // A clean result means "the casino ledger adds up", not "nobody is
    // cheating". Coins from the daily bonus, Word Hunt, the weekly games, a
    // marketplace sale or a shop resell never touch this ledger — they cannot
    // cause a gap and are not checked by it. An admin reading the smaller
    // claim as the larger one is how this screen would do harm.
    h.users = [{ uid: 'u1', displayName: 'Ann', gambDay: gambDayNumber(), gambNet: 0 }];
    render(<CasinoTracker />);
    fireEvent.click(screen.getByText('Check against the ledger'));
    return waitFor(() => {
      expect(body()).toMatch(/Slots, Craps, Roulette only/i);
      expect(body()).toMatch(/Blackjack/);
      expect(body()).toMatch(/login\s*bonus/i);
      expect(body()).toMatch(/marketplace/i);
    });
  });

  it('does not flag a Blackjack player, whose coins bypass the ledger', async () => {
    h.bets = [bet({ uid: 'u1', name: 'Ann', game: 'blackjack', stake: 500, net: -500 })];
    h.users = [{ uid: 'u1', displayName: 'Ann', gambDay: gambDayNumber(), gambNet: 0 }];
    render(<CasinoTracker />);
    fireEvent.click(screen.getByText('Check against the ledger'));
    await waitFor(() => expect(body()).toMatch(/matches the bets they logged/i));
  });

  it('is honest on screen about what a line is worth', () => {
    // The tracker must not look more certain than it is: the payouts are
    // client-rolled, and an admin acting on a line as though it were proof is
    // the failure mode this wording exists to prevent.
    render(<CasinoTracker />);
    expect(body()).toMatch(/what a client/i);
  });
});
