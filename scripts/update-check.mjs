#!/usr/bin/env node
/**
 * update-check.mjs — will a phone on an old build be told about a new one?
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * Every other bug in this app announces itself. This one hides every other fix:
 * a phone that never fetches the new index.html keeps asking for the old
 * content-hashed assets, the server keeps answering, and nothing looks broken.
 * The app just silently stops receiving updates.
 *
 * It has happened repeatedly. In one session the owner reported three separate
 * bugs that were already fixed and deployed, each time from a bundle several
 * releases behind, and the same stale bundles are the likeliest explanation for
 * the unverified App Check traffic holding enforcement back.
 *
 * The pieces are each covered: compareVersions has unit tests, the banner's
 * z-index is asserted against every other layer in the app, and version.json is
 * emitted by a build plugin. What was never checked is the four of them
 * WORKING TOGETHER in a browser, which is the only place the answer lives.
 *
 * ── HOW ─────────────────────────────────────────────────────────────────────
 *
 * Builds the real app, writes a version.json claiming a build far newer than
 * the one compiled in, serves it, and looks for the banner on a 390px phone —
 * on the home screen and behind a full-screen walkthrough, which is where it
 * was once invisible for a whole release.
 *
 *   node scripts/update-check.mjs
 *   node scripts/update-check.mjs --keep      # leave dist-e2e in place
 */
import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import net from 'net';

const CHROME = process.env.CHROME_BIN
  || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const PORT = 4193;
const OUT = 'dist-e2e';

/** Far above anything package.json will ever hold, so the compare can only say
 *  "newer" — a version that merely differs must NOT trigger a reload, and that
 *  rule is unit-tested elsewhere. */
const FAKE_NEW = '999.0.0.0';
/** What the compiled build claims to be. Anything real and lower will do. */
const RUNNING_VERSION = '1.0.0.0';

/* The screens to try. `home` is the ordinary case. The other two are the ones
   that made this necessary: a full-screen walkthrough and the games page were
   both painted OVER the banner when its z-index was 400, and the banner was
   firing correctly from underneath them the whole time. */
const SCREENS = [
  { id: 'home', route: '/home' },
  { id: 'turtle-walkthrough', route: '/turtle' },
  { id: 'word-hunt', route: '/word-hunt' },
];

console.log('── building the real app with Firebase stubbed');
/* A REAL version compiled in. The e2e build's default is the string 'e2e',
   which compareVersions parses to NaN and correctly refuses to call anything
   newer than — so with the default this whole check reports "no banner" on
   every screen and is measuring the stub rather than the app. That is exactly
   how it read on its first run. */
execFileSync('npx', ['vite', 'build', '--config', 'vite.e2e.config.js'], {
  stdio: 'inherit',
  env: { ...process.env, E2E_APP_VERSION: RUNNING_VERSION },
});
fs.copyFileSync('e2e/update.html', path.join(OUT, 'update.html'));

/* The e2e config has no emit-version plugin, so this is written by hand — and
   that is the point of the run: the app must believe the SERVER, not itself. */
fs.writeFileSync(path.join(OUT, 'version.json'), JSON.stringify({ version: FAKE_NEW }));
console.log(`── compiled build claims ${RUNNING_VERSION}; server will claim ${FAKE_NEW}\n`);

const server = spawn('npx', [
  'vite', 'preview', '--config', 'vite.e2e.config.js',
  '--outDir', path.resolve(OUT), '--port', String(PORT), '--strictPort',
  '--host', '127.0.0.1',
], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
const stop = () => { try { process.kill(-server.pid, 'SIGKILL'); } catch { /* gone */ } };
process.on('exit', stop);
process.on('SIGINT', () => { stop(); process.exit(130); });

const canConnect = () => new Promise((res) => {
  const s = net.connect(PORT, '127.0.0.1');
  s.on('connect', () => { s.end(); res(true); });
  s.on('error', () => res(false));
});
const deadline = Date.now() + 60000;
while (Date.now() < deadline) {
  if (await canConnect()) break;
  await new Promise(r => setTimeout(r, 500));
}

let failed = 0;
for (const s of SCREENS) {
  const url = `http://127.0.0.1:${PORT}/update.html?r=${encodeURIComponent(s.route)}&t=25000`;
  let dom = '';
  try {
    dom = execFileSync(CHROME, [
      '--headless', '--no-sandbox', '--disable-gpu', '--enable-unsafe-swiftshader',
      '--hide-scrollbars', '--window-size=520,900',
      '--virtual-time-budget=60000',
      '--dump-dom', url,
    ], { encoding: 'utf8', timeout: 150000, maxBuffer: 64 * 1024 * 1024 });
  } catch {
    console.log(`  ✗ ${s.id.padEnd(20)} chromium failed`);
    failed++;
    continue;
  }
  const m = /RESULT(\{[\s\S]*?\})ENDRESULT/.exec(dom);
  if (!m) { console.log(`  ✗ ${s.id.padEnd(20)} no result`); failed++; continue; }
  const r = JSON.parse(m[1]);

  if (!r.found) {
    console.log(`  ✗ ${s.id.padEnd(20)} NO BANNER — the app never noticed it was `
      + `out of date (page rendered: ${r.rendered}, stylesheets: ${r.sheets})`);
    failed++;
    continue;
  }
  const problems = [];
  if (!r.onScreen) problems.push('off screen');
  if (r.display === 'none') problems.push('display:none');
  if (Number(r.opacity) < 0.9) problems.push(`opacity ${r.opacity}`);
  if (r.covered) problems.push('painted behind something');
  if (!r.buttonHit) problems.push('Update button not clickable');

  if (problems.length) {
    console.log(`  ✗ ${s.id.padEnd(20)} banner present but ${problems.join(', ')}`);
    if (process.env.UPDATE_CHECK_VERBOSE) console.log('     ', JSON.stringify(r));
    failed++;
  } else {
    console.log(`  ✓ ${s.id.padEnd(20)} banner shown and tappable (z-index ${r.zIndex})`);
  }
}

stop();
if (!process.argv.includes('--keep')) fs.rmSync(OUT, { recursive: true, force: true });

console.log();
if (failed) {
  console.log(`✗ ${failed} of ${SCREENS.length} screens would leave a phone on an old build`);
  process.exit(1);
}
console.log(`✓ every screen tells a stale phone to update`);
