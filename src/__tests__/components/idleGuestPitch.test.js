/**
 * idleGuestPitch.test.js — the turtle games sell themselves in their own
 * words, and the casino's rules are readable by a guest.
 *
 * From the stranger walk-through: "Open the Hatchery" and Turtle Warfare
 * both opened the DAILIES' pitch - "Daily Golf, the Weekly course, Daily
 * Time Trial and Word Hunt's daily board" - none of which is a turtle. And
 * every casino "How to Play" was locked, so a guest could not read how
 * blackjack pays before deciding on an account, which is the pitch working.
 * Both are wiring, so both are pinned to the source: the two idle buttons
 * and the two idle routes ask for `idle`, and the four rules routes sit
 * outside the casino gate while the four tables stay inside it.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

const games = fs.readFileSync('src/pages/GamesPage.jsx', 'utf8');
const app = fs.readFileSync('src/App.jsx', 'utf8');

describe('the idle games', () => {
  it('ASK FOR THE IDLE PITCH on the Games page, not the dailies\'', () => {
    expect(games).toMatch(/btnCls\("idle"\)\} onClick=\{go\("\/turtle", "idle"\)\}/);
    expect(games).toMatch(/btnCls\("idle"\)\} onClick=\{go\("\/warfare", "idle"\)\}/);
    expect(games).not.toMatch(/go\("\/(turtle|warfare)", "daily"\)/);
  });

  it('sit behind their own gate in the route tree', () => {
    const idle = app.indexOf('<Route element={<GuestGate need="idle" />}>');
    expect(idle, 'no idle gate').toBeGreaterThan(0);
    const daily = app.indexOf('<Route element={<GuestGate need="daily" />}>');
    const dailyGate = app.slice(daily, idle);
    expect(dailyGate, '/turtle is still inside the daily gate').not.toContain('path="/turtle"');
    expect(dailyGate, '/warfare is still inside the daily gate').not.toContain('path="/warfare"');
    const rest = app.slice(idle);
    expect(rest).toContain('path="/turtle"');
    expect(rest).toContain('path="/warfare"');
  });
});

describe('the casino rules', () => {
  const gate = app.indexOf('<Route element={<GuestGate need="casino" />}>');
  // The gate's own closing tag: the first `</Route>` at the gate's indent.
  const close = app.indexOf('\n          </Route>', gate);
  const inside = app.slice(gate, close);

  it('ARE OUTSIDE THE CASINO GATE, while the tables stay inside it', () => {
    for (const g of ['blackjack', 'craps', 'roulette', 'slots']) {
      expect(inside, `${g} rules are still locked to guests`).not.toContain(`path="/${g}/how-to-play"`);
      expect(inside, `${g} table is no longer behind the gate`).toContain(`path="/${g}/table"`);
      expect(app).toContain(`path="/${g}/how-to-play"`);
    }
  });

  it('are plain buttons on the Games page - no lock, no pitch', () => {
    for (const g of ['blackjack', 'craps', 'roulette', 'slots']) {
      expect(games).toMatch(new RegExp(`className="game-btn" onClick=\\{\\(\\) => navigate\\("/${g}/how-to-play"\\)\\}`));
    }
  });
});
