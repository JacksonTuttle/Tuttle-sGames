#!/usr/bin/env node
/**
 * desktop-widths.mjs — what width is each screen actually using on a monitor?
 *
 * ── WHY THIS EXISTS ALONGSIDE browser-check.mjs ─────────────────────────────
 *
 * browser-check drives every screen at 390px, which is where this app is
 * played and where its bugs used to be. But 390px is BELOW every desktop cap in
 * the stylesheet, so at that width nothing is capped, every screen is identical
 * and the check is blind to the entire class of problem reported as:
 *
 *   "the friends dm takes up the whole space, while the main page is only some
 *    of it in the middle and the setting is like tiny."
 *
 * Three screens, three different widths, three different rules in three
 * different stylesheets. None of it is visible on a phone and none of it is
 * visible to jsdom.
 *
 * Usage:
 *   node scripts/desktop-widths.mjs             # every screen at 1440
 *   node scripts/desktop-widths.mjs --width 1280
 *   node scripts/desktop-widths.mjs home settings
 */
import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import net from 'net';

const CHROME = process.env.CHROME_BIN
  || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const PORT = 4191;
const OUT = 'dist-e2e';

const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const WIDTH = Number(flag('width', 1440));
/** Save a PNG per screen. Measuring says a width is wrong; only a picture says
 *  what it looks like, which is the half of this that cannot be automated. */
const SHOT_DIR = flag('shots', null);
/** Positional screen ids only. A flag's VALUE is not a screen name — passing
 *  `--shots /tmp/x` made the path itself look like one and the script refused
 *  to run at all, listing every screen as a suggestion. */
const FLAGS = new Set(['--width', '--shots']);
const wanted = argv.filter((a, i) =>
  !a.startsWith('--') && !FLAGS.has(argv[i - 1]));

/**
 * The same screens browser-check drives, reached the same way.
 *
 * ── `go` IS SOMETIMES HOW YOU REACH THE SCREEN AT ALL ───────────────────────
 *
 * It started as "click through to the tab I want to measure". It is also the
 * only way past a screen that opens something ON TOP of itself, and missing
 * that made this tool lie for as long as it has existed:
 *
 * Turtle Tycoon and Turtle Warfare both open their walkthrough on a first
 * visit, and every run here is a first visit. The largest box narrower than
 * the window was therefore the walkthrough CARD, so both games were reported
 * at 520px — the two narrowest screens in the app — while the screens
 * underneath were running uncapped at 1,408px with a "Hatch him" button a
 * metre wide. The number was not merely wrong, it pointed the opposite way:
 * nobody investigates the narrowest screen in the app for being too wide.
 *
 * Dismissing the tutorial is therefore part of reaching the screen, not a
 * convenience. If the Skip button ever stops existing this run TIMES OUT
 * rather than quietly measuring whatever is on top, which is the failure that
 * should be loud.
 */
const SCREENS = [
  // `signedout` makes the auth stub report no user; without it the sign-in
  // screen redirects to /home before it can be photographed.
  { id: 'login', route: '/?signedout=1', settle: 20000 },
  { id: 'home', route: '/home', settle: 25000 },
  // '=Friends', the WHOLE label, not the substring. The games menu has a "Play
  // with Friends" button that matches the substring first, so this measured and
  // photographed the Word Hunt room while calling it the Friends tab — and
  // phone-diff, which runs through here, has been comparing that wrong screen
  // on every ship. browser-check fixed the same thing the same way; found again
  // by looking at the picture during the site QA pass.
  { id: 'friends', route: '/home', go: '=Friends', settle: 30000 },
  { id: 'settings', route: '/home', go: '⚙', settle: 30000 },
  { id: 'shop', route: '/home', go: 'Shop', settle: 30000 },
  { id: 'my-stats', route: '/my-stats', settle: 35000 },
  { id: 'terms', route: '/terms', settle: 20000 },
  { id: 'privacy', route: '/privacy', settle: 20000 },
  { id: 'golf-how-to', route: '/golf/how-to-play', settle: 20000 },
  { id: 'blackjack', route: '/blackjack/table', settle: 30000 },
  { id: 'slots', route: '/slots/table', settle: 25000 },
  { id: 'roulette', route: '/roulette/table', settle: 25000 },
  { id: 'craps', route: '/craps/table', settle: 25000 },
  { id: 'warfare', route: '/warfare', go: 'Skip', settle: 30000 },
  { id: 'word-hunt', route: '/word-hunt', settle: 25000 },
  { id: 'turtle', route: '/turtle', go: 'Skip', settle: 30000 },
  { id: 'daily-golf', route: '/daily-golf', settle: 30000 },
  { id: 'racer', route: '/daily-racer', settle: 30000 },
  // The Grand Prix setup screen was in neither this list nor browser-check's,
  // so its option rows had never been rendered at 390px by anything. That was
  // survivable while every row held short labels; adding a fourth AI level
  // called "Verstappen" is the kind of change that only shows up here.
  { id: 'grand-prix', route: '/grand-prix/ai', settle: 25000 },
  // The Word Hunt friends room's entry screen — host or join. Its lobby and
  // reveal need a real room and cannot be reached from here, but this at least
  // means the mode's first screen is rendered by something other than a person.
  { id: 'wh-friends', route: '/word-hunt/friends', settle: 25000 },
];

const todo = wanted.length ? SCREENS.filter(s => wanted.includes(s.id)) : SCREENS;
if (!todo.length) {
  console.error(`no such screen. try: ${SCREENS.map(s => s.id).join(', ')}`);
  process.exit(1);
}

console.log('── building the real app with Firebase stubbed');
execFileSync('npx', ['vite', 'build', '--config', 'vite.e2e.config.js'], { stdio: 'inherit' });
fs.copyFileSync('e2e/widths.html', path.join(OUT, 'widths.html'));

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

if (SHOT_DIR) fs.mkdirSync(SHOT_DIR, { recursive: true });
console.log(`\n── measuring at ${WIDTH}px\n`);
const rows = [];
for (const s of todo) {
  const url = `http://127.0.0.1:${PORT}/widths.html`
    + `?r=${encodeURIComponent(s.route)}&t=${s.settle}&w=${WIDTH < 500 ? WIDTH : 0}`
    + (s.go ? `&go=${encodeURIComponent(s.go)}` : '');
  let dom = '';
  try {
    dom = execFileSync(CHROME, [
      '--headless', '--no-sandbox', '--disable-gpu', '--enable-unsafe-swiftshader',
      // Below ~500px Chromium clamps the WINDOW, so a narrow run is done by
      // sizing the iframe instead and opening the window wide enough to hold
      // it — see the note in e2e/widths.html.
      '--hide-scrollbars', `--window-size=${Math.max(WIDTH, 520)},900`,
      `--virtual-time-budget=${s.settle + 30000}`,
      ...(SHOT_DIR ? [`--screenshot=${path.join(SHOT_DIR, s.id + '.png')}`] : []),
      '--dump-dom', url,
    ], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    console.log(`  ✗ ${s.id.padEnd(13)} chromium failed`);
    continue;
  }
  const m = /RESULT(\{[\s\S]*?\})ENDRESULT/.exec(dom);
  if (!m) { console.log(`  ✗ ${s.id.padEnd(13)} no result`); continue; }
  const r = JSON.parse(m[1]);
  if (!r.ok) { console.log(`  ✗ ${s.id.padEnd(13)} ${r.error}`); continue; }
  rows.push({ id: s.id, ...r });
  const pct = Math.round((r.width / r.viewport) * 100);
  console.log(`  ${String(r.width).padStart(5)}px  ${String(pct).padStart(3)}%  `
    + `${s.id.padEnd(13)} ${r.el}`);
}

// The point of the whole exercise: how many DIFFERENT widths are there?
const widths = [...new Set(rows.map(r => r.width))].sort((a, z) => a - z);
console.log(`\n── ${widths.length} distinct content width(s): ${widths.join(', ')}`);
if (widths.length > 1) {
  for (const w of widths) {
    console.log(`   ${String(w).padStart(5)}px — ${rows.filter(r => r.width === w).map(r => r.id).join(', ')}`);
  }
}
stop();
