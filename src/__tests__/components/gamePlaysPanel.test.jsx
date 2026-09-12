/**
 * gamePlaysPanel.test.jsx — the admin "most played" table, and who is in it.
 *
 * ── WHAT WAS WRONG, AND WHY THE PANEL WAS NOT THE PROBLEM ───────────────────
 *
 * "The most played isn't working, it keeps just saying one person. I want to
 * know who all plays it, and how many times."
 *
 * The panel was reporting exactly what it had been given. noteGamePlay read the
 * day's running total before writing total + 1, and gamePlays is
 * `allow read: if isAdminEmail()` — so for every non-admin that read threw
 * permission-denied before the write was attempted, the catch swallowed it, and
 * no play was ever recorded. The only rows in the collection belonged to the one
 * account that could read them. That fix is an increment and lives in
 * gamePlayLog.js; this file is the other half of the request.
 *
 * ── WHY THE NAMES ARE A SEPARATE READ THAT MAY FAIL ─────────────────────────
 *
 * The ranking is the panel. The names make a row readable. If the roster read
 * is refused, a table of uids still answers "who plays it and how many times" —
 * ugly, not wrong — so a failure there must not take the counts down with it.
 * The case below is the one that would otherwise be found by an admin opening
 * the panel one day and seeing nothing at all.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';

const h = vi.hoisted(() => ({
  rows: [], users: [], usersThrow: false, queryThrow: false, served: 0,
}));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'admin' } } }));
vi.mock('firebase/firestore', () => ({
  collection: () => ({}),
  query: () => ({}),
  where: () => ({}),
  /**
   * THE ROWS ARE SERVED ONCE, not once per chunk.
   *
   * The panel asks for 30 days in chunks of ten, because `where('day','in',…)`
   * takes at most ten values — three queries whose day sets are DISJOINT, so
   * real Firestore returns each document exactly once across them. A mock that
   * answered every chunk with the whole list tripled every count, which is what
   * this one did first: nine opens rendered as twenty-seven, and the assertions
   * were on the way to being rewritten to expect it.
   */
  getDocs: async () => {
    if (h.queryThrow) throw Object.assign(new Error('nope'), { code: 'permission-denied' });
    h.served += 1;
    return { docs: h.served === 1 ? h.rows.map(r => ({ data: () => r })) : [] };
  },
}));
vi.mock('../../utils/economy/coins', () => ({
  adminListUsers: async () => {
    if (h.usersThrow) throw new Error('nope');
    return h.users;
  },
}));

const { default: GamePlaysPanel } = await import('../../components/GamePlaysPanel');

const play = (game, uid, n, day = '2026-09-10') => ({ game, uid, n, day });
const loadBtn = () => screen.getByRole('button', { name: /load most played/i });
const gameRow = (label) => screen.getByRole('button', { name: new RegExp(label, 'i') });
const body = () => document.body.textContent;

const load = async () => {
  render(<GamePlaysPanel />);
  await act(async () => { loadBtn().click(); });
};

beforeEach(() => {
  h.rows = [];
  h.users = [];
  h.usersThrow = false;
  h.queryThrow = false;
  h.served = 0;
  document.body.innerHTML = '';
});

describe('the ranking', () => {
  beforeEach(() => {
    h.rows = [
      play('blackjack', 'u1', 9), play('blackjack', 'u2', 4), play('blackjack', 'u3', 1),
      play('slots', 'u1', 3),
    ];
    h.users = [
      { uid: 'u1', displayName: 'Jackson' },
      { uid: 'u2', displayName: 'Brayden' },
      { uid: 'u3', displayName: 'Mia' },
    ];
  });

  it('shows each game with its opens and how many people', async () => {
    await load();
    expect(body()).toMatch(/Blackjack/);
    expect(body()).toMatch(/14/);        // 9 + 4 + 1
    expect(body()).toMatch(/3\s*people/);
  });

  it('SAYS "person" FOR ONE AND "people" FOR MORE', async () => {
    // The wording the report quoted. It was right then and it has to stay
    // right now that the number it describes is real.
    await load();
    expect(body()).toMatch(/1\s*person/);   // slots, played by u1 alone
    expect(body()).toMatch(/3\s*people/);
  });

  it('DOES NOT LIST THE PLAYERS UNTIL THE ROW IS OPENED', async () => {
    // The control for every case below. A panel that rendered all the names at
    // once would pass "shows who plays it" without the row ever being tapped,
    // and the table would be unreadable with a family's worth of rows.
    await load();
    expect(body(), 'the breakdown is showing before anything was tapped')
      .not.toMatch(/Brayden/);
  });
});

describe('who plays it, and how many times', () => {
  beforeEach(() => {
    h.rows = [
      play('blackjack', 'u1', 9), play('blackjack', 'u2', 4),
      play('blackjack', 'u1', 2, '2026-09-11'),
    ];
    h.users = [{ uid: 'u1', displayName: 'Jackson' }, { uid: 'u2', displayName: 'Brayden' }];
  });

  it('NAMES EVERY PLAYER AND THEIR OWN COUNT WHEN THE ROW IS OPENED', async () => {
    await load();
    await act(async () => { gameRow('Blackjack').click(); });
    expect(body()).toMatch(/Jackson/);
    expect(body()).toMatch(/Brayden/);
    // 9 + 2 across two days, added up rather than listed per day.
    expect(body()).toMatch(/11/);
  });

  it('closes again on a second tap', async () => {
    await load();
    await act(async () => { gameRow('Blackjack').click(); });
    await act(async () => { gameRow('Blackjack').click(); });
    expect(body(), 'the row cannot be closed once opened').not.toMatch(/Brayden/);
  });

  it('is a real button, so it can be reached and read out', async () => {
    await load();
    expect(gameRow('Blackjack').getAttribute('aria-expanded')).toBe('false');
    await act(async () => { gameRow('Blackjack').click(); });
    expect(gameRow('Blackjack').getAttribute('aria-expanded')).toBe('true');
  });

  it('FALLS BACK TO THE UID rather than hiding a player it cannot name', async () => {
    // A player whose profile could not be read is still a real person with a
    // real count. Dropping the row, or calling them "Unknown", would make the
    // list add up to less than the total with nothing to say why.
    h.users = [{ uid: 'u1', displayName: 'Jackson' }];
    await load();
    await act(async () => { gameRow('Blackjack').click(); });
    expect(body()).toMatch(/u2/);
  });

  it('STILL SHOWS THE COUNTS WHEN THE ROSTER READ FAILS', async () => {
    // The names are a second, separate read. Folding it into the first would
    // throw the ranking away to lose the labels, which is the wrong half to
    // give up.
    h.usersThrow = true;
    await load();
    expect(body(), 'a failed name lookup took the whole table down').toMatch(/Blackjack/);
    await act(async () => { gameRow('Blackjack').click(); });
    expect(body()).toMatch(/u1/);
  });
});

describe('when there is nothing to show', () => {
  it('says so rather than rendering an empty table', async () => {
    await load();
    expect(body()).toMatch(/Nothing recorded yet/i);
  });

  it('reports a refused query instead of looking empty', async () => {
    // An empty panel and a broken one look identical, and this collection is
    // admin-only — a rules change that locked it would otherwise read as
    // "nobody plays anything".
    h.queryThrow = true;
    await load();
    expect(body()).toMatch(/Could not load play counts/i);
    expect(body()).toMatch(/permission-denied/);
  });
});
