/**
 * adminGameToggle.test.jsx — the switch, actually switching.
 *
 * adminGames.test.js reads source text and says every gated game has a row.
 * That is the guard against the gap Turtle Warfare fell into, and it proves
 * nothing about the row WORKING: a list can be complete while the panel that
 * renders it is wired to the wrong key, or writes the wrong status, or writes
 * nothing at all. This renders the real screen and presses the real buttons.
 *
 * Warfare is the one spelled out by name because it is the one that was
 * missing; the rest are covered as a set.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';

const h = vi.hoisted(() => ({ status: {}, wrote: [] }));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../firebase', () => ({
  db: {},
  auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'jacksontuttlemail@gmail.com' } },
}));
vi.mock('firebase/auth', () => ({ signOut: async () => {} }));
// Nothing here talks to Firestore — the two listeners the panel uses are
// stubbed below — but SettingsPage pulls in half the utils folder, and any one
// of them building a query at import time is enough to fail the render.
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), collection: () => ({}), query: () => ({}), where: () => ({}),
  orderBy: () => ({}), limit: () => ({}),
  getDoc: async () => ({ exists: () => false, data: () => ({}) }),
  getDocs: async () => ({ docs: [], empty: true, forEach: () => {} }),
  onSnapshot: (_r, next) => {
    if (typeof next === 'function') next({ exists: () => false, data: () => ({}), docs: [], forEach: () => {} });
    return () => {};
  },
  setDoc: async () => {}, updateDoc: async () => {}, deleteDoc: async () => {},
  addDoc: async () => ({}), writeBatch: () => ({ set: () => {}, update: () => {}, commit: async () => {} }),
  runTransaction: async () => {}, increment: (n) => n, serverTimestamp: () => 'TS',
  arrayUnion: (...a) => a, arrayRemove: (...a) => a, deleteField: () => null,
  Timestamp: { now: () => ({ toMillis: () => Date.now() }) },
}));
vi.mock('../../utils/social/admin', async (io) => {
  const real = await io();
  return {
    ...real,
    isAdmin: () => true,
    isRealAdmin: () => true,
    isViewingAsPlayer: () => false,
    listenGameStatus: (cb) => { cb({ ...h.status }); return () => {}; },
    listenBetaEmails: (cb) => { cb([]); return () => {}; },
    setGameStatus: async (game, status) => { h.wrote.push({ game, status }); },
  };
});
vi.mock('../../utils/economy/coins', async (io) => ({
  ...(await io()),
  adminListUsers: async () => [],
}));
vi.mock('../../utils/economy/customTag', async (io) => ({
  ...(await io()),
  listenPendingCustomTags: (cb) => { cb([]); return () => {}; },
}));

const { default: SettingsPage } = await import('../../pages/SettingsPage');
const { ADMIN_GAMES, GAME_STATUSES } = await import('../../utils/social/admin');

const draw = async () => {
  const out = render(<SettingsPage />);
  await act(async () => {});
  return out;
};

/** The row of status buttons for one game, found by its label. */
const rowFor = (container, label) => {
  const row = [...container.querySelectorAll('.admin-game-row')]
    .find(r => r.querySelector('.settings-toggle-label')?.textContent === label);
  return row ? [...row.querySelectorAll('.admin-status-btn')] : null;
};

beforeEach(() => { h.status = {}; h.wrote = []; });

describe('the admin game switches', () => {
  it('SHOWS A ROW FOR TURTLE WARFARE', async () => {
    // The gap. Everything else about Warfare was gated correctly and there
    // was no row, so the game sat at whatever appConfig said with no way in
    // the app to change it.
    const { container } = await draw();
    expect(rowFor(container, 'Turtle Warfare'),
      'Turtle Warfare has no switch in the admin panel').toBeTruthy();
  });

  it('SHOWS A ROW FOR EVERY GAME ON THE LIST', async () => {
    const { container } = await draw();
    const missing = ADMIN_GAMES.filter(g => !rowFor(container, g.label)).map(g => g.label);
    expect(missing, `these are on the list and not on the screen: ${missing.join(', ')}`)
      .toEqual([]);
  });

  it('OFFERS ALL FOUR STATES, AND WRITES THE ONE THAT WAS PRESSED', async () => {
    const { container } = await draw();
    const row = rowFor(container, 'Turtle Warfare');
    expect(row, 'no Warfare row').toBeTruthy();
    expect(row.length, 'Warfare is missing some of its states').toBe(GAME_STATUSES.length);

    // Test mode for everybody, which is what "let people try it" means.
    const testAll = row.find(b => /Test Mode for All Users/.test(b.textContent));
    await act(async () => { testAll.click(); });
    expect(h.wrote, 'pressing the button wrote nothing').toHaveLength(1);
    // THE KEY MATTERS AS MUCH AS THE STATUS. A row wired to the wrong key
    // writes a perfectly valid status for a game nobody asked about, and the
    // screen would still light up the button that was pressed.
    expect(h.wrote[0]).toEqual({ game: 'turtleWarfare', status: 'test-all' });
  });

  it('writes each of the four, not just the one', async () => {
    const { container } = await draw();
    const row = rowFor(container, 'Turtle Warfare');
    for (const btn of row) await act(async () => { btn.click(); });
    expect(h.wrote.map(w => w.status), 'the four buttons do not write four states')
      .toEqual(GAME_STATUSES);
    expect(new Set(h.wrote.map(w => w.game)), 'a button wrote to the wrong game')
      .toEqual(new Set(['turtleWarfare']));
  });

  it('SHOWS WHICH STATE IS CURRENTLY SET', async () => {
    // Four buttons that all look the same is four buttons that tell you
    // nothing about what the game is doing right now.
    h.status = { turtleWarfare: 'disabled' };
    const { container } = await draw();
    const on = rowFor(container, 'Turtle Warfare').filter(b => b.className.includes('selected'));
    expect(on, 'nothing marks the state the game is actually in').toHaveLength(1);
    expect(on[0].textContent).toMatch(/Disable/);
  });

  it('MARKS ONE STATE PER ROW, NOT ONE ACROSS THE PANEL', async () => {
    // Every row renders the same four labels. A selection keyed off the label
    // rather than the row would light up "Disable" on all twelve games the
    // moment one of them was disabled — and each row would still look right
    // on its own.
    h.status = { turtleWarfare: 'disabled', slots: 'enabled' };
    const { container } = await draw();
    const lit = (label) => rowFor(container, label).filter(b => b.className.includes('selected'));
    expect(lit('Turtle Warfare')[0].textContent).toMatch(/Disable/);
    expect(lit('Tuttle Slot Time')[0].textContent).toMatch(/Enabled/);
  });
});
