#!/usr/bin/env node
/**
 * orphans.mjs — exported code that nothing calls, and the tests that guard it.
 *
 * ── WHY ─────────────────────────────────────────────────────────────────────
 *
 * This repo's named recurring failure is "a test that passes with the fix
 * removed". There is a whole class of those that no amount of reading a test
 * file will reveal, because the test is CORRECT — it is just aimed at a
 * function no screen calls.
 *
 * Two were found the day this script was written:
 *
 *   scoreLabel   in dailyGolf/utils/scoring.js — eight assertions, no
 *                importers. Both golf games rendered the end-of-hole popup
 *                from their own hand-written copy of the same ternary, so
 *                breaking either copy failed nothing and changing the tested
 *                one changed no pixel on any screen.
 *   isValidPath  in wordHunt/utils/gameLogic.js — twenty assertions, no
 *                callers. The game built the trace one tile at a time and
 *                scored whatever came out, on a round that pays coins.
 *
 * Neither looked wrong. Both were green. The only way to see them is to ask
 * the question this script asks.
 *
 * ── WHAT COUNTS AS AN ORPHAN ────────────────────────────────────────────────
 *
 * An export whose name appears exactly ONCE in its own file — the declaration
 * — and nowhere else in src/ outside __tests__.
 *
 * The "once in its own file" part is what makes the list worth reading. Plenty
 * of helpers are exported purely so a test can reach them while the production
 * caller is a few lines below in the same module: isBlackjack, settleRound and
 * dealerShouldHit are all like that, and a scan without this rule reported 231
 * names, most of them fine. With it, 69 — and the ones that matter are visible.
 *
 *   node scripts/orphans.mjs             # both lists
 *   node scripts/orphans.mjs --tested    # just the dangerous half
 */
import fs from 'fs';
import path from 'path';

const args = process.argv.slice(2);
const only = (n) => args.includes(`--${n}`);
const all = !args.some(a => a.startsWith('--'));

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(js|jsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

const every = walk('src');
const source = every.filter(f => !f.includes('__tests__'));
const tests = every.filter(f => f.includes('__tests__'));
const text = Object.fromEntries(every.map(f => [f, fs.readFileSync(f, 'utf8')]));

const rows = [];
for (const f of source) {
  const s = text[f];
  const names = new Set();
  for (const m of s.matchAll(/^export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of s.matchAll(/^export\s+(?:const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);

  for (const name of names) {
    const word = () => new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`);
    // More than one mention in its own file means something below it calls it.
    if ((s.match(new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`, 'g')) || []).length > 1) continue;
    if (source.some(o => o !== f && word().test(text[o]))) continue;
    const testFiles = tests.filter(o => word().test(text[o]));
    rows.push({ f: f.replace(/\\/g, '/'), name, testFiles });
  }
}

/**
 * A CONSTANT exported only for a test is usually fine and often deliberate:
 * about a dozen of them exist so a test can assert the app's cap matches the
 * ceiling in firestore.rules, which is exactly the cross-check that keeps the
 * two from drifting. A FUNCTION exported only for a test is the dangerous
 * shape — it means the logic under test is not the logic that runs.
 */
const isConstant = (n) => /^[A-Z][A-Z0-9_]*$/.test(n);

const tested = rows.filter(r => r.testFiles.length);
const dead = rows.filter(r => !r.testFiles.length);
const testedFns = tested.filter(r => !isConstant(r.name));
const testedConsts = tested.filter(r => isConstant(r.name));

if (all || only('tested')) {
  console.log(`\n── TESTED, AND CALLED BY NOTHING: ${testedFns.length} functions`);
  console.log('   The scoreLabel shape. Read every one of these.\n');
  for (const r of testedFns) {
    console.log(`  ${r.name.padEnd(26)} ${r.f}`);
    for (const t of r.testFiles) console.log(`  ${''.padEnd(26)}   ← ${t}`);
  }
  console.log(`\n  (plus ${testedConsts.length} exported CONSTANTS in the same position — usually`);
  console.log('   deliberate: a test asserting the app cap matches firestore.rules.)');
}

if (all || only('dead')) {
  console.log(`\n── EXPORTED AND USED NOWHERE AT ALL: ${dead.length}\n`);
  for (const r of dead) console.log(`  ${r.name.padEnd(26)} ${r.f}`);
  console.log('\n  Dead until proven otherwise. Check each before deleting — a name');
  console.log('  reached only through a string, or only from a test that mocks the');
  console.log('  module, will show up here too.');
}
