#!/usr/bin/env node
/**
 * quality.mjs — the code-quality report, as one command.
 *
 * ── WHY THIS AND NOT SONARQUBE ──────────────────────────────────────────────
 *
 * SonarQube was the ask, and it is the wrong shape for this repo rather than
 * the wrong idea. It is a SERVER: a Java process, a PostgreSQL database and a
 * web UI that has to be hosted somewhere and kept running to be worth
 * anything. This project has no server of its own — it is a static site on
 * GitHub Pages with Firestore behind it — and the person who reads its output
 * does so on a phone. Standing one up would mean an instance that is either
 * paid for forever or gone by tomorrow, to tell us things we can be told here.
 *
 * WHAT IT ACTUALLY RUNS IS SONAR'S OWN ANALYSIS. `eslint-plugin-sonarjs` is
 * published by SonarSource and is the same JavaScript rule set SonarQube
 * applies — cognitive complexity, duplicated branches, dead stores, the lot.
 * So this is not an approximation of Sonar; it is Sonar's rules without Sonar's
 * infrastructure. `jscpd` covers the other half, the copy-paste detector, which
 * is the part of SonarQube people actually miss.
 *
 * ── IT REPORTS, IT DOES NOT GATE ────────────────────────────────────────────
 *
 * `npm run lint` is the gate and is held at a baseline (see ship.mjs). This is
 * deliberately not: there are hundreds of Sonar findings in here, most of them
 * nested ternaries in JSX and Math.random in games that are not cryptography,
 * and a gate that fires on those would be turned off within a week. A number
 * that goes up or down between commits is worth more than a wall that gets
 * climbed over.
 *
 *   npm run quality              # everything
 *   npm run quality -- --size    # just the file-length table
 *   npm run quality -- --orphans # just the exported-but-uncalled list
 */
import { execFileSync, execSync } from 'child_process';

/**
 * The line count above which a file is worth LOOKING at. Not a limit — several
 * files in here are legitimately longer (a hole table is not improved by being
 * six hole tables) and the report says which and why.
 */
const REVIEW_AT = 500;

const args = process.argv.slice(2);
const only = (name) => args.includes(`--${name}`);
const all = !args.some(a => a.startsWith('--'));
const run = (cmd) => {
  try { return execSync(cmd, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); }
  catch (e) { return `${e.stdout || ''}${e.stderr || ''}`; }
};
const head = (s) => console.log(`\n── ${s}\n`);

/**
 * Files that are long and are SUPPOSED to be, each with the reason.
 *
 * Without this the size report is a list somebody scrolls past, because the
 * three biggest entries never move and never should. Naming them turns the
 * rest of the list into a to-do.
 */
const BY_DESIGN = {
  'src/pages/games/dailyGolf/utils/courses/generated.js':
    'hole data — one array, and its ORDER is what decides every past daily',
  'src/pages/games/dailyGolf/utils/courses/gimmicks.js':
    'hole data — same',
  'src/pages/games/dailyGolf/utils/courses/expansionTwo.js':
    'hole data — same',
  'src/pages/games/dailyGolf/utils/courses/expansionPool.js':
    'hole data — same',
  'src/pages/games/dailyRacer/utils/tracks.js':
    'the track catalogue — data, one export',
};

if (all || only('size')) {
  head(`files over ${REVIEW_AT} lines`);
  const files = run("git ls-files 'src/**/*.js' 'src/**/*.jsx'")
    .split('\n').filter(f => f && !f.includes('__tests__'));
  const rows = files
    .map(f => ({ f, n: run(`wc -l < "${f}"`).trim() | 0 }))
    .filter(r => r.n > REVIEW_AT)
    .sort((a, b) => b.n - a.n);
  for (const r of rows) {
    const why = BY_DESIGN[r.f];
    console.log(`${String(r.n).padStart(6)}  ${r.f}${why ? `\n        └─ by design: ${why}` : ''}`);
  }
  console.log(`\n  ${rows.length} files over ${REVIEW_AT} lines `
    + `(${rows.filter(r => BY_DESIGN[r.f]).length} of them by design)`);
}

if (all || only('sonar')) {
  head("SonarSource's own rules (eslint-plugin-sonarjs)");
  const json = run('npx eslint -c eslint.sonar.config.js src -f json');
  let data = [];
  try { data = JSON.parse(json.slice(json.indexOf('['))); }
  catch { console.log('  could not parse eslint output — is eslint.sonar.config.js present?'); }
  const counts = {};
  for (const f of data) {
    for (const m of f.messages) {
      if (m.ruleId?.startsWith('sonarjs')) counts[m.ruleId] = (counts[m.ruleId] || 0) + 1;
    }
  }
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  for (const [rule, n] of rows) console.log(`${String(n).padStart(6)}  ${rule}`);
  console.log(`\n  ${rows.reduce((s, r) => s + r[1], 0)} findings`);
  // The two that actually mean "this file is hard to work in". The rest are
  // mostly nested ternaries in JSX and Math.random in games that are not
  // cryptography, and they are noise for this repo's purposes.
  const worth = (counts['sonarjs/cognitive-complexity'] || 0);
  console.log(`  ${worth} of them are cognitive-complexity — the ones this repo cares about`);
}

if (all || only('dupes')) {
  head('copy-paste (jscpd)');
  console.log(run('npx jscpd src --ignore "src/__tests__/**" '
    + '--min-lines 25 --min-tokens 120 --reporters console --silent').trim());
}

if (all || only('orphans')) {
  head('exported, tested, and called by nothing');
  console.log(run('node scripts/orphans.mjs --tested').trim());
}

if (all) {
  head('what to do with this');
  console.log([
    '  The orphan list is the one to act on first. An exported FUNCTION that',
    '  nothing calls, with tests against it, means the logic under test is not',
    '  the logic that runs — this repo has shipped that twice (scoreLabel,',
    '  isValidPath). Either wire it up or delete it and its tests.',
    '',
    '  The size table is a list to REVIEW, not a limit to enforce. A file earns',
    '  its length if the thing it holds is genuinely one thing; it does not if',
    '  it holds four unrelated ones. `by design` entries are settled.',
    '',
    '  cognitive-complexity points at functions worth breaking up. The other',
    '  Sonar rules are informational here — see the header of this file.',
    '',
    '  jscpd finding a NEW clone is the one number worth reacting to: it means',
    '  something was copied rather than shared, and in this repo the rule that',
    '  gets copied is usually a price or a payout.',
  ].join('\n'));
}
