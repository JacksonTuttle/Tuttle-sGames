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
