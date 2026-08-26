/**
 * sharedCssLoaded.test.js — every screen loads the CSS it draws itself with.
 *
 * ── REPORTED TWICE, A DAY APART, AS THE SAME SCREEN LOOKING WRONG ───────────
 *
 * "the friends section is all weird", with a screenshot of friend rows stacked
 * vertically, profile photos at full screen width, and Cancel as a bare white
 * pill. Then, after that was fixed: "it is better. But it is now being like cut
 * off" — the page flush against the left edge with no gutter, the Requests tab
 * clipped, and every stat value running off the right.
 *
 * One mistake, two stylesheets. FriendsPage renders .golf-btn and
 * .golf-player-item, which live in Golf.css, and .settings-content and
 * .settings-title, which live in SettingsPage.css. It imported neither.
 *
 * That was harmless for as long as the app was ONE CSS bundle: something else
 * always imported those files, so the rules were on the page regardless. When
 * the bundle was split, a route began shipping only the CSS reachable through
 * its own module graph — and every borrowed class became a class with no rules.
 * Forty-four of them, across Friends, Add Friend, My Stats, the Shop's loot-box
 * opener, the invite button in every lobby, and the Tycoon and Warfare headers.
 *
 * ── WHY THIS IS THE ONLY THING THAT CAN SEE IT ──────────────────────────────
 *
 * The suite is blind to it: jsdom loads no stylesheets, so all six thousand
 * tests passed through both reports. The screenshot harness is blind to it too,
 * and worse — it has its own entry and imports every scene eagerly, so its
 * bundle always holds every stylesheet. It photographs a broken build as
 * perfect. That was checked, not assumed: shooting Friends with the fix
 * deliberately removed produced a byte-identical picture.
 *
 * So the check has to model the thing that actually broke, which is the
 * chunking. scripts/css-audit.mjs walks each route's module graph, collects the
 * stylesheets in it, and compares that against the classes the route renders.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { unstyledClasses, GLOBAL_CSS } from '../../scripts/css-audit.mjs';

const ENTRY = 'src/main.jsx';

describe('every route loads the CSS for what it renders', () => {
  const { routes, problems } = unstyledClasses();

  it('walked the routes at all — auditing nothing passes everything', () => {
    // The failure this whole file is about is a check that quietly measures
    // nothing, so the first thing asserted is that it measured something.
    expect(routes.length, 'no routes found — App.jsx lazy imports moved?')
      .toBeGreaterThan(30);
  });

  it('RENDERS NO CLASS WHOSE STYLESHEET THE ROUTE NEVER LOADS', () => {
    const byClass = new Map();
    for (const p of problems) {
      const k = `.${p.cls} (in ${p.definedIn.join(', ')})`;
      if (!byClass.has(k)) byClass.set(k, new Set());
      byClass.get(k).add(p.route);
    }
    const lines = [...byClass].map(([cls, where]) =>
      `  ${cls}\n      rendered by: ${[...where].slice(0, 3).join(', ')}`);
    expect(lines,
      'these classes have no rules on the routes that render them, so those '
      + 'screens come up unstyled:\n' + lines.join('\n')
      + '\n\nThe component must import the stylesheet it borrows from. It used '
      + 'to work only because the whole app was one CSS bundle.')
      .toEqual([]);
  });
});

describe('the always-loaded stylesheets stay always-loaded', () => {
  it('the entry imports Golf.css, which holds the shared button and list row', () => {
    expect(fs.readFileSync(ENTRY, 'utf8'),
      `${ENTRY} no longer imports Golf.css — see the note there.`)
      .toMatch(/import\s+['"]\.\/pages\/games\/golf\/css\/Golf\.css['"]/);
  });

  it('AND IMPORTS IT AFTER index.css, because both set .golf-container', () => {
    // Same selector, same specificity, different max-width — the app column in
    // index.css, 480px in Golf.css — so whichever lands last wins, and Golf.css
    // has always landed second. Making it global the other obvious way, with an
    // @import at the top of index.css, puts it FIRST and silently resizes every
    // golf screen on a desktop: a phone fixed by breaking a laptop.
    const entry = fs.readFileSync(ENTRY, 'utf8');
    const indexAt = entry.indexOf("'./index.css'");
    const golfAt = entry.indexOf("'./pages/games/golf/css/Golf.css'");
    expect(indexAt, 'index.css is not imported by the entry at all').toBeGreaterThan(-1);
    expect(golfAt, 'Golf.css is not imported by the entry at all').toBeGreaterThan(-1);
    expect(golfAt, 'Golf.css is imported BEFORE index.css, which flips the cascade')
      .toBeGreaterThan(indexAt);
  });

  it('and index.css does not @import it, which would put it first', () => {
    expect(fs.readFileSync('src/index.css', 'utf8')).not.toContain('Golf.css');
  });

  it('the audit and the entry agree on what is global', () => {
    // If someone makes another stylesheet global by importing it in main.jsx
    // and does not tell the audit, the audit starts reporting classes that are
    // in fact fine — and a check that cries wolf gets deleted.
    const entry = fs.readFileSync(ENTRY, 'utf8');
    const imported = [...entry.matchAll(/import\s+['"](\.[^'"]*\.css)['"]/g)]
      .map(m => 'src/' + m[1].replace(/^\.\//, ''));
    expect(imported.sort()).toEqual([...GLOBAL_CSS].sort());
  });
});
