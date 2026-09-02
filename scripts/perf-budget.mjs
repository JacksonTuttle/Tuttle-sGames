#!/usr/bin/env node
/**
 * perf-budget.mjs — how much a phone downloads before the app can show
 * anything, and a gate that stops it creeping back up.
 *
 * ── THE PROBLEM THIS EXISTS FOR ─────────────────────────────────────────────
 *
 * Nothing in this repo could see the app getting slower. The suite is green
 * whatever the bundle weighs, lint has no opinion about it, and browser-check
 * asks whether anything overflows at 390px, not what it cost to get there. So
 * the first load grew for months, invisibly, and the way it grew was never a
 * decision anybody made:
 *
 *   - golfTournament.js named the daily-golf course catalogue as a DEFAULT
 *     ARGUMENT. Nothing in the app ever took that default — the one real caller
 *     passes the holes explicitly — but the import is not conditional on the
 *     default being used, so every phone downloaded ~180kB of hole data to look
 *     at the home screen.
 *
 *   - DailyChallenges is on the home screen and statically imported the loot
 *     box opener, which imports the reward preview, which imports the turtle
 *     simulation and every piece of gear art in the game. Nobody sees any of it
 *     until they open a box.
 *
 * Both were one import each. Both cost everybody, every launch. Neither was
 * visible in any single file — you can only see them from the shape of the
 * whole graph, which is what this measures.
 *
 * ── WHY A RATCHET AND NOT A SCORE ───────────────────────────────────────────
 *
 * Same argument as the lint gate. A Lighthouse number describes the experience
 * better and gates it far worse: it moves run to run and with whatever machine
 * CI is given, and a number that moves on its own is one people learn to
 * ignore. Bytes on the critical path are exactly reproducible from a build, so
 * they can fail a build on the day a regression lands rather than a month later
 * when somebody notices the app feels slow.
 *
 * ── WHY IT BUILDS ITS OWN COPY ──────────────────────────────────────────────
 *
 * With sourcemaps, into a temporary directory. The map is the only honest way
 * to ask WHICH MODULES ended up in the entry chunk, and that question is the
 * useful half of this tool: the byte count says the app got heavier, the module
 * list says which import did it. Shipping sourcemaps to gh-pages to get the
 * same answer would publish the source of a private repo, so it builds its own.
 *
 * The `//# sourceMappingURL=` comment is stripped before measuring, so the
 * number is the byte-for-byte size of what a real build publishes rather than
 * "near enough".
 *
 *   node scripts/perf-budget.mjs            # gate: exits 1 over budget
 *   node scripts/perf-budget.mjs --report   # print the entry's biggest modules
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { BUDGET_BYTES, FORBIDDEN_IN_ENTRY, fmt } from './lib/bundleBudget.mjs';

const report = process.argv.includes('--report');

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-budget-'));
try {
  execFileSync('npx', ['vite', 'build', '--sourcemap', '--outDir', out, '--emptyOutDir'], {
    stdio: ['ignore', 'ignore', 'pipe'],
    encoding: 'utf8',
  });
} catch (e) {
  console.error(`✗ the build failed, so there is nothing to measure\n${e.stderr || e.message}`);
  process.exit(1);
}

const assets = path.join(out, 'assets');
const files = fs.readdirSync(assets);
const one = (re, what) => {
  const hit = files.filter(f => re.test(f));
  if (hit.length !== 1) {
    console.error(`✗ expected exactly one ${what}, found ${hit.length} — did the chunking change?`);
    process.exit(1);
  }
  return path.join(assets, hit[0]);
};

const jsPath = one(/^index-[^.]+\.js$/, 'entry chunk');
const cssPath = one(/^index-[^.]+\.css$/, 'entry stylesheet');

/** Measure what a REAL build publishes: the same bytes without the map link. */
const stripMapLink = (s) => s.replace(/\n?\/\/# sourceMappingURL=.*$/, '');
const gz = (text) => zlib.gzipSync(Buffer.from(text), { level: 9 }).length;

const jsBytes = gz(stripMapLink(fs.readFileSync(jsPath, 'utf8')));
const cssBytes = gz(fs.readFileSync(cssPath, 'utf8'));
const total = jsBytes + cssBytes;

const map = JSON.parse(fs.readFileSync(`${jsPath}.map`, 'utf8'));
const entryModules = map.sources.map(s => s.replace(/^.*\/src\//, 'src/'));

if (report) {
  const by = {};
  map.sources.forEach((s, i) => {
    const len = (map.sourcesContent?.[i] || '').length;
    let k = s.replace(/^.*node_modules\//, 'node_modules/');
    if (k.startsWith('node_modules/')) {
      const p = k.split('/');
      k = `node_modules/${p[1][0] === '@' ? `${p[1]}/${p[2]}` : p[1]}`;
    } else k = k.replace(/^.*\/src\//, 'src/');
    by[k] = (by[k] || 0) + len;
  });
  console.log('\nwhat is in the entry chunk, by original source size:\n');
  for (const [k, v] of Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 25)) {
    console.log(`  ${fmt(v).padStart(9)}  ${k}`);
  }
  console.log('');
}

console.log(`entry js  ${fmt(jsBytes)} gzipped`);
console.log(`entry css ${fmt(cssBytes)} gzipped`);
console.log(`first load ${fmt(total)} — budget ${fmt(BUDGET_BYTES)}`);
if (process.env.PERF_EXACT) console.log(`exact ${total} vs ${BUDGET_BYTES} (${total - BUDGET_BYTES})`);

let failed = false;

/**
 * The named modules first, because when both checks fail this one says WHY and
 * the byte count only says how much.
 */
const smuggled = FORBIDDEN_IN_ENTRY
  .map(name => ({ name, hits: entryModules.filter(m => m.includes(name)) }))
  .filter(x => x.hits.length);

if (smuggled.length) {
  failed = true;
  console.error('\n✗ modules that must not be on the critical path are back in the entry chunk:');
  for (const { name, hits } of smuggled) {
    console.error(`    ${name}\n      as: ${hits.join(', ')}`);
  }
  console.error([
    '',
    'Something on the home screen now imports these statically. Note that ONE',
    'remaining static path is enough — deferring an import in one file does',
    'nothing while another file still imports the same module eagerly.',
    '',
    'To find the path:  node scripts/perf-budget.mjs --report',
  ].join('\n'));
}

if (total > BUDGET_BYTES) {
  failed = true;
  console.error(`\n✗ the first load is ${fmt(total - BUDGET_BYTES)} over budget.`);
  console.error('  Every player waits for this on every launch, on mobile data.');
  console.error('  node scripts/perf-budget.mjs --report  shows what is in there.');
}

if (!failed && total < BUDGET_BYTES - 4096) {
  console.log(`\n  ${fmt(BUDGET_BYTES - total)} UNDER budget.`);
  console.log(`  Lower BUDGET_BYTES in scripts/lib/bundleBudget.mjs to ${Math.ceil(total / 1024) + 2}kB`);
  console.log('  — the gate is one-directional, so a stale ceiling silently');
  console.log('  re-opens the room this change just cleared.');
}

fs.rmSync(out, { recursive: true, force: true });
if (failed) process.exit(1);
console.log('\n✓ within budget');
