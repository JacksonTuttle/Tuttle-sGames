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
  --css    FILE     stylesheet (default: the newest dist/assets/index-*.css)
  --measure SEL     print the box of every element matching SEL, and exit
                    without shooting

THE WIDTH IS NOT COSMETIC. Headless Chromium refuses to size its window below
about 500px, so the page is pinned to the requested width with !important
instead and the window is opened wider. Passing --width 390 really does lay the
page out at 390.`);
  process.exit(fragment ? 0 : 1);
}

const width = Number(flag('width', 390));
const height = Number(flag('height', 900));
const out = flag('out', `${fragment.replace(/\.html$/, '')}-${width}.png`);
const measure = flag('measure', null);

/** The built stylesheet, which is the whole point — a screenshot against
 *  hand-written CSS is a screenshot of a page that does not exist. */
function findCss() {
  const given = flag('css', null);
  if (given) return path.resolve(given);
  const dir = path.resolve('dist/assets');
  if (!fs.existsSync(dir)) {
    console.error('no dist/assets — run `npx vite build` first');
    process.exit(1);
  }
  const files = fs.readdirSync(dir)
    .filter(f => /^index-.*\.css$/.test(f))
    .map(f => path.join(dir, f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (!files.length) {
    console.error('no index-*.css in dist/assets — run `npx vite build` first');
    process.exit(1);
  }
  return files[0];
}

const css = findCss();
const body = fs.readFileSync(fragment, 'utf8');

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
<link rel="stylesheet" href="file://${css}">
<style>
  /* Chromium will not open a window narrower than ~500px, so the page is
     pinned rather than the window. Without this every "phone" screenshot is
     silently a 500px one, which is how a layout that breaks at 390 gets
     photographed looking fine. */
  html, body { width: ${width}px !important; margin: 0; }
  #root { width: ${width}px !important; }
</style>
</head><body><div id="root">${body}</div>${measureScript}</body></html>`;

const pagePath = `${fragment.replace(/\.html$/, '')}-${width}.page.html`;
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

execFileSync(CHROME, [...base, `--screenshot=${out}`, `file://${pagePath}`],
  { stdio: ['ignore', 'ignore', 'ignore'] });
console.log(`${out}  (${width}x${height}, css: ${path.basename(css)})`);
