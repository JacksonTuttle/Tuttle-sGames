#!/usr/bin/env node
/**
 * shots.mjs — a photograph of every game, taken from the games themselves.
 *
 * ── WHY IT EXISTS ───────────────────────────────────────────────────────────
 *
 * The README needed a picture of each game and there was no way to take one.
 * The app is behind a sign-in, half the screens want a room with other people
 * in it, and three of the games are WebGL — so scripts/shot.mjs, which inlines
 * static markup and the built CSS, cannot reach them: a Three.js scene is not
 * HTML until something has run it.
 *
 * This builds the harness in screenshots/, serves it, and drives a real browser
 * at it. SwiftShader does the WebGL in software, so the 3D shots are the actual
 * renderer drawing the actual course.
 *
 *   node scripts/shots.mjs              # everything, into docs/screens
 *   node scripts/shots.mjs golf racer   # just those
 *
 * ── WHAT MAKES THESE HONEST ─────────────────────────────────────────────────
 *
 * Every scene mounts the REAL component with the REAL data — holes from the
 * shipped course pool, tracks from the shipped catalogue, a Blackjack table
 * dealt by the same dealRound() the game uses. Nothing is redrawn for the
 * camera. If a picture looks wrong, the game looks wrong, and that has already
 * been useful: the first golf shot came out photographed from under the
 * terrain, which was a harness bug, and the first casino shots came out sliced
 * down the right-hand edge, which was this script's.
 *
 * ── 500 WIDE, WHICH IS AS NARROW AS CHROMIUM GOES ───────────────────────────
 *
 * --window-size=390 does not give a 390px viewport: headless clamps to 500 and
 * the screenshot becomes a 390px CROP of a 500px layout. Pinning html/body does
 * not help either, because several screens use 100vw or position:fixed and
 * measure the visual viewport. Every mobile breakpoint in this app is
 * max-width:600, so 500 is still the phone layout — just a large phone.
 */
import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const CHROME = process.env.CHROME_BIN
  || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const PORT = 4180;
const OUT = 'docs/screens';
const WIDTH = 500;

/**
 * Every scene, and what it takes to get to something worth looking at.
 *
 * `go` presses buttons by their label — the card games open on a setup form and
 * the idle games on a walkthrough, and a picture of either is a picture of a
 * menu. `wait` is virtual-time milliseconds, which Chromium burns as fast as it
 * can: the 3D scenes need enough of it for the physics to move a car off the
 * line and for the first frames to settle.
 */
const SCENES = [
  { id: 'golf', file: 'golf', h: 620, wait: 15000, alt: '3D mini golf — a par 4 with a dogleg, bunker and trees' },
  { id: 'racer', file: 'racer', h: 620, wait: 9000, alt: 'Daily Racer — the start line under the gantry' },
  { id: 'grandprix', file: 'grandprix', h: 760, wait: 16000, go: 'Start', alt: 'Grand Prix — four cars on the grid with live standings' },
  { id: 'wordhunt', file: 'wordhunt', h: 760, wait: 11000, go: 'Play for Fun', alt: 'Word Hunt — the letter grid' },
  { id: 'cardgolf', file: 'cardgolf', h: 760, wait: 15000, go: 'Start Game', alt: 'Card Golf — a dealt table against an AI' },
  { id: 'fivecrowns', file: 'fivecrowns', h: 760, wait: 15000, go: 'Start Game', alt: 'Five Crowns — a dealt hand' },
  { id: 'blackjack', file: 'blackjack', h: 760, wait: 12000, alt: 'Blackjack — a live table with two seats dealt' },
  // `go: '25'` presses the 25 chip, because an empty betting panel does not
  // show what it is for: the stack, the running total and the Clear button all
  // appear only once something is down. No other button on this screen has "25"
  // in its label — "21+3" and "Place Bet (0)" do not — so the match is safe.
  { id: 'blackjackbet', file: 'blackjack-betting', h: 900, wait: 12000, go: '25', alt: 'Blackjack — placing a bet: chip selector, running total and side bets' },
  { id: 'friendstats', file: 'friends-stats', h: 820, wait: 6000, go: 'Stats', alt: 'Friends — the stats tab' },
  { id: 'friends', file: 'friends', h: 820, wait: 6000, alt: 'Friends — the list, with live status and unread badges' },
  { id: 'verifyemail', file: 'verify-email', h: 700, wait: 5000, alt: 'Confirm your email — the screen a new account waits on' },
  { id: 'privacy', file: 'privacy', h: 900, wait: 6000, alt: 'The privacy policy, including what deleting an account removes' },
  { id: 'dms', file: 'dm-chat', h: 760, wait: 6000, alt: 'Direct messages — a conversation with a friend' },
  { id: 'slots', file: 'slots', h: 760, wait: 9000, alt: 'Slots — the reels, jackpot banner and bet controls' },
  { id: 'roulette', file: 'roulette', h: 760, wait: 9000, alt: 'Roulette — the wheel and the betting cloth' },
  { id: 'craps', file: 'craps', h: 760, wait: 9000, alt: 'Craps — the table layout' },
  { id: 'tycoon', file: 'tycoon', h: 760, wait: 12000, go: 'Skip', alt: 'Turtle Traveler Tycoon — hatching and naming a turtle' },
  { id: 'warfare', file: 'warfare', h: 470, wait: 6000, alt: "Turtle Warfare — every defence's range drawn at once" },
];

const wanted = process.argv.slice(2);
const todo = wanted.length ? SCENES.filter(s => wanted.includes(s.id)) : SCENES;
if (!todo.length) {
  console.error(`no such scene. try: ${SCENES.map(s => s.id).join(', ')}`);
  process.exit(1);
}

fs.mkdirSync(OUT, { recursive: true });

console.log('── building the harness');
execFileSync('npx', ['vite', 'build', '--config', 'vite.shots.config.js'], { stdio: 'inherit' });

console.log(`\n── serving on :${PORT}`);
const server = spawn('npx', [
  'vite', 'preview', '--config', 'vite.shots.config.js',
  '--outDir', path.resolve('dist-shots'), '--port', String(PORT), '--strictPort',
], { stdio: 'ignore', detached: false });

// Killed on every exit path, including a throw — a preview server left running
// holds the port and the next run fails with --strictPort for a reason that
// has nothing to do with the next run.
const stop = () => { try { server.kill(); } catch { /* already gone */ } };
process.on('exit', stop);
process.on('SIGINT', () => { stop(); process.exit(130); });

/** Wait for the server rather than guessing at a sleep. */
async function ready() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://localhost:${PORT}/`);
      if (r.ok) return;
    } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('the preview server never came up');
}

await ready();

console.log('\n── shooting\n');
let failed = 0;
for (const s of todo) {
  const out = path.resolve(OUT, `${s.file}.png`);
  const url = `http://localhost:${PORT}/?s=${s.id}`
    + (s.go ? `&go=${encodeURIComponent(s.go)}` : '');
  try {
    execFileSync(CHROME, [
      '--headless', '--no-sandbox', '--disable-gpu',
      // SwiftShader is what makes the 3D games photographable at all — it does
      // real WebGL on the CPU, with no GPU present.
      '--enable-unsafe-swiftshader',
      '--hide-scrollbars',
      `--window-size=${WIDTH},${s.h}`,
      `--virtual-time-budget=${s.wait}`,
      `--screenshot=${out}`, url,
    ], { stdio: 'ignore', timeout: 120000 });
    const kb = Math.round(fs.statSync(out).size / 1024);
    // A tiny PNG is a blank screen. Worth flagging rather than leaving somebody
    // to notice it in the README later.
    console.log(`  ${kb < 12 ? '?' : '✓'} ${s.id.padEnd(12)} ${String(kb).padStart(4)} kB`
      + (kb < 12 ? '   — suspiciously small, look at it' : ''));
  } catch (e) {
    failed += 1;
    console.log(`  ✗ ${s.id.padEnd(12)} ${e.message.split('\n')[0]}`);
  }
}

stop();
console.log(`\n${todo.length - failed}/${todo.length} into ${OUT}/`);
process.exit(failed ? 1 : 0);
