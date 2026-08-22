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
 * THEN THE FIX OVERSHOT. The game screens were given a much narrower column
 * so their buttons stayed button-shaped, and on a big monitor that turned the
 * whole app into a strip down the middle — centred, and emptier than the
 * problem it replaced. Both mistakes are pinned below, because the width has
 * now been wrong in both directions and either would look like a tidy-up to
 * somebody who had not seen the other.
 *
 * WHAT HOLDS IT TOGETHER NOW is one width that fills a laptop, plus a rule
 * that turns card lists into grids on a wide viewport — so the room becomes
 * more cards per row rather than longer ones. All of it is max-widths and a
 * min-width media query, so below them nothing happens and the phone is
 * untouched.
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

/** Every .jsx/.js in the app, for checking that a styled class is rendered. */
function walkSource(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkSource(p, out);
    else if (/\.(jsx|js)$/.test(e.name) && !p.includes('__tests__')) out.push(p);
  }
  return out;
}

const cssFiles = walk('src');
const index = read('src/index.css');

/**
 * The stylesheet with its comments removed.
 *
 * Needed because the comments in index.css talk ABOUT the variables — the
 * sentence "--app-read is now the SAME as --app-max: every screen fills the
 * column" matches a naive /--app-max:\s*([^;]+)/ and parses as NaN, which is
 * how a test asserting the width is at least 1,280 passed a prose paragraph.
 */
const code = index.replace(/\/\*[\s\S]*?\*\//g, '');

/** One `@media (...) { ... }` block, ending at its own closing brace rather
 *  than running to the end of the file. */
function mediaBlock(source, header) {
  const start = source.indexOf(header);
  if (start < 0) return '';
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return source.slice(start);
}

const wideBlock = mediaBlock(code, '@media (min-width: 900px)');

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

  it('FILLS A LAPTOP — not full-bleed, and not a strip down the middle', () => {
    // Both mistakes, pinned. 100% is the original edge-to-edge layout where
    // nothing centred; a narrow game column was the overcorrection, which
    // centred everything into a strip with felt either side on a big
    // monitor and got reported as "parts of the app still look like this".
    const max = code.match(/--app-max:\s*([^;]+);/)?.[1]?.trim();
    const read_ = code.match(/--app-read:\s*([^;]+);/)?.[1]?.trim();
    expect(max, '--app-max is missing').toBeTruthy();
    expect(max, 'the app is full-bleed again — nothing will centre').not.toBe('100%');
    expect(Number.parseInt(max, 10), 'too narrow to fill a laptop').toBeGreaterThanOrEqual(1280);
    expect(read_, '--app-read is missing').toBeTruthy();
    expect(Number.parseInt(read_, 10), 'the game screens are a strip again')
      .toBeGreaterThanOrEqual(1280);
  });

  it('MAKES THE WIDTH INTO CONTENT, not just longer cards', () => {
    // Filling the width is not using it: a stack of cards stretched to
    // 1,440px is one card per row with half a screen of nothing after it.
    // At least one list has to become a grid on a wide viewport.
    expect(wideBlock, 'no list turns into a grid — a wide screen is just a stretched one')
      .toMatch(/grid-template-columns:\s*repeat\(auto-fit/);
  });

  it('BEATS THE GAME STYLESHEET IT IS OVERRIDING', () => {
    // Every game's CSS is imported by its component and lands after this
    // file in the bundle, so a bare `.tt-board` here loses to `.tt-board`
    // there on source order however specific the media query looks. The
    // first version of the grid rule did exactly that: present in the built
    // CSS, doing nothing at all. Each selector carries its screen class.
    const selectors = [...wideBlock.matchAll(/^\s{2}(\.[^{]+?)[,{]/gm)].map(m => m[1].trim());
    expect(selectors.length, 'the grid block has no selectors').toBeGreaterThan(0);
    for (const sel of selectors) {
      expect(sel.split(/\s+/).length,
        `${sel} is a bare class — the game stylesheet will win on source order`)
        .toBeGreaterThan(1);
    }
  });

  it('ONLY STYLES CLASSES THE APP ACTUALLY HAS', () => {
    // Written after inventing two: `.tt-finds-grid` and `.dg-lb-list`, both
    // of which looked plausible, neither of which exists. A rule for a class
    // nobody renders is dead CSS that reads like a working feature.
    const classes = new Set([...wideBlock.matchAll(/\.([a-z][a-z0-9-]+)/g)].map(m => m[1]));
    const haystack = [...cssFiles.filter(f => !f.endsWith('index.css')).map(read),
      ...walkSource('src').map(read)].join('\n');
    for (const cls of classes) {
      expect(haystack, `.${cls} is styled for desktop but nothing renders it`)
        .toContain(cls);
    }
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
