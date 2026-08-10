/**
 * howToPlayScroll.test.js — the rules pages must be readable to the end.
 *
 * THE BUG THIS EXISTS FOR
 *
 * Craps, Roulette, Slots and Blackjack are fixed-viewport tables: the felt
 * fills the screen, the panels inside it do their own scrolling, and the page
 * itself must not move. Each of them said so with
 *
 *     .craps-scope.golf-container { height: 100dvh; overflow: hidden }
 *
 * which is correct for the table and wrong for everything else wearing that
 * scope — and the How to Play page wears it too, for the colours. So all four
 * rules pages were several screens of text inside a locked 100dvh box with
 * `overflow: hidden`. You could read the first screenful and physically not
 * reach the rest. Nothing throws, nothing looks broken in a screenshot, and
 * every test passed.
 *
 * The fix is to scope the lock to `.golf-game-screen`, which only the live
 * tables carry. These tests hold that line: a viewport lock may only be
 * written against the game screen, and a rules page may never be a game
 * screen.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const GAMES_DIR = 'src/pages/games';

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const allFiles = walk(GAMES_DIR);
const cssFiles = allFiles.filter(f => f.endsWith('.css'));
const rulesPages = allFiles.filter(f => /HowToPlay\.jsx$/.test(f));

/** Rule bodies keyed by selector, for every rule in a stylesheet. */
function rules(css) {
  const out = [];
  // Comments first — a selector mentioned inside one is prose, not CSS.
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    out.push({ selector: m[1].trim().replace(/\s+/g, ' '), body: m[2] });
  }
  return out;
}

describe('the rules pages can be scrolled', () => {
  it('finds the How to Play pages at all', () => {
    // A guard that guards nothing is worse than no guard: if the naming
    // convention changes, this whole file quietly stops checking anything.
    expect(rulesPages.length).toBeGreaterThanOrEqual(4);
    for (const game of ['craps', 'roulette', 'slots', 'blackjack']) {
      expect(rulesPages.some(f => f.includes(`/${game}/`)), `${game} rules page`).toBe(true);
    }
  });

  it('never locks the viewport on a plain .golf-container', () => {
    // .golf-container is worn by scrollable pages AND, with .golf-game-screen,
    // by the tables. Locking the former locks the rules pages with it.
    for (const file of cssFiles) {
      for (const { selector, body } of rules(fs.readFileSync(file, 'utf8'))) {
        if (!selector.includes('.golf-container')) continue;
        if (selector.includes('.golf-game-screen')) continue;
        expect(body, `${file} — ${selector} stops the page scrolling`)
          .not.toMatch(/overflow(-y)?\s*:\s*hidden/);
        expect(body, `${file} — ${selector} pins the page to the viewport`)
          .not.toMatch(/(^|[;\s])height\s*:\s*100dvh/);
      }
    }
  });

  it('keeps every rules page off the game-screen class', () => {
    // The other half of the same invariant: scoping the lock to
    // .golf-game-screen only helps while the rules pages don't wear it.
    for (const file of rulesPages) {
      const src = fs.readFileSync(file, 'utf8');
      expect(src, `${file} is rendering as a locked game screen`)
        .not.toContain('golf-game-screen');
    }
  });

  it('gives every rules page a scrolling container', () => {
    for (const file of rulesPages) {
      const src = fs.readFileSync(file, 'utf8');
      expect(src, `${file} has no golf-container to scroll`).toContain('golf-container');
    }
  });

  it('leaves the live tables locked, which is what they need', () => {
    // The lock is right for the felt — the panels inside scroll themselves.
    // Removing it entirely would fix the rules pages and break four tables.
    for (const [game, scope] of [['craps', 'craps'], ['roulette', 'roulette'],
      ['slots', 'slots'], ['blackjack', 'bj']]) {
      const css = fs.readFileSync(
        cssFiles.find(f => f.includes(`/${game}/`) && /\/[A-Z]/.test(f)), 'utf8');
      const lock = rules(css).find(r => r.selector === `.${scope}-scope.golf-game-screen`);
      expect(lock, `${game} lost its table viewport lock`).toBeTruthy();
      expect(lock.body).toMatch(/overflow\s*:\s*hidden/);
    }
  });
});
