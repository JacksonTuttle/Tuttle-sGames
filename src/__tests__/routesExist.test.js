/**
 * routesExist.test.js — every navigate() goes somewhere.
 *
 * ── THE BUG THIS IS FOR ─────────────────────────────────────────────────────
 *
 * The Word Hunt friends screen shipped with `navigate('/games')` on its back
 * button. There is no /games route — the games menu is a tab on /home, and
 * every other game screen in the app navigates to /home. So Back rendered a
 * blank page, reported as "MAJOR ISSUE: WHEN YOU CLICK BACK ON PLAY WITH
 * FRIENDS ON WORD HUNT IT GOES BLANK".
 *
 * ── WHY NOTHING CAUGHT IT ───────────────────────────────────────────────────
 *
 * The suite mounts screens but does not press their back buttons. browser-check
 * renders every screen at 390px and asks whether anything overflows — it never
 * clicks Back either, and a blank page overflows nothing. phone-diff compares
 * screens it can reach, and this one is reached by a click it does not make.
 * Lint has no idea what a route is. Four gates, none of them looking.
 *
 * A dead route is a typo with a blank screen at the end of it, and typos are
 * exactly what a cheap source-level check is good at. This reads the routes out
 * of App.jsx and every navigate() literal out of the app, and insists the
 * second set is covered by the first.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const SRC = 'src';

/** Every `path="…"` declared in App.jsx, which is where routing lives. */
function declaredRoutes() {
  const app = fs.readFileSync(path.join(SRC, 'App.jsx'), 'utf8');
  return [...app.matchAll(/<Route\s+path="([^"]+)"/g)].map(m => m[1]);
}

function jsxFiles(dir = SRC, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== '__tests__') jsxFiles(p, out); }
    else if (/\.jsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

/**
 * Does a literal path match a declared route?
 *
 * Routes carry params (/grand-prix/race/:roomId) and the odd wildcard, so the
 * comparison is segment by segment with a param matching anything. Anything
 * built by template literal is skipped — this only reads plain strings, which
 * is where a typo hides.
 */
function matches(route, target) {
  if (route === '*') return true;
  const r = route.split('/').filter(Boolean);
  const t = target.split('/').filter(Boolean);
  if (r.length !== t.length) return false;
  return r.every((seg, i) => seg.startsWith(':') || seg === t[i]);
}

describe('every navigate() lands on a real route', () => {
  it('has no dead destinations anywhere in the app', () => {
    const routes = declaredRoutes();
    expect(routes.length, 'no routes were found in App.jsx at all').toBeGreaterThan(10);

    const dead = [];
    for (const file of jsxFiles()) {
      const src = fs.readFileSync(file, 'utf8');
      // Plain string literals only. A template literal is usually a room code
      // being interpolated, and its shape is covered by the route's own param.
      for (const m of src.matchAll(/navigate\(\s*'(\/[^']*)'/g)) {
        const target = m[1].split('?')[0].split('#')[0];
        if (!routes.some(r => matches(r, target))) dead.push(`${file} → ${target}`);
      }
    }
    expect(dead, 'these navigate() calls render a blank page').toEqual([]);
  });

  it('knows a real route from a near miss', () => {
    // The matcher is the whole test; if it said yes to everything the case
    // above would pass forever. /games is the actual typo that caused this.
    const routes = ['/home', '/word-hunt', '/grand-prix/race/:roomId'];
    expect(routes.some(r => matches(r, '/home'))).toBe(true);
    expect(routes.some(r => matches(r, '/grand-prix/race/ABC123'))).toBe(true);
    expect(routes.some(r => matches(r, '/games')), '/games is not a route').toBe(false);
    expect(routes.some(r => matches(r, '/word-hunt/friends')),
      'a deeper path matched a shallower route').toBe(false);
  });
});
