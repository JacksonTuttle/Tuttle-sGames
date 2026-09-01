/**
 * updateBanner.test.js — the notice that says "you are running an old build"
 * has to actually be on top of the screen.
 *
 * ── THE FAILURE THIS EXISTS FOR ─────────────────────────────────────────────
 *
 * The whole stale-build mechanism worked: version.json deployed, the fetch
 * cache-busted, the comparison correct, the banner rendered. And a phone still
 * sat on the previous release for a whole version, because the banner was
 * z-index 400 and the screen in front of it was a full-screen walkthrough at
 * 1500. It was firing perfectly, from behind the app.
 *
 * The comment beside that 400 said "over every game screen, under nothing",
 * which is the part worth learning from: it was true when written and nothing
 * re-checked it as overlays were added. So this counts, rather than trusting a
 * comment — every z-index in the source, every time.
 */
import { describe, it, expect } from 'vitest';
import { dueForCheck, MIN_CHECK_GAP_MS, CHECK_EVERY_MS } from '../utils/appVersion';
import fs from 'fs';
import { execSync } from 'child_process';

/** Every `z-index: N` in the committed source, with where it came from. */
function zIndexes() {
  const files = execSync('git ls-files "src/**/*.css" "src/**/*.jsx" "src/**/*.js"',
    { encoding: 'utf8' }).split('\n').filter(Boolean);
  const found = [];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    // Both `z-index: 900` (CSS) and `zIndex: 900` (inline style objects).
    for (const m of src.matchAll(/z-?[iI]ndex:\s*(\d+)/g)) {
      found.push({ file: f, value: Number(m[1]) });
    }
  }
  return found;
}

describe('the update banner', () => {
  it('SITS ABOVE EVERY OTHER LAYER IN THE APP', () => {
    const all = zIndexes();
    expect(all.length, 'no z-indexes found — the scan stopped working')
      .toBeGreaterThan(10);

    const banner = all.filter(z => z.file.endsWith('UpdateBanner.css'));
    expect(banner.length, 'the banner has no z-index at all').toBe(1);
    const mine = banner[0].value;

    const others = all.filter(z => !z.file.endsWith('UpdateBanner.css'));
    const highest = others.reduce((a, b) => (b.value > a.value ? b : a));

    expect(mine, `${highest.file} uses z-index ${highest.value}, which is at or above `
      + `the update banner's ${mine} — the "you are running an old build" notice would `
      + 'be painted behind it, which is exactly how a phone stayed on a stale release')
      .toBeGreaterThan(highest.value);
  });

  it('and is rendered at the app root, not inside a route', () => {
    /**
     * z-index only competes inside a stacking context. Mounted inside a route
     * — under any ancestor with a transform, filter or opacity — the banner
     * could be trapped in that context and its number would mean nothing,
     * which would make the test above quietly vacuous.
     */
    const app = fs.readFileSync('src/App.jsx', 'utf8');
    expect(app.includes('<UpdateBanner />'), 'the banner is not mounted in App').toBe(true);

    // It must not be nested inside <Routes>, which is where per-screen
    // stacking contexts live.
    const routesStart = app.indexOf('<Routes');
    const routesEnd = app.indexOf('</Routes>');
    const bannerAt = app.indexOf('<UpdateBanner />');
    expect(routesStart >= 0 && routesEnd > routesStart).toBe(true);
    expect(bannerAt > routesStart && bannerAt < routesEnd,
      'the banner is mounted inside <Routes>, so a route can trap it in its own '
      + 'stacking context and its z-index stops meaning anything').toBe(false);
  });
});

describe('how often the app asks whether it is out of date', () => {
  /**
   * The checks were mount, foreground and a fifteen-minute poll — right for a
   * phone that is opened, used and put down, wrong for the way this app is
   * played. Five releases went out in about an hour while the owner played
   * without ever backgrounding the app, and their phone stayed on the build it
   * started with through all five; three of the bugs reported in that hour were
   * already fixed and live.
   */
  it('is due the very first time, having never asked', () => {
    expect(dueForCheck(0, 1000)).toBe(true);
    expect(dueForCheck(null, 1000)).toBe(true);
  });

  it('is not due again immediately, so tapping between screens is one request', () => {
    expect(dueForCheck(1000, 1500)).toBe(false);
  });

  it('is due once the gap has passed', () => {
    expect(dueForCheck(1000, 1000 + MIN_CHECK_GAP_MS)).toBe(true);
    expect(dueForCheck(1000, 1000 + MIN_CHECK_GAP_MS - 1)).toBe(false);
  });

  it('keeps the gap short enough to catch a release during one sitting', () => {
    // The whole point. A gap of the same order as the background poll would
    // leave navigation contributing nothing.
    expect(MIN_CHECK_GAP_MS).toBeLessThan(CHECK_EVERY_MS / 5);
  });

  it('checks on navigation, on foreground, on a timer and on mount', () => {
    const hook = fs.readFileSync('src/hooks/useAppUpdate.js', 'utf8');
    expect(hook, 'the route is no longer a trigger').toContain('useLocation');
    expect(hook, 'nothing re-checks when the screen changes').toMatch(/\[pathname/);
    expect(hook, 'the foreground check is gone').toContain('visibilitychange');
    expect(hook, 'the background poll is gone').toContain('CHECK_EVERY_MS');
  });

  it('does not throttle the foreground and timer checks', () => {
    // Those are already rare, and the foreground one is the most valuable
    // check there is — a phone picked up after a week must not be told to wait
    // a minute before it is allowed to ask.
    const hook = fs.readFileSync('src/hooks/useAppUpdate.js', 'utf8');
    expect(hook).toContain('check({ force: true })');
  });
});
