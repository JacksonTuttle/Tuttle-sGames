/**
 * sharedCssLoaded.test.js — the screens that borrow golf's CSS actually get it.
 *
 * ── THE BUG THIS EXISTS TO MAKE IMPOSSIBLE ──────────────────────────────────
 *
 * Reported as "the friends section is all weird", with a screenshot of friend
 * rows stacked vertically instead of laid out, profile photos at full screen
 * width instead of small circles, Cancel rendered as a bare white pill, and the
 * page title overlapping the phone's status bar.
 *
 * None of it was a layout change. It was CSS that never loaded.
 *
 * .golf-btn, .golf-player-item, .golf-modal, .golf-info, .golf-error and
 * .golf-input are not about golf. They are the app's button, list row, modal,
 * notice, error and text field, and about thirty screens with nothing to do
 * with golf use them. They live in Golf.css because golf was written first.
 *
 * Every GAME screen imports Golf.css directly. The non-game screens never did —
 * and never needed to, while the whole app was one CSS bundle that included it.
 * Splitting the bundle put Golf.css in a lazily-loaded route chunk, and from
 * that moment Friends, Add Friend, My Stats, the Shop and the marketplace
 * rendered with no rules at all for those classes.
 *
 * ── WHY IT SURVIVED A RELEASE ───────────────────────────────────────────────
 *
 * Opening any card or casino game pulls the chunk in, and it then styles every
 * screen for the rest of the session. So it looked perfect to anyone who
 * played something first, and broken only to somebody who opened the app and
 * went straight to Friends. Nothing in the suite could see it, because jsdom
 * loads no stylesheets and a screenshot of a game would always look right.
 *
 * That is the shape worth guarding: not "does this render" but "would the rules
 * for what it renders have arrived at all".
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const GOLF_CSS = 'src/pages/games/golf/css/Golf.css';
const ENTRY = 'src/main.jsx';

/** Every .jsx under src, minus the tests. */
function jsxFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== '__tests__') jsxFiles(p, out); }
    else if (entry.name.endsWith('.jsx')) out.push(p);
  }
  return out;
}

/** Class names a file puts in a className, template literals included. */
function classesUsed(src) {
  const found = new Set();
  for (const m of src.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{"([^"]*)"\})/g)) {
    const text = m[1] || m[2] || m[3] || '';
    // Strip ${...} interpolations before splitting — the literal words around
    // them are still real class names and worth checking.
    //
    // A token left ending in "-" is the STUB of an interpolated name, not a
    // class: `golf-difficulty-${d}` becomes "golf-difficulty-", and the real
    // classes are golf-difficulty-easy and friends. Those cannot be resolved by
    // reading the source, so they are skipped rather than reported as missing —
    // which is what the first run of this test did.
    for (const c of text.replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) {
      if (c.startsWith('golf-') && !c.endsWith('-')) found.add(c);
    }
  }
  return found;
}

/** Class names a stylesheet defines. */
function classesDefined(cssPath) {
  const css = fs.readFileSync(cssPath, 'utf8');
  return new Set([...css.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map(m => m[1]));
}

describe('the shared UI primitives reach the screens that use them', () => {
  const golfDefines = classesDefined(GOLF_CSS);

  it('reads the stylesheet at all — an empty set makes everything below vacuous', () => {
    expect(golfDefines.has('golf-btn')).toBe(true);
    expect(golfDefines.has('golf-player-item')).toBe(true);
  });

  it('LOADS GOLF.CSS FOR EVERY SCREEN, not just the ones that ask', () => {
    const entry = fs.readFileSync(ENTRY, 'utf8');
    expect(entry,
      `${ENTRY} no longer imports Golf.css. Every non-game screen that uses a `
      + 'golf- class — Friends, the Shop, My Stats, the confirm modal — goes '
      + 'unstyled until something else happens to pull that chunk in.')
      .toMatch(/import\s+['"]\.\/pages\/games\/golf\/css\/Golf\.css['"]/);
  });

  it('LOADS IT AFTER index.css, because both set .golf-container', () => {
    // Same selector, same specificity, different max-width — the app column in
    // index.css, 480px in Golf.css — so whichever lands last wins. Golf.css has
    // always landed second. Importing it first would fix a phone by silently
    // resizing every golf screen on a desktop.
    const entry = fs.readFileSync(ENTRY, 'utf8');
    const indexAt = entry.indexOf("'./index.css'");
    const golfAt = entry.indexOf("'./pages/games/golf/css/Golf.css'");
    expect(indexAt, 'index.css is not imported by the entry at all').toBeGreaterThan(-1);
    expect(golfAt, 'Golf.css is not imported by the entry at all').toBeGreaterThan(-1);
    expect(golfAt, 'Golf.css is imported BEFORE index.css, which flips the cascade')
      .toBeGreaterThan(indexAt);
  });

  it('and index.css does not @import it, which would put it first', () => {
    // The other way to make it global, and the wrong one, for the same reason.
    expect(fs.readFileSync('src/index.css', 'utf8')).not.toContain('Golf.css');
  });

  it('KNOWS OF NO golf- CLASS THAT NOTHING DEFINES', () => {
    // The mirror image: a screen reaching for a shared primitive that does not
    // exist looks identical on a phone to one whose stylesheet never loaded.
    const missing = [];
    for (const f of jsxFiles('src')) {
      for (const c of classesUsed(fs.readFileSync(f, 'utf8'))) {
        if (!golfDefines.has(c)) missing.push(`${f} — .${c}`);
      }
    }
    // Some screens define their own golf-prefixed classes in their own
    // stylesheet, so anything not in Golf.css must be defined SOMEWHERE.
    const everyCss = [];
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.css')) everyCss.push(p);
      }
    };
    walk('src');
    const anywhere = new Set(everyCss.flatMap(p => [...classesDefined(p)]));
    const orphans = missing.filter(m => !anywhere.has(m.split('.').pop()));
    expect(orphans,
      'these screens use a golf- class that no stylesheet in the repo defines')
      .toEqual([]);
  });
});
