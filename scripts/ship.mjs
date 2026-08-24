#!/usr/bin/env node
/**
 * ship.mjs — the whole "make it go live" ritual, as one command.
 *
 * ── WHY ─────────────────────────────────────────────────────────────────────
 *
 * Every change in this repo ends the same way: full suite, lint against a
 * baseline, bump the version, commit, push, deploy, prove it landed. That is
 * eight steps and about five minutes, it is identical every time, and a step
 * skipped is invisible until somebody's phone is showing an old build or a
 * screen is asking for a permission the database was never told to grant.
 *
 * ── THE TWO GATES THAT ARE NOT OPTIONAL ─────────────────────────────────────
 *
 * LINT IS COMPARED TO A BASELINE, NOT TO ZERO. There are 149 pre-existing
 * problems and fixing them is not this change's job — but going ABOVE 149
 * always means the change introduced something, most often a component file
 * that started exporting a constant. A plain `eslint .` exits non-zero either
 * way and so tells you nothing.
 *
 * FIRESTORE RULES DEPLOY SEPARATELY. `npm run deploy` publishes the site and
 * does not touch Firebase; rules go through a path-filtered GitHub workflow.
 * Shipping a site that depends on rules which have not landed is a live app
 * throwing permission errors. So if `firestore.rules` is in the diff, this
 * refuses to deploy until it is told the workflow is green.
 *
 *   node scripts/ship.mjs --level patch -m "$(cat msg.txt)"
 *   node scripts/ship.mjs --level minor -m "..." --rules-green
 *   node scripts/ship.mjs --check          # gates only, change nothing
 */
import { execFileSync, execSync } from 'child_process';
import fs from 'fs';

const LINT_BASELINE = 149;

const args = process.argv.slice(2);
const has = (f) => args.includes(`--${f}`);
const flag = (f, d) => { const i = args.indexOf(`--${f}`); return i >= 0 ? args[i + 1] : d; };
/** `-m` as well as `--message`, because `-m` is what everybody's fingers type
 *  and a message silently not being picked up ends in an empty commit. */
const dashM = args.indexOf('-m');
const message = dashM >= 0 ? args[dashM + 1] : flag('message', null);
const level = flag('level', 'patch');
const checkOnly = has('check');

const run = (cmd, opts = {}) =>
  execSync(cmd, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
const step = (s) => console.log(`\n── ${s}`);
const die = (s) => { console.error(`\n✗ ${s}`); process.exit(1); };

if (!checkOnly && !message) die('no commit message — pass -m "..." or --check');

// ── 1. Lint, against the baseline rather than against zero ──────────────────
step('lint');
let lintOut = '';
try { lintOut = run('npx eslint .'); }
catch (e) { lintOut = `${e.stdout || ''}${e.stderr || ''}`; }
const found = /✖ (\d+) problems/.exec(lintOut);
if (!found) die(`could not read a problem count from eslint:\n${lintOut.slice(-800)}`);
const problems = Number(found[1]);
if (problems > LINT_BASELINE) {
  console.error(lintOut.split('\n').slice(-40).join('\n'));
  die(`lint went ${LINT_BASELINE} → ${problems}. Something new was introduced.`);
}
if (problems < LINT_BASELINE) {
  console.log(`lint ${problems} — BELOW the ${LINT_BASELINE} baseline.`);
  console.log('   Lower the LINT_BASELINE in this file so it cannot drift back up.');
} else {
  console.log(`lint ${problems} — at baseline`);
}

// ── 2. The suite ────────────────────────────────────────────────────────────
step('tests');
let testOut = '';
try { testOut = run('npx vitest run --silent'); }
catch (e) {
  console.error(`${e.stdout || ''}${e.stderr || ''}`.split('\n').slice(-40).join('\n'));
  die('tests failed');
}
const counts = /Tests\s+(\d+) passed/.exec(testOut);
console.log(counts ? `${counts[1]} tests passed` : testOut.split('\n').slice(-6).join('\n'));

// ── 3. The rules gate ───────────────────────────────────────────────────────
const changed = run('git status --porcelain').split('\n')
  .map(l => l.slice(3).trim()).filter(Boolean);
const touchesRules = changed.some(f => f.includes('firestore.rules'));
if (touchesRules && !has('rules-green')) {
  die([
    'firestore.rules is in this change.',
    '',
    '"npm run deploy" does NOT deploy rules — the workflow',
    '.github/workflows/deploy-firestore-rules.yml does, and it runs on push.',
    'Push first, WAIT FOR IT TO GO GREEN, then re-run with --rules-green.',
    'Shipping the site first means a live app asking for permissions the',
    'database has not been told to grant.',
  ].join('\n'));
}

if (checkOnly) { console.log('\n✓ gates passed (nothing changed)'); process.exit(0); }

// ── 4. Version ──────────────────────────────────────────────────────────────
step('version');
const pkgPath = 'package.json';
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const parts = pkg.version.split('.').map(Number);
if (parts.length !== 4 || parts.some(Number.isNaN)) {
  die(`version "${pkg.version}" is not major.minor.patch.build`);
}
const idx = { major: 0, minor: 1, patch: 2, build: 3 }[level];
if (idx === undefined) die(`--level must be major, minor, patch or build`);
parts[idx] += 1;
for (let i = idx + 1; i < parts.length; i++) parts[i] = 0;
const version = parts.join('.');
// A targeted replace rather than a re-serialise: rewriting the whole file
// reformats it and buries the one line that changed in a wall of diff.
fs.writeFileSync(pkgPath,
  fs.readFileSync(pkgPath, 'utf8').replace(`"version": "${pkg.version}"`, `"version": "${version}"`));
console.log(`${pkg.version} → ${version}`);

// ── 5. Commit and push ──────────────────────────────────────────────────────
step('commit and push');
run('git add -A');
execFileSync('git', ['commit', '-q', '-F', '-'], { input: message, stdio: ['pipe', 'inherit', 'inherit'] });
console.log(run('git log --oneline -1').trim());
run('git push -u origin main', { stdio: 'inherit' });

// ── 6. Deploy ───────────────────────────────────────────────────────────────
step('deploy');
run('npm run deploy', { stdio: 'inherit' });

// ── 7. Prove it landed ──────────────────────────────────────────────────────
// THE ONLY HONEST CHECK AVAILABLE. The repo is private and the agent proxy
// returns 403 for the live domain, so "I fetched the site" is not a thing that
// can happen here. What can be proved is that the built bundle now sitting on
// the gh-pages branch carries this version.
step('verify on gh-pages');
run('git fetch origin gh-pages -q');
const files = run('git ls-tree -r origin/gh-pages --name-only').split('\n')
  .filter(f => /assets\/.*\.js$/.test(f));
const landed = files.some(f => {
  try { return run(`git show origin/gh-pages:${f}`).includes(version); }
  catch { return false; }
});
if (!landed) die(`${version} is not in any bundle on gh-pages — the deploy did not land`);

console.log(`\n✓ ${version} is live on gh-pages`);
console.log('  Now send a PushNotification — the owner is on a phone, not watching this.');
