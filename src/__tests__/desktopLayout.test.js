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

/**
 * ── THE THIRD MISTAKE, AND THE ONE THIS FILE DID NOT CATCH ──────────────────
 *
 * The two above are about the app being too wide and then too narrow. The
 * third is about it being BOTH AT ONCE, which is what was reported:
 *
 *   "Multiple points in the app it changes the size of the width. The friends
 *    dm takes up the whole space, while the main page is only some of it in
 *    the middle and the setting is like tiny. There are many many points of
 *    this throughout the app."
 *
 * Measured at 1,440px with scripts/desktop-widths.mjs, the app had SIX
 * different content widths across seventeen screens: 520, 720, 760, 1400,
 * 1408 and 1440. Settings sat in a 760px column, Friends — the same screen,
 * one tab over — filled 1,400px, and a DM filled the entire window.
 *
 * Every test above passed the whole time, because each asked "is this screen
 * capped" and every screen was. What none of them asked is whether the caps
 * AGREE with each other.
 *
 * The rules below are the system that replaced it: the page is always the
 * same size, and content that should not stretch becomes columns rather than
 * making the page small. They are checked as source, because the widths
 * themselves need a browser — `node scripts/desktop-widths.mjs` is what
 * actually measures them, and it is what found this.
 */
describe('the caps agree with each other', () => {
  const settings = read('src/pages/css/SettingsPage.css');
  const settingsCode = settings.replace(/\/\*[\s\S]*?\*\//g, '');

  it('DEFINES THE MEASURES IN ONE PLACE', () => {
    // Six widths existed because six stylesheets each invented one. A screen
    // that wants a short measure now asks for the same token as every other.
    for (const token of ['--measure-rows', '--measure-prose', '--measure-chat']) {
      expect(code, `${token} is not defined in index.css`).toMatch(
        new RegExp(`${token}\\s*:\\s*\\S`));
    }
  });

  it('DOES NOT CAP THE SETTINGS PAGE ITSELF ANY MORE', () => {
    /**
     * The specific rule that made Settings "tiny": a 760px cap on the whole
     * CONTAINER, which shrank the page rather than the rows. Its replacement
     * caps `.settings-content` — the rows — and lets the container fill the
     * shell like every other screen.
     *
     * Written as "the container is not capped" rather than "the content is",
     * because the failure mode is somebody reaching for the container again.
     */
    const containerCap = /\.settings-container\s*\{[^}]*max-width/.test(settingsCode);
    expect(containerCap,
      'the whole settings page is capped again — that is what made it "tiny"')
      .toBe(false);
    expect(settingsCode, 'the rows lost their measure').toMatch(
      /\.settings-content\s*\{[^}]*max-width:\s*var\(--measure-rows\)/);
  });

  it('TURNS THE ROOM INTO COLUMNS rather than a narrower page', () => {
    expect(settingsCode, 'the settings rows never become columns on a wide screen')
      .toMatch(/columns:\s*2/);
  });

  it('BALANCES THOSE COLUMNS instead of lining them up in rows', () => {
    /**
     * This was `display: grid; grid-template-columns: 1fr 1fr`, which is two
     * columns and is still wrong, because a grid places children into ROWS and
     * every row is as tall as its tallest cell.
     *
     * An ordinary player's Settings has three sections — Account, Gameplay,
     * About. Row one is [Account | Gameplay]; row two is [About | nothing]; and
     * the page renders as a full left column beside a lone Sound toggle with
     * six hundred pixels of felt under it. Screenshotted at 1440px, which is
     * the only way any of this is visible: jsdom has no layout engine and the
     * unit suite was green through the whole of it.
     *
     * Not an edge case, and not only Settings — My Stats shares the rule, and
     * there the row height stretched "Compare with a friend" into a metre-wide
     * button 165px tall.
     *
     * So the assertion is the ABSENCE of the grid as much as the presence of
     * the columns. Leaving `display: grid` in place beside `columns: 2` would
     * keep the old behaviour exactly — grid wins, and multi-column does not
     * apply to a grid container — while the test above went on passing.
     */
    const wide = settingsCode.slice(settingsCode.indexOf('@media (min-width: 1120px)'));
    const rule = wide.slice(0, wide.indexOf('}'));
    expect(rule, 'the settings columns are a grid again, so an odd number of '
      + 'sections leaves a hole and a short section stretches to its row')
      .not.toMatch(/display:\s*grid/);
    expect(wide, 'nothing keeps a section whole, so a column boundary can land '
      + 'between the Gameplay label and its toggle')
      .toMatch(/break-inside:\s*avoid/);
    // `grid-column: 1 / -1` is inert outside a grid, so the page-level blocks
    // would quietly stop spanning and the danger section would sit in one
    // column with the felt beside it.
    expect(wide, 'the page-level blocks still span with a grid property that '
      + 'does nothing in a multi-column layout')
      .toMatch(/column-span:\s*all/);
    expect(wide, 'a grid-only spanning rule was left behind')
      .not.toMatch(/grid-column:\s*1\s*\/\s*-1/);
  });

  it('CAPS A CONVERSATION — the DM that filled the window', () => {
    const dm = read('src/components/DMChatView.css').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(dm, 'the DM thread is uncapped again and fills the whole monitor')
      .toMatch(/max-width:\s*var\(--measure-chat\)/);
  });

  it('CAPS A NOTICE, which is a sentence and not a banner', () => {
    const golf = read('src/pages/games/golf/css/Golf.css').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(golf, "the Friends tab's one-line empty state stretches again")
      .toMatch(/\.golf-info\s*\{[^}]*max-width:\s*var\(--measure-rows\)/);
  });

  it('and LEAVES THE TURTLE BOARD ALONE, which wants the width', () => {
    /**
     * The exclusion that makes the daily-game cap safe. Tycoon and Warfare
     * render .dg-scroll too, and index.css deliberately turns .tt-board into a
     * multi-column grid at 900px so it can USE a wide screen. Capping them at
     * a reading measure would undo that — and they are reachable only through
     * the same selector, so the guard is a :not() rather than a list of names.
     *
     * ── THE BOARD, AND ONLY THE BOARD ───────────────────────────────────────
     *
     * That exemption was originally the whole screen, and it was too broad by
     * everything except one grid: the hatchery form, the satchel bar, both rows
     * of tabs and "Found your base" all ran to the full 1,408px shell, which is
     * the exact complaint the cap above exists to answer. So Tycoon and Warfare
     * now get their own pair of rules — a wide column so the board still deals
     * three cards across, and the reading measure for everything in it that is
     * not the board.
     *
     * The second half is asserted as `> *:not(.tt-board)` ON PURPOSE, because
     * the alternative shape is the bug. A list of the classes that should be
     * narrow (.tt-panel, .tt-tabs, .tt-halves…) goes stale the first time a
     * screen grows a new block and nothing fails; naming the ONE thing that
     * should stay wide cannot.
     */
    const daily = read('src/pages/games/dailyGolf/css/DailyGolf.css')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    expect(daily, 'the daily-game menus are uncapped again')
      .toMatch(/\.dg-scroll/);
    expect(daily, 'the daily-game cap no longer skips Tycoon and Warfare')
      .toMatch(/\.dg-screen:not\(\.tt-screen\)\s+\.dg-scroll/);
    expect(daily, 'the turtle screens are uncapped again, so their forms stretch')
      .toMatch(/\.tt-screen\s+\.dg-scroll\s*\{/);
    expect(daily, 'the turtle cap now swallows the quest board, which wants the room')
      .toMatch(/\.tt-screen\s+\.dg-scroll\s*>\s*\*:not\(\.tt-board\)/);
  });

  it('gives every centred flex item an explicit width', () => {
    /**
     * The trap that bit twice, in two stylesheets, with identical symptoms.
     * `.settings-content` and `.dg-scroll` are both flex items, so they are
     * stretched by default — and `margin-inline: auto` on a stretched item
     * makes the auto margins consume the free space and the item collapse to
     * its CONTENT width. Each screen then sized itself to its own longest row:
     * 385, 438, 577, 792, 1045, 1256. Different numbers, same bug, and it
     * looks exactly like the problem being fixed.
     */
    for (const [file, sel] of [
      ['src/pages/css/SettingsPage.css', '.settings-content'],
      ['src/pages/games/dailyGolf/css/DailyGolf.css', '.dg-scroll'],
    ]) {
      const src = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
      const rules = [...src.matchAll(/\{([^}]*margin-inline:\s*auto[^}]*)\}/g)]
        .map(m => m[1]);
      expect(rules.length, `${sel} no longer centres itself in ${file}`)
        .toBeGreaterThan(0);
      for (const body of rules) {
        expect(body, `a centred flex item in ${file} has no explicit width, `
          + 'so it will collapse to its content')
          .toMatch(/width:\s*100%/);
      }
    }
  });
});
