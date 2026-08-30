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
// ONE baseline for the whole repo. This gate and the CI workflow enforce the
// same rule, and before this they were about to enforce it with the same number
// typed in two files — which is the shape every drifted constant in here
// started as. See scripts/lint-gate.mjs.
import { BASELINE as LINT_BASELINE, lintCount } from './lint-gate.mjs';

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
const lint = lintCount();
if (!lint) die('could not read a problem count from eslint');
const problems = lint.total;
if (problems > LINT_BASELINE) {
  console.error(lint.out.split('\n').slice(-40).join('\n'));
  die(`lint went ${LINT_BASELINE} → ${problems}. Something new was introduced.`);
}
if (problems < LINT_BASELINE) {
  console.log(`lint ${problems} — BELOW the ${LINT_BASELINE} baseline.`);
  console.log('   Lower BASELINE in scripts/lint-gate.mjs so it cannot drift back up.');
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

// ── 2a. The browser gate ────────────────────────────────────────────────────
//
// THE SUITE ABOVE CANNOT SEE A STYLESHEET. jsdom has no layout engine and loads
// no CSS, so it was green while the friends screen went out with none of its
// rules — twice, on consecutive days, both times found by the owner on a phone
// rather than by anything here.
//
// This builds the real app with Firebase stubbed and loads every screen in a
// 390px frame in headless Chromium: is anything wider than the screen, and did
// the stylesheets arrive. It costs a couple of minutes and it is the only thing
// standing between a CSS mistake and somebody's phone. CI runs it too, but CI
// finishes after the deploy has already gone out.
step('browser check');
try {
  run('node scripts/browser-check.mjs', { stdio: 'inherit' });
} catch {
  die('the browser check failed — see above. A screen is too wide, or its CSS did not load.');
}

// ── 2b. The lockfile gate ───────────────────────────────────────────────────
//
// WHY THIS IS A GATE AND NOT A LINT RULE. The rules workflow runs `npm ci`,
// which refuses to install when package.json and package-lock.json disagree.
// So a lockfile left un-regenerated does not break anything locally, does not
// fail the suite, and does not fail lint — it breaks the ONE deploy path that
// nothing else in this repo can verify, and it breaks it silently.
//
// It happened: `eslint-plugin-sonarjs` and `jscpd` went into package.json when
// the quality tooling was added and the lockfile was never updated. Everything
// stayed green for four ships, because none of them touched firestore.rules.
// The next rules change — a fix for raids paying nothing — pushed, went red on
// `npm ci`, and would have been deployed to the site anyway by anybody who
// assumed a red workflow meant their own change was wrong.
//
// Checked here rather than by running `npm ci` because npm ci deletes
// node_modules, which is a minute of everybody's time on every ship to catch a
// mistake that is two lines of JSON to detect.
step('lockfile');
const pkgJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
const declared = { ...pkgJson.dependencies, ...pkgJson.devDependencies };
const absent = Object.keys(declared).filter(d => !lock.packages?.[`node_modules/${d}`]);
if (absent.length) {
  die([
    `package-lock.json is missing: ${absent.join(', ')}`,
    '',
    '`npm ci` refuses a lockfile that disagrees with package.json, and the',
    'firestore-rules workflow runs `npm ci`. Nothing local will tell you —',
    'the suite, the build and lint all pass without it.',
    '',
    'Fix: npm install --package-lock-only, then commit package-lock.json.',
  ].join('\n'));
}
if (lock.packages?.['']?.version !== pkgJson.version) {
  // Not fatal to npm ci on its own, but it means the lockfile was last written
  // by hand or by an older ship, which is the same smell.
  console.log(`  note: lockfile version ${lock.packages?.['']?.version} `
    + `trails package.json ${pkgJson.version} — it will be restamped below`);
}
console.log(`  ✓ ${Object.keys(declared).length} declared packages all present in the lockfile`);

// ── 2c. The performance budget ──────────────────────────────────────────────
//
// Runs before the version is bumped, so a bundle regression stops the ship
// rather than being discovered after it is live on everybody's phone. It costs
// about twenty seconds — it does its own build with sourcemaps, which is the
// only way to name the module that did it instead of just the number.
step('performance budget');
try {
  console.log(run('node scripts/perf-budget.mjs').trim());
} catch (e) {
  console.error(`${e.stdout || ''}${e.stderr || ''}`.trim());
  die('the first load is over budget — see scripts/lib/bundleBudget.mjs');
}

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

// ── 8. The shared UI primitives are in the stylesheet EVERY screen loads ─────
//
// This checks the artifact, because the artifact is where the bug was.
//
// .golf-btn, .golf-player-item and friends are the app's button and list row
// despite the name — Friends, the Shop, My Stats and about thirty other screens
// draw themselves with them. They live in Golf.css, every GAME screen imports
// that directly, and while the app was one CSS bundle the non-game screens got
// them for free. Splitting the bundle moved Golf.css into a lazily-loaded route
// chunk and those screens went unstyled: rows stacked, avatars at full width,
// buttons as bare pills. It shipped, and survived a release, because opening
// any card game pulls the chunk in and fixes it for the rest of the session.
//
// NOTHING ELSE HERE COULD HAVE CAUGHT IT. jsdom loads no stylesheets, so the
// suite was green. The screenshot harness has its own entry and imports every
// scene eagerly, so its bundle always contains all the CSS — shooting the
// broken build produces a byte-identical picture, which was tried. Only the
// real built stylesheet knows.
step('shared CSS is globally loaded');
const cssFiles = run('git ls-tree -r origin/gh-pages --name-only').split('\n')
  .filter(f => /assets\/index-.*\.css$/.test(f));
if (!cssFiles.length) die('no index-*.css on gh-pages — cannot check the shared CSS');
const globalCss = cssFiles.map(f => {
  try { return run(`git show origin/gh-pages:${f}`); } catch { return ''; }
}).join('');
const REQUIRED = ['.golf-btn', '.golf-player-item', '.golf-modal', '.golf-info'];
const missingCss = REQUIRED.filter(sel => !globalCss.includes(sel));
if (missingCss.length) {
  die(
    `the always-loaded stylesheet is missing ${missingCss.join(', ')}.\n\n`
    + 'Every non-game screen — Friends, the Shop, My Stats, the confirm modal —\n'
    + 'renders with these classes and will come up unstyled for anyone who does\n'
    + 'not open a game first. src/main.jsx must import Golf.css, AFTER index.css.',
  );
}
console.log(`  ✓ ${REQUIRED.join(', ')} present`);

console.log(`\n✓ ${version} is live on gh-pages`);
console.log('  Now send a PushNotification — the owner is on a phone, not watching this.');
