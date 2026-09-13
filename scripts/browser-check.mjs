#!/usr/bin/env node
/**
 * browser-check.mjs — the app, in a browser, at the width of a phone.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * Two bugs reached a real person's phone on consecutive days and neither was
 * visible to anything in this repo:
 *
 *   "the friends section is all weird"   — the shared button and list-row CSS
 *                                          was in a game-only chunk, so those
 *                                          screens rendered with no rules
 *   "it is better. But it is now being   — the page-padding CSS was in another
 *    like cut off"                         chunk, so the layout ran off-screen
 *
 * Six thousand unit tests were green throughout, because jsdom has no layout
 * engine and loads no stylesheets. The screenshot harness was green too, and
 * worse than useless: it imports every scene eagerly, so its bundle always has
 * every stylesheet — it photographs a broken build as perfect, which was
 * checked by shooting one and getting a byte-identical picture.
 *
 * Both bugs are trivially visible to a browser that loads the real build. So
 * this loads the real build in a browser.
 *
 * ── THE TWO THINGS IT ASKS ──────────────────────────────────────────────────
 *
 * DOES ANYTHING RUN OFF THE SIDE? scrollWidth beyond clientWidth at 390px. That
 * is the "cut off" report stated as a number, and a failure names the widest
 * elements rather than just complaining.
 *
 * DID THE STYLESHEETS ARRIVE? A few sentinel elements per screen, checked for a
 * computed style that only exists if their rules loaded. A class whose
 * stylesheet is missing computes to the browser default, so `display: block` on
 * something that must be `flex` is exactly the first bug.
 *
 *   node scripts/browser-check.mjs            # all screens
 *   node scripts/browser-check.mjs friends    # one
 */
import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import net from 'net';

/**
 * Chromium, wherever this is running.
 *
 * The sandbox this was written in keeps one under /opt/pw-browsers; a GitHub
 * runner has google-chrome on PATH. Tried in order rather than hard-coded, so
 * the same script works in both without a flag.
 */
const CHROME = process.env.CHROME_BIN || [
  '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find(p => fs.existsSync(p));

if (!CHROME) {
  console.error('no Chromium found. Set CHROME_BIN to a Chrome or Chromium binary.');
  process.exit(1);
}
const PORT = 4190;
const OUT = 'dist-e2e';

/**
 * The screens, and what proves their CSS turned up.
 *
 * A sentinel is [selector, property, valueThatMeansItIsMissing]. They are
 * deliberately about the *browser default* rather than the design: asserting
 * `display` is not `block` on a flex row catches a stylesheet that never
 * loaded, and does not break the day somebody changes a colour.
 */
const SCREENS = [
  // Friends is the screen both reports were about, and it is a TAB rather than
  // a URL — reached by tapping the bottom nav on /home.
  {
    id: 'friends', route: '/home', go: '=Friends', settle: 30000,
    sentinels: [
      // .golf-info lives in Golf.css and is the friends list's empty state.
      // Bug one: unstyled, it has no border at all.
      ['.golf-info', 'borderStyle', 'none'],
      // .settings-container lives in SettingsPage.css and carries the page's
      // side padding. Bug two: unstyled, that padding is 0, which is exactly
      // what "it is now being like cut off" looked like.
      ['.settings-container', 'paddingLeft', '0px'],
    ],
  },
  {
    id: 'home', route: '/home', settle: 25000,
    sentinels: [['.bottom-nav', 'position', 'static']],
  },
  /**
   * THE HOME SCREEN WITH EVERY CARD OPEN.
   *
   * Each card's panel is a max-height animation, and the max-height is the
   * clip. The fourth Golf button, Play for Fun, shipped under a cap sized for
   * three and was cut off on every phone — the panel wanted 418px of a 400px
   * box — and nothing here saw it, because the ordinary home run measures the
   * cards closed, where a clipped panel is 0px tall and hides nothing. This
   * run opens all of them and fails on any panel shorter than its contents.
   */
  { id: 'home-open', route: '/home', open: 'all', settle: 25000, sentinels: [] },
  {
    id: 'my-stats', route: '/my-stats', settle: 35000,
    sentinels: [['.settings-container', 'paddingLeft', '0px']],
  },
  // Shop and Settings are TABS on /home too, not routes of their own. Guessing
  // them as URLs made them render the Games tab and report nothing, which is
  // the check working: a screen that draws nothing is never a screen that passed.
  {
    id: 'settings', route: '/home', go: '\u2699', settle: 30000,
    sentinels: [['.settings-container', 'paddingLeft', '0px']],
  },
  { id: 'shop', route: '/home', go: 'Shop', settle: 30000, sentinels: [] },
  // The legal pages are the only mostly-prose screens in the app, and prose is
  // what runs off the side of a phone: a long email address or URL with nothing
  // to wrap on.
  { id: 'terms', route: '/terms', settle: 20000,
    sentinels: [['.legal-page', 'maxWidth', 'none']] },
  { id: 'privacy', route: '/privacy', settle: 20000,
    sentinels: [['.legal-page', 'maxWidth', 'none']] },
  { id: 'golf-how-to', route: '/golf/how-to-play', settle: 20000, sentinels: [] },
  { id: 'blackjack', route: '/blackjack/table', settle: 30000, sentinels: [] },
  { id: 'slots', route: '/slots/table', settle: 25000, sentinels: [] },
  { id: 'roulette', route: '/roulette/table', settle: 25000, sentinels: [] },
  { id: 'craps', route: '/craps/table', settle: 25000, sentinels: [] },
  { id: 'warfare', route: '/warfare', settle: 30000, sentinels: [] },
  { id: 'word-hunt', route: '/word-hunt', settle: 25000, sentinels: [] },
  /**
   * THE THREE HEAVIEST SCREENS, ADDED AFTER ONE OF THEM SHIPPED A CRASH PAST
   * A GREEN RUN.
   *
   * They were the only game screens this check did not open — the two 3D ones
   * and the tycoon — presumably because they are slow. So when the racing
   * screen started throwing on first render, this reported fourteen screens
   * with nothing off the side and was entirely correct: it had never looked at
   * the fifteenth. The crash was found by a phone-diff screenshot, which is
   * luck, not a process.
   *
   * They cost about a minute between them, which is the right price for the
   * screens most likely to break.
   */
  { id: 'racer', route: '/daily-racer', settle: 30000, sentinels: [] },
  { id: 'daily-golf', route: '/daily-golf', settle: 30000, sentinels: [] },
  { id: 'turtle', route: '/turtle', settle: 30000, sentinels: [] },
];

/**
 * Containers that scroll sideways because they are supposed to.
 *
 * The roulette cloth is a betting layout that does not fit a phone and never
 * could; it is a deliberate horizontal scroller, and flagging it every run
 * would train everybody to ignore this check. Anything added here needs to be
 * a thing a player is meant to swipe, not a thing that happens to be too wide.
 */
const SCROLLS_SIDEWAYS_ON_PURPOSE = ['roulette-board-scroll'];

/**
 * Elements whose content is drawn slightly past their edge ON PURPOSE.
 *
 * .bj-seat fans its cards with `transform: rotate()` — up to 12 degrees on the
 * fourth card. Rotating a 34x50 card by 12 degrees widens its footprint by
 * about 9.6px, so roughly 4.8px each side, which is exactly the ~4px reported.
 * Nothing is clipped (the seat does not hide overflow) and neighbouring seats
 * are 8px apart, so the fan overlaps nothing. It is a fan; it is meant to.
 *
 * This list is for overflow that is DECORATION. It is not a place to put a
 * screen that is genuinely too wide, which is what the whole check is for.
 */
const DRAWN_PAST_THE_EDGE = ['bj-seat'];

const wanted = process.argv.slice(2);
const todo = wanted.length ? SCREENS.filter(s => wanted.includes(s.id)) : SCREENS;
if (!todo.length) {
  console.error(`no such screen. try: ${SCREENS.map(s => s.id).join(', ')}`);
  process.exit(1);
}

console.log('── building the real app with Firebase stubbed');
execFileSync('npx', ['vite', 'build', '--config', 'vite.e2e.config.js'], { stdio: 'inherit' });
fs.copyFileSync('e2e/probe.html', path.join(OUT, 'probe.html'));

console.log(`\n── serving on :${PORT}`);
// DETACHED SO THE WHOLE GROUP CAN BE KILLED. `npx vite preview` is npx, which
// spawns vite as a CHILD — killing npx leaves vite holding the port, and the
// next run dies on --strictPort for a reason that has nothing to do with the
// next run. That happened on the first run of this script. Negating the pid
// signals the group, so the actual server goes too.
// ── --host 127.0.0.1, AND IT IS THE WHOLE REASON CI WAS RED ────────────────
//
// Vite preview binds `localhost` by default, and `localhost` is whatever the
// machine's resolver says it is. On a GitHub runner it resolves to ::1 FIRST,
// so vite listened on [::1]:4190 while this script connected to 127.0.0.1 —
// a different socket, nothing listening, sixty seconds of nothing, and the
// server printing its banner the whole time.
//
// It could not fail here: this container has no usable IPv6 at all (every
// tool that tries ::1 logs EAFNOSUPPORT), so `localhost` came back as
// 127.0.0.1 and the two ends agreed by accident. Every CI run since this check
// was added has failed, and every local run has passed.
//
// Pinning the bind is the fix rather than teaching the check to try both,
// because "which interface is the server on" should not be a thing this script
// has to discover. canConnect tries both anyway, for the next environment that
// disagrees with this one.
const server = spawn('npx', [
  'vite', 'preview', '--config', 'vite.e2e.config.js',
  '--outDir', path.resolve(OUT), '--port', String(PORT), '--strictPort',
  '--host', '127.0.0.1',
], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
// BOTH STREAMS, KEPT AND PRINTED IF THE SERVER NEVER ANSWERS. With them
// discarded, a server that refused to start was indistinguishable from one
// that was merely slow, and the script said only "never came up" — while vite
// had been printing the actual reason all along, on stdout.
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });
server.on('error', (e) => { serverLog += `spawn failed: ${e.message}\n`; });
server.on('exit', (code, sig) => { serverLog += `server exited: code=${code} signal=${sig}\n`; });
const stop = () => { try { process.kill(-server.pid, 'SIGKILL'); } catch { /* already gone */ } };
process.on('exit', stop);
process.on('SIGINT', () => { stop(); process.exit(130); });

// SIXTY SECONDS, NOT FIFTEEN. `npx vite preview` has to resolve npx before vite
// even starts, and this build is the whole app. Fifteen seconds was enough for
// the screenshot harness and not for this: the server was coming up perfectly,
// about a second after the script had given up on it and killed it.
// A TCP CONNECT, NOT A fetch(). Readiness here is "is something listening on
// this port", and asking that with an HTTP client drags in undici's proxy and
// name-resolution behaviour for a question that has nothing to do with either.
// It cost a debugging round: vite was printing its "Local: http://localhost:
// 4190/" banner while fetch() went on failing for a full sixty seconds.
const connectTo = (host) => new Promise((resolve) => {
  const sock = net.connect({ port: PORT, host });
  const done = (ok) => { sock.destroy(); resolve(ok); };
  sock.once('connect', () => done(true));
  sock.once('error', () => done(false));
  sock.setTimeout(1000, () => done(false));
});

// BOTH FAMILIES. The bind above pins the server to IPv4, so 127.0.0.1 is the
// answer in practice — but a host that answers on one family and not the other
// is exactly the failure this went red on for a day, and asking both costs a
// socket that is thrown away either way.
const canConnect = async () =>
  (await connectTo('127.0.0.1')) || (await connectTo('::1'));

async function ready() {
  for (let i = 0; i < 120; i++) {
    if (await canConnect()) return;
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('the preview server never came up'
    + (serverLog ? `\n\nit said:\n${serverLog}` : ''));
}
await ready();

console.log('\n── looking\n');
const failures = [];

for (const s of todo) {
  const url = `http://localhost:${PORT}/probe.html`
    + `?r=${encodeURIComponent(s.route)}`
    + `&t=${s.settle}`
    + (s.go ? `&go=${encodeURIComponent(s.go)}` : '')
    + (s.open ? `&open=${encodeURIComponent(s.open)}` : '')
    + `&s=${encodeURIComponent(JSON.stringify(s.sentinels))}`;
  let dom = '';
  try {
    dom = execFileSync(CHROME, [
      '--headless', '--no-sandbox', '--disable-gpu',
      '--enable-unsafe-swiftshader', '--hide-scrollbars',
      '--window-size=500,900',
      `--virtual-time-budget=${s.settle + 30000}`,
      '--dump-dom', url,
    ], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    failures.push(`${s.id}: chromium failed — ${String(e.message).split('\n')[0]}`);
    console.log(`  ✗ ${s.id.padEnd(14)} chromium failed`);
    continue;
  }

  const m = /RESULT(\{[\s\S]*?\})ENDRESULT/.exec(dom);
  if (!m) {
    failures.push(`${s.id}: the probe never reported — the page may not have loaded`);
    console.log(`  ✗ ${s.id.padEnd(14)} no result from the probe`);
    continue;
  }
  const r = JSON.parse(m[1]);

  if (!r.ok) {
    failures.push(`${s.id}: probe error — ${r.error}`);
    console.log(`  ✗ ${s.id.padEnd(14)} ${r.error}`);
    continue;
  }

  const problems = [];

  // A screen that rendered nothing is not a screen that passed. Every route
  // here draws SOME text, so an empty body means the route never resolved and
  // every other check below is vacuous.
  if (!r.bodyText || r.bodyText.length < 3) {
    problems.push('rendered nothing at all — the route did not resolve'
      + (r.errors && r.errors.length ? ` (${r.errors.join(' | ')})` : '')
      + ` [sheets=${r.sheets}, timedOut=${r.timedOut}]`);
  }
  // Deliberate crops are not overflow bugs, and one deliberate sideways
  // scroller is allowed by name.
  const real = (r.culprits || []).filter(c =>
    c.ox !== 'hidden' && c.ox !== 'clip'
    && !SCROLLS_SIDEWAYS_ON_PURPOSE.some(k => c.cls.includes(k))
    && !DRAWN_PAST_THE_EDGE.some(k => c.cls.includes(k)));
  const worst = real.length ? Math.max(...real.map(c => c.over)) : 0;
  if (worst > 1) {
    const who = real.map(c => `${c.tag}.${c.cls || '(no class)'} `
      + `overflows its own ${c.width}px box by ${c.over}px`).join('; ');
    problems.push(`content is ${worst}px too wide at ${r.viewport}px — ${who}`);
  }
  // An open panel that is shorter than what it holds is a button nobody can
  // tap. Named by card, with the two heights, so the fix is a number rather
  // than a hunt.
  if (s.open && !r.opened) {
    problems.push('no game card was opened — the check measured nothing');
  }
  for (const c of (r.clipped || [])) {
    problems.push(`${c.title}'s open panel shows ${c.shown}px of ${c.needs}px — `
      + 'its max-height cap in GamesPage.jsx clips the last button');
  }
  for (const st of r.styles) {
    if (!st.found) {
      problems.push(`${st.sel} is not on this screen to check`
        + (r.buttons ? ` (buttons seen: ${r.buttons.join(', ')})` : ''));
      continue;
    }
    if (st.value === st.forbidden) {
      problems.push(
        `${st.sel} has ${st.prop}: ${st.value}, which is the unstyled default `
        + '— its stylesheet did not load on this route',
      );
    }
  }

  if (problems.length) {
    failures.push(...problems.map(p => `${s.id}: ${p}`));
    console.log(`  ✗ ${s.id.padEnd(14)} ${problems.length} problem(s)`);
    for (const p of problems) console.log(`      ${p}`);
  } else {
    console.log(`  ✓ ${s.id.padEnd(14)} ${r.viewport}px, no overflow`
      + (r.styles.length ? `, ${r.styles.length} sentinel(s) styled` : ''));
  }
}

stop();
if (failures.length) {
  console.error(`\n✗ ${failures.length} problem(s) a browser can see and jsdom cannot.\n`);
  process.exit(1);
}
console.log(`\n✓ ${todo.length} screens: nothing off the side, every stylesheet arrived`);
