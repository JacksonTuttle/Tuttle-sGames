/**
 * desktopLayout.test.js — the app is a centred column on a desktop, and stays
 * one when the next game is added.
 *
 * WHAT WENT WRONG. Every screen was written phone-first and nothing capped its
 * width, so on a 1,440px monitor the app was a phone layout stretched
 * sideways: a "Play Round 1" button a metre wide with its label marooned in
 * the middle, player names against the left edge of the window and their
 * scores against the right, and no page centred on anything.
 *
 * WHAT HOLDS IT TOGETHER NOW is two widths in index.css — the app column
 * (#root) and a readable column for the screens that are a single vertical
 * stack. Both are max-widths, so below them nothing happens at all and the
 * phone layout is untouched.
 *
 * WHY THIS TEST EXISTS RATHER THAN A SCREENSHOT. jsdom has no layout engine,
 * so nothing in this suite can measure a rendered width — the actual widths
 * were checked in a headless browser at 1,440px and 390px. What CAN be held
 * here is the thing that will really rot: a new game shipping with a screen
 * root that nobody remembered to cap, which is invisible on the phone it was
 * built on and only wrong on a monitor.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const read = (p) => fs.readFileSync(p, 'utf8');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.css')) out.push(p);
  }
  return out;
}

const cssFiles = walk('src');
const index = read('src/index.css');

/** The rule in index.css that caps the single-column screens. */
const capBlock = index.slice(index.indexOf('.dg-screen,'), index.indexOf('var(--app-read)') + 40);

/**
 * Screen roots that are deliberately NOT in the shared cap, each with the
 * reason it does not need one. A new entry here is a decision; a new screen
 * that is in NEITHER list fails the test below.
 */
const EXEMPT = {
  // Not a screen — a countdown panel inside Word Hunt's play area, which is
  // itself inside .dg-screen and already capped by it.
  '.wh-countdown-screen': 'a panel inside an already-capped screen',
};

describe('the app column', () => {
  it('CAPS AND CENTRES #root', () => {
    // The rule on its own line — NOT the `html, body, #root` reset above it,
    // which is what this matched first and read as an uncapped root.
    const at = index.indexOf('\n#root {');
    expect(at, 'no #root rule of its own').toBeGreaterThan(-1);
    const root = index.slice(at, at + 200);
    expect(root, '#root is not capped to the app column').toMatch(/max-width:\s*var\(--app-max\)/);
    expect(root, '#root is not centred').toMatch(/margin-inline:\s*auto/);
  });

  it('has a real width to cap to, not the old full-bleed 100%', () => {
    const max = index.match(/--app-max:\s*([^;]+);/)?.[1]?.trim();
    const read_ = index.match(/--app-read:\s*([^;]+);/)?.[1]?.trim();
    expect(max, '--app-max is missing').toBeTruthy();
    expect(max, 'the app is full-bleed again — nothing will centre').not.toBe('100%');
    expect(Number.parseInt(max, 10)).toBeGreaterThan(600);
    expect(read_, '--app-read is missing').toBeTruthy();
    expect(Number.parseInt(read_, 10), 'the readable column is wider than the app column')
      .toBeLessThan(Number.parseInt(max, 10));
  });

  it('LEAVES THE PHONE ALONE — every layout width is a max, never a fixed one', () => {
    // The whole reason this change was safe to make in one go. A max-width
    // that is never reached does nothing, so a phone renders exactly as it
    // did. A `width:` here instead would shrink the app on a phone.
    for (const decl of [...index.matchAll(/--app-(max|read):[^;]+;/g)].map(m => m[0])) {
      expect(decl).toMatch(/px|%/);
    }
    expect(capBlock, 'a screen is being given a fixed width rather than a cap')
      .not.toMatch(/[^-]width:\s*\d/);
  });

  it('CAPS EVERY SCREEN ROOT IN THE APP, or names why not', () => {
    // The drift guard. Add a game with a `.xx-screen` root and this fails
    // until somebody decides what it should do on a desktop — which is not a
    // thing anyone notices while building it on a phone.
    const found = new Set();
    for (const f of cssFiles) {
      for (const m of read(f).matchAll(/\.[a-z0-9-]*-screen\b/g)) found.add(m[0]);
    }
    expect(found.size, 'no screen roots found — the scan is broken').toBeGreaterThan(3);
    for (const cls of found) {
      if (EXEMPT[cls]) continue;
      expect(capBlock, `${cls} has no desktop width — it will stretch across a monitor`)
        .toContain(cls);
    }
  });

  it('keeps the grid pages on the WIDE column, not the readable one', () => {
    // Games, Shop and Friends are auto-fit grids: the extra width is supposed
    // to become more columns. Capping them to the readable column would undo
    // the only reason to have a wide one.
    const home = read('src/pages/css/HomePage.css');
    expect(home).toMatch(/\.home-container[^}]*max-width:\s*var\(--app-max\)/s);
    expect(capBlock, 'the grid pages were pulled into the narrow column')
      .not.toContain('.home-container');
  });
});
