#!/usr/bin/env node
/**
 * shot.mjs — put a rendered screen in front of a real browser engine.
 *
 * ── WHY THIS IS COMMITTED RATHER THAN REBUILT EACH TIME ─────────────────────
 *
 * jsdom has no layout engine, so every test in this repo is blind to size,
 * position, wrapping, overflow and colour. That is exactly where this app's
 * most stubborn bugs live: a base drawn as a 110px thumbnail, a swarm collapsed
 * into one smudge, destroyed buildings at a tenth of the intended opacity, a
 * maxed army of identical gold blobs, an Upgrade button squashed into a
 * four-word column. Every one was found by screenshotting and looking, and none
 * of them would have been found any other way.
 *
 * The harness for doing that used to be rebuilt from scratch in a scratch
 * directory every session and thrown away with it. It is about forty lines. It
 * belongs in the repo.
 *
 * ── HOW IT IS USED ──────────────────────────────────────────────────────────
 *
 *   1. `npx vite build`                       (once — produces the real CSS)
 *   2. a throwaway vitest scene renders a component and writes
 *      `container.innerHTML` to a fragment file
 *   3. this script wraps the fragment in the built stylesheet and shoots it
 *
 *   node scripts/shot.mjs shots/scene.html --width 390 --out shots/scene.png
 *   node scripts/shot.mjs shots/scene.html --width 390 --measure ".tt-btn"
 *
 * DO BOTH. The picture tells you something is wrong; the measurement tells you
 * what. A confident theory about which CSS rule is at fault, unmeasured, cost
 * this repo a whole round once — the answer was a stale composited tile, which
 * no amount of reading the stylesheet would have suggested.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const CHROME = process.env.CHROME_BIN
  || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';

const args = process.argv.slice(2);
const fragment = args.find(a => !a.startsWith('--'));
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};

if (!fragment || args.includes('--help')) {
  console.log(`usage: node scripts/shot.mjs <fragment.html> [options]

  --width  N        viewport width in CSS pixels (default 390)
  --height N        viewport height (default 900)
  --out    FILE     where to write the PNG (default <fragment>.png)
  --css    FILE     one stylesheet only (default: every dist/assets/*.css)
  --measure SEL     print the box of every element matching SEL, and exit
                    without shooting

THE WIDTH IS NOT COSMETIC. Headless Chromium refuses to size its window below
about 500px, so the page is pinned to the requested width with !important
instead and the window is opened wider. Passing --width 390 really does lay the
page out at 390.`);
  process.exit(fragment ? 0 : 1);
}

/**
 * ABSOLUTE, ALWAYS.
 *
 * This used to keep the fragment path exactly as typed, and build the page's
 * URL as `file://` + that path. Given a RELATIVE path — `shots/scene.html`,
 * which is what anybody standing in the repo root types — that produced
 * `file://shots/scene-390.page.html`, which is not a file URL at all. Chromium
 * refused it with ERR_INVALID_URL, screenshotted its own "This site can't be
 * reached" page, exited 0, and this script printed the usual cheerful
 * "390x900, 23 stylesheets".
 *
 * A picture of a Chrome error page reported as a successful render is the
 * worst thing this tool can do, because its whole job is to be believed about
 * what a screen looks like. The check below is the other half of the fix.
 */
const fragmentPath = path.resolve(fragment);
if (!fs.existsSync(fragmentPath)) {
  console.error(`no such fragment: ${fragmentPath}`);
  process.exit(1);
}

const width = Number(flag('width', 390));
const height = Number(flag('height', 900));
const out = path.resolve(flag('out', `${fragmentPath.replace(/\.html$/, '')}-${width}.png`));
const measure = flag('measure', null);

/**
 * The built stylesheets, which are the whole point — a screenshot against
 * hand-written CSS is a screenshot of a page that does not exist.
 *
 * ── ALL OF THEM, NOT JUST index-*.css ───────────────────────────────────────
 *
 * This used to take the newest index-*.css and nothing else, which was correct
 * for exactly as long as the app was one bundle. Once the routes were split,
 * every screen's CSS moved into its own chunk — SettingsPage-*.css,
 * DailyGolf-*.css — and a screenshot of anything but the shell came back
 * UNSTYLED while the script cheerfully reported which stylesheet it had used.
 *
 * That is the worst failure this tool can have. Its entire job is answering
 * "what does this actually look like", and an unstyled render does not look
 * like a bug in the tool, it looks like a bug in the CSS being examined. It
 * cost one round of exactly that.
 *
 * So: every stylesheet in dist/assets, in build order. They are one app's CSS
 * split by route, not competing themes, so loading all of them reproduces what
 * a browser has after navigating to the screen in question.
 */
function findCss() {
  const given = flag('css', null);
  if (given) return [path.resolve(given)];
  const dir = path.resolve('dist/assets');
  if (!fs.existsSync(dir)) {
    console.error('no dist/assets — run `npx vite build` first');
    process.exit(1);
  }
  const files = fs.readdirSync(dir)
    .filter(f => /\.css$/.test(f))
    .map(f => path.join(dir, f))
    // The entry sheet first: it holds the resets and the custom properties
    // every other chunk's rules are written against.
    .sort((a, b) => (/index-/.test(path.basename(b)) ? 1 : 0) - (/index-/.test(path.basename(a)) ? 1 : 0));
  if (!files.length) {
    console.error('no *.css in dist/assets — run `npx vite build` first');
    process.exit(1);
  }
  return files;
}

const cssFiles = findCss();
const body = fs.readFileSync(fragmentPath, 'utf8');

/**
 * Elements are measured by writing their boxes into `document.title` and
 * reading it back out of `--dump-dom`. Crude, and it is the only channel a
 * headless shot gives you without a driver protocol.
 */
const measureScript = measure ? `
  <script>
    var rows = [];
    document.querySelectorAll(${JSON.stringify(measure)}).forEach(function (el) {
      var r = el.getBoundingClientRect();
      rows.push(JSON.stringify((el.textContent || '').trim().slice(0, 24))
        + ' x=' + r.x.toFixed(0) + ' y=' + r.y.toFixed(0)
        + ' w=' + r.width.toFixed(0) + ' h=' + r.height.toFixed(0));
    });
    document.title = 'MEASURE|' + (rows.join(' ~ ') || 'nothing matched');
  </script>` : '';

const page = `<!doctype html><html><head><meta charset="utf-8">
${cssFiles.map(f => `<link rel="stylesheet" href="file://${f}">`).join('\n')}
<style>
  /* Chromium will not open a window narrower than ~500px, so the page is
     pinned rather than the window. Without this every "phone" screenshot is
     silently a 500px one, which is how a layout that breaks at 390 gets
     photographed looking fine. */
  html, body { width: ${width}px !important; margin: 0; }
  #root { width: ${width}px !important; }
</style>
</head><body><div id="root">${body}</div>${measureScript}</body></html>`;

const pagePath = `${fragmentPath.replace(/\.html$/, '')}-${width}.page.html`;
fs.writeFileSync(pagePath, page);

const win = `${Math.max(width, 520)},${height}`;
const base = ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--force-device-scale-factor=1', `--window-size=${win}`];

if (measure) {
  const dom = execFileSync(CHROME,
    [...base, '--virtual-time-budget=1500', '--dump-dom', `file://${pagePath}`],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const hit = /MEASURE\|([^<]*)/.exec(dom);
  console.log(hit ? hit[1].split(' ~ ').join('\n') : 'measurement did not run');
  process.exit(0);
}

/**
 * ── PROVE THE BROWSER ACTUALLY RENDERED THE FRAGMENT ────────────────────────
 *
 * --dump-dom alongside --screenshot costs nothing extra: one launch, and the
 * DOM Chromium ACTUALLY had comes back on stdout. Without it the only evidence
 * this script ever had that the shot was of the right page was that Chromium
 * exited 0 — which it does just as happily after rendering its own error page,
 * or a blank document, or a fragment whose contents never arrived.
 *
 * That is the same shape as every other false green tick this repo has had to
 * replace with a measurement, and it cost a round the day a relative path was
 * passed: the PNG was a "This site can't be reached" page and the script said
 * 390x900, 23 stylesheets.
 */
const dom = execFileSync(CHROME,
  [...base, `--screenshot=${out}`, '--dump-dom', `file://${pagePath}`],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });

if (!/id="root"/.test(dom)) {
  console.error(`✗ ${out} is NOT a picture of ${path.basename(fragmentPath)}.`);
  console.error('  Chromium rendered something else — most likely its own error page.');
  console.error(`  It was asked for file://${pagePath}`);
  process.exit(1);
}
if (!fs.existsSync(out) || fs.statSync(out).size === 0) {
  console.error(`✗ no screenshot was written to ${out}`);
  process.exit(1);
}
console.log(`${out}  (${width}x${height}, ${cssFiles.length} stylesheets)`);
