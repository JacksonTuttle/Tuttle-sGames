/**
 * eggTapTargets.test.jsx — every tap the egg counts has to be a tap an iPhone
 * will actually send.
 *
 * ── THE BUG THIS EXISTS FOR ─────────────────────────────────────────────────
 *
 * "I am unable to complete the last step."
 *
 * The Shop's balance pill was a plain `<div>` with an `onClick` and no
 * `cursor: pointer`. iOS Safari does not turn a tap on a non-interactive,
 * non-clickable-looking element into a click event, and React delegates its
 * listeners to the root container — so a click that is never dispatched never
 * reaches the handler. The pill was dead to touch on an iPhone.
 *
 * It was tap ONE of step three, and it was the only control in the whole
 * eighteen that was not a native button. Steps one and two worked, step three
 * could not start, and the symptom was exactly "nothing happens".
 *
 * ── AND NOTHING THIS REPO RUNS COULD SEE IT ─────────────────────────────────
 *
 * eggEndToEnd.test.jsx clicks that very pill and passes, because
 * `fireEvent.click` dispatches straight at the node and skips the entire
 * question of whether a real browser would have produced the event. Headless
 * Chromium has no such heuristic either, so browser-check and phone-diff are
 * blind to it as well. A behavioural test cannot reach this; the only thing
 * that can is a rule about what the controls ARE.
 *
 * So this walks the three screens, finds the control behind every token in
 * EGG_SEQUENCE, and requires each to be something a phone will reliably send
 * a click for: a native interactive element, or one the stylesheet has made
 * look clickable.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync } from 'node:fs';

const h = vi.hoisted(() => ({ coins: 1000 }));

vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/economy/coins', () => ({
  STARTING_COINS: 1000,
  listenUserCoins: (uid, cb) => { cb({ coins: h.coins }); return () => {}; },
}));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), collection: () => ({}), query: (...p) => p, where: () => ({}),
  orderBy: () => ({}), limit: () => ({}), startAfter: () => ({}),
  getDocs: async () => ({ docs: [], empty: true }),
  getDoc: async () => ({ exists: () => false, data: () => ({}) }),
  // Satisfies BOTH shapes, because the Shop attaches doc listeners and query
  // listeners to the same mock and a snapshot that is only one of them throws
  // out of a render this test is not about.
  onSnapshot: (_q, cb) => {
    cb({ docs: [], empty: true, forEach() {}, exists: () => false, data: () => ({}), id: 'x' });
    return () => {};
  },
  setDoc: async () => {}, updateDoc: async () => {}, deleteDoc: async () => {},
  serverTimestamp: () => ({}), increment: (n) => n, arrayUnion: () => ({}),
  arrayRemove: () => ({}), writeBatch: () => ({ set() {}, update() {}, commit: async () => {} }),
  deleteField: () => ({}), runTransaction: async () => {},
}));

const { EGG_SEQUENCE } = await import('../../utils/easterEgg');

/**
 * Which element each token's tap lands on, by the class it carries on screen.
 *
 * Written out rather than derived, because a handler cannot be read back off
 * a React element — and the mapping is the thing under test, so deriving it
 * from the same source would be circular.
 */
const CONTROL = {
  sound: '.roulette-voice-btn',
  'friends:friends': '.friends-subtab-btn',
  'friends:stats': '.friends-subtab-btn',
  'friends:add': '.friends-subtab-btn',
  'friends:requests': '.friends-subtab-btn',
  'shop:coins': '.shop-coins',
  'shop:sections': '.shop-expand-all',
  'shop:inventory': '.shop-tabs button',
};

/** Stylesheets the three screens load, for the cursor fallback. */
const CSS = ['src/pages/ShopPage.css', 'src/pages/FriendsPage.css']
  .map((f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } })
  .join('\n');

/** A rule that a real browser will reliably send a click for. */
const NATIVE = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL', 'SUMMARY']);
const looksClickable = (selector) => {
  const rule = CSS.match(new RegExp(`\\${selector}\\s*\\{[^}]*\\}`))?.[0] || '';
  return /cursor:\s*pointer/.test(rule);
};

beforeEach(() => { h.coins = 1000; });

describe('every control the egg counts', () => {
  it('IS SOMETHING AN IPHONE WILL SEND A CLICK FOR', async () => {
    /**
     * Sabotage: turn the Shop's balance pill back into a <div> and drop
     * `cursor: pointer` from .shop-coins, and this fails on `shop:coins` —
     * which is precisely the state it shipped in and precisely the tap the
     * bug report stalled on.
     */
    const { default: ShopPage } = await import('../../pages/ShopPage');
    render(<MemoryRouter><ShopPage /></MemoryRouter>);

    const bad = [];
    for (const token of [...new Set(EGG_SEQUENCE)]) {
      const selector = CONTROL[token];
      expect(selector, `no control is mapped for the token "${token}"`).toBeTruthy();
      if (!selector.startsWith('.shop')) continue;      // other screens below
      const el = document.querySelector(selector);
      expect(el, `the shop has no ${selector} on it`).toBeTruthy();
      if (!NATIVE.has(el.tagName) && !looksClickable(selector)) {
        bad.push(`${token} -> <${el.tagName.toLowerCase()} class="${el.className}">`);
      }
    }
    expect(bad, 'these egg controls are plain elements an iPhone may never '
      + 'send a click for — make them a <button> or give them cursor: pointer')
      .toEqual([]);
  });

  it('and the balance pill specifically is a BUTTON, not a div', async () => {
    // Named on its own because it is the one that broke, and because the
    // general case above would go quiet again the moment somebody added
    // `cursor: pointer` to a div and called it done. A native button takes
    // the heuristic out of it entirely.
    const { default: ShopPage } = await import('../../pages/ShopPage');
    render(<MemoryRouter><ShopPage /></MemoryRouter>);
    const pill = document.querySelector('.shop-coins');
    expect(pill.tagName, 'the balance pill is not a native button again').toBe('BUTTON');
    expect(pill.getAttribute('type'), 'a button in a form defaults to submit').toBe('button');
  });

  it('and it carries cursor: pointer as well, which is the Safari heuristic', () => {
    // Belt and braces: `cursor: pointer` satisfies the same rule on its own,
    // costs nothing on a device with no cursor, and keeps working if the
    // element is ever changed back.
    expect(looksClickable('.shop-coins'),
      '.shop-coins no longer looks clickable to Safari').toBe(true);
  });

  it('THE OTHER TWO STEPS ARE NATIVE BUTTONS, which is why they never broke', () => {
    /**
     * Read out of the source rather than rendered: Roulette and Friends each
     * drag a whole screen's worth of mocking in, and what is being checked is
     * one structural fact about each.
     *
     * This is the control case for the one above. Steps one and two worked
     * perfectly on the same phone, and the reason is right here.
     */
    const roulette = readFileSync('src/pages/games/roulette/RouletteGame.jsx', 'utf8');
    expect(roulette, 'the dealer-voice control is no longer a button')
      .toMatch(/<button[^>]*\n?\s*className="roulette-voice-btn"/);

    const friends = readFileSync('src/pages/FriendsPage.jsx', 'utf8');
    expect(friends, 'the Friends sub-tabs are no longer buttons')
      .toMatch(/<button[\s\S]{0,400}friends-subtab-btn/);
  });
});
