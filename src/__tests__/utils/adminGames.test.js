/**
 * adminGames.test.js — every game the app gates has a switch to gate it with.
 *
 * ── WHAT WENT WRONG ─────────────────────────────────────────────────────────
 *
 * Turtle Warfare shipped fully gated and completely unswitchable. Its route
 * sat behind a GameGate, the Games page read its status and hid the card,
 * DEFAULT_STATUS started it at 'test-admin' — and the list of rows in the
 * admin's Settings panel, which is hand-maintained, never got a line for it.
 * So the game was held at whatever appConfig happened to say, with no way in
 * the app to change it, and nothing anywhere reported the gap.
 *
 * A GATE WITH NO SWITCH IS WORSE THAN NO GATE. A game with no gate is at least
 * visible to everybody; a game gated at 'test-admin' with no row is one nobody
 * but the admin can see and the admin cannot turn on. It fails silently, in
 * the direction of nobody ever playing it.
 *
 * ── WHY THIS IS A TEST AND NOT A CODE CHANGE ────────────────────────────────
 *
 * The list could be DERIVED from the routes instead of checked against them,
 * and that was the first idea. It is the wrong one: the routes live in JSX and
 * the labels are the admin's own — "Golf (Cards)" and "Golf (Daily + Weekly)"
 * are two different games that gameLabel calls the same thing, and the person
 * deciding which to disable is the one person who has to tell them apart. So
 * the list stays written down, and this makes sure it stays complete.
 *
 * Reading source text is crude and it is the only thing that works here: the
 * fact being checked is that a ROUTE in one file and a ROW in another agree,
 * and neither is importable without dragging in a router and Firestore.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { ADMIN_GAMES, ADMIN_GAME_KEYS, GAME_STATUSES } from '../../utils/social/admin';

const read = (p) => fs.readFileSync(p, 'utf8');

/** Every game a route is gated on. */
const gatedRoutes = () => [...read('src/App.jsx')
  .matchAll(/<GameGate\s+game="([A-Za-z]+)"/g)].map(m => m[1]);

/** Every game the Games page hides a card for. */
const gatedCards = () => [...read('src/pages/GamesPage.jsx')
  .matchAll(/statusFor\(gameStatus,\s*"([A-Za-z]+)"\)/g)].map(m => m[1]);

describe('the admin can switch every game the app gates', () => {
  it('HAS A ROW FOR EVERY GATED ROUTE', () => {
    // The one that would have caught Turtle Warfare.
    const routes = gatedRoutes();
    expect(routes.length, 'no gated routes found at all — the scan is broken')
      .toBeGreaterThan(5);
    const missing = [...new Set(routes)].filter(g => !ADMIN_GAME_KEYS.includes(g));
    expect(missing, `gated with no way to switch them on: ${missing.join(', ')}`).toEqual([]);
  });

  it('HAS A ROW FOR EVERY CARD THE GAMES PAGE HIDES', () => {
    const cards = gatedCards();
    expect(cards.length, 'no gated cards found at all — the scan is broken')
      .toBeGreaterThan(5);
    const missing = [...new Set(cards)].filter(g => !ADMIN_GAME_KEYS.includes(g));
    expect(missing, `hidden with no way to show them: ${missing.join(', ')}`).toEqual([]);
  });

  it('has no row for a game nothing gates', () => {
    // The other direction, and it matters less but it is still a lie: a switch
    // that changes nothing is worse than no switch, because it looks like it
    // worked.
    const gated = new Set([...gatedRoutes(), ...gatedCards()]);
    const dead = ADMIN_GAME_KEYS.filter(g => !gated.has(g));
    expect(dead, `these have a switch that gates nothing: ${dead.join(', ')}`).toEqual([]);
  });

  it('names every one of them, and names them only once', () => {
    // A row with no label is a row of four buttons and no way to know what
    // they turn off.
    const unnamed = ADMIN_GAMES.filter(g => !g.label || !g.key);
    expect(unnamed, 'a toggle row has no name on it').toEqual([]);
    expect(new Set(ADMIN_GAME_KEYS).size, 'a game is listed twice')
      .toBe(ADMIN_GAME_KEYS.length);
    expect(new Set(ADMIN_GAMES.map(g => g.label)).size, 'two games share a label')
      .toBe(ADMIN_GAMES.length);
  });

  it('OFFERS ALL FOUR STATES ON EVERY ROW', () => {
    // Enabled, test for everybody, test for the admin only, and off. The
    // screen renders GAME_STATUSES per row, so this is really a check that
    // nothing has quietly shortened that list.
    expect(GAME_STATUSES).toEqual(['enabled', 'test-all', 'test-admin', 'disabled']);
    const settings = read('src/pages/SettingsPage.jsx');
    expect(settings, 'the panel no longer builds its rows from the shared list')
      .toMatch(/ADMIN_GAMES\.map/);
    expect(settings, 'the buttons no longer come from GAME_STATUSES')
      .toMatch(/GAME_STATUSES\.map/);
    // And every state has a word on the button.
    for (const status of GAME_STATUSES) {
      expect(settings, `${status} has no label on its button`)
        .toMatch(new RegExp(`["']?${status}["']?\\s*:`));
    }
  });

  it('KEEPS A NEW GAME OFF UNTIL IT IS SWITCHED ON', () => {
    // The default has to be restrictive, or a game half-built on main is a
    // game everybody can find. Warfare was right about this and wrong about
    // the switch; both halves are needed.
    const admin = read('src/utils/social/admin.js');
    const defaults = /const DEFAULT_STATUS = \{([^}]*)\}/.exec(admin);
    expect(defaults, 'DEFAULT_STATUS is gone or was renamed').toBeTruthy();
    const loose = [...defaults[1].matchAll(/(\w+):\s*'([\w-]+)'/g)]
      .filter(([, , v]) => v === 'enabled' || v === 'test-all');
    expect(loose.map(m => m[1]), 'these are on by default before anybody said so')
      .toEqual([]);
  });
});
