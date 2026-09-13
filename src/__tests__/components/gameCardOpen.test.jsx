/**
 * gameCardOpen.test.jsx — an open game card says so in its class.
 *
 * ── WHY A CLASS MATTERS ─────────────────────────────────────────────────────
 *
 * "Some things on the main page do not look right on desktop view."
 *
 * On a desktop the game cards sit five across, and opening one used to grow
 * the whole row: every neighbour stretched to the open card's height and the
 * top of the page became five 477px posters. The open card also kept its one
 * 267px column, so Golf's description wrapped to eight lines and its fourth
 * button was clipped. The desktop stylesheet now gives the OPEN card two
 * columns and leaves the closed ones at their own height — and the only way a
 * stylesheet can know a card is open is this class. Drop it from one card and
 * that card is back to the squeezed column on every monitor, with nothing in
 * jsdom able to see the difference.
 *
 * The cap check — whether the panel is tall enough for its buttons — is a
 * layout question and lives in browser-check's home-open screen, not here.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import fs from 'node:fs';

vi.mock('react-router-dom', () => ({
  useNavigate: () => () => {},
  useLocation: () => ({ state: null, pathname: '/games' }),
  Link: ({ children }) => <a>{children}</a>,
}));
vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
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
vi.mock('../../utils/social/guest', async (io) => ({ ...(await io()), isGuest: () => false }));
vi.mock('../../utils/social/admin', async (io) => ({ ...(await io()), isAdmin: () => true }));
vi.mock('../../utils/economy/coins', async (io) => ({
  ...(await io()),
  // Already claimed today, so the bonus modal stays out of the way.
  listenUserCoins: (uid, cb) => { cb({ coins: 500, lastBonusDate: '2099-01-01', bonusStreak: 1 }); return () => {}; },
}));

const { default: GamesPage } = await import('../../pages/GamesPage');

// By the title's own text node: "Golf" must not also match "Golf (Card Game)",
// and as admin a heading can carry a status badge after the name.
const cardOf = (title) => {
  const h = [...document.querySelectorAll('.game-header h2')]
    .find(x => (x.firstChild?.textContent || '').trim() === title);
  if (!h) throw new Error(`no card titled ${title}`);
  return h.closest('.game-card');
};

describe('an open game card', () => {
  it('CARRIES THE open CLASS while open, and only then', () => {
    render(<GamesPage />);
    const golf = cardOf('Golf');
    expect(golf.classList.contains('open')).toBe(false);
    fireEvent.click(golf.querySelector('.game-header'));
    expect(golf.classList.contains('open'), 'opened, but the stylesheet cannot tell').toBe(true);
    fireEvent.click(golf.querySelector('.game-header'));
    expect(golf.classList.contains('open')).toBe(false);
  });

  it('is its own card, not its neighbours', () => {
    render(<GamesPage />);
    fireEvent.click(cardOf('Racing').querySelector('.game-header'));
    expect(cardOf('Racing').classList.contains('open')).toBe(true);
    expect(cardOf('Golf').classList.contains('open')).toBe(false);
    expect(cardOf('Word Hunt').classList.contains('open')).toBe(false);
  });

  it('EVERY card is wired, including the tycoon with its own class', () => {
    render(<GamesPage />);
    // As admin every card is on screen. Each header toggles its own card.
    const cards = document.querySelectorAll('.game-card');
    expect(cards.length).toBeGreaterThanOrEqual(11);
    for (const c of cards) {
      fireEvent.click(c.querySelector('.game-header'));
      expect(c.classList.contains('open'), `${c.querySelector('h2').textContent} does not say it is open`).toBe(true);
    }
    expect(document.querySelector('.tt-game-card.open')).not.toBeNull();
  });

  it('is what the desktop stylesheet keys on', () => {
    // The class is only worth anything if a rule reads it: two columns for
    // the open card, and rows that stop stretching to the tallest one.
    const css = fs.readFileSync('src/pages/css/GamesPage.css', 'utf8');
    expect(css).toMatch(/\.games-row > \.game-card\.open \{ grid-column: span 2; \}/);
    const desktop = css.slice(css.indexOf('@media (min-width: 640px)'));
    expect(desktop).toMatch(/align-items: start;/);
    expect(desktop, 'stretch is back — opening one card grows the whole row again')
      .not.toMatch(/\.games-row \{[^}]*align-items: stretch/);
  });
});
