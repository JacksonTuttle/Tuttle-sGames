/**
 * css-audit.mjs — every screen loads the stylesheets it draws itself with.
 *
 * ── THE BUG THIS EXISTS TO FIND ─────────────────────────────────────────────
 *
 * A component can render `className="settings-content"` without importing the
 * stylesheet that defines .settings-content, and nothing anywhere will complain.
 * It looks fine for as long as SOMETHING ELSE in the same bundle imports that
 * file — which, while the app was one CSS bundle, was always.
 *
 * Splitting the bundle ended that. A route now ships the CSS reachable through
 * its own module graph and nothing else, so every borrowed class became a class
 * with no rules. Reported twice, a day apart, as "the friends section is all
 * weird" and then "it is better, but it is now being cut off": first the shared
 * button and list-row rules went missing, then the page padding did. Same
 * mistake, two different stylesheets, and forty-four classes in total.
 *
 * ── WHY NOTHING ELSE CATCHES IT ─────────────────────────────────────────────
 *
 * jsdom loads no stylesheets, so the whole suite is blind to it. The screenshot
 * harness has its own entry and imports every scene eagerly, so its bundle
 * always holds all the CSS — it photographs a broken build as perfect, which
 * was verified rather than assumed. The dev server has the same blind spot for
 * a different reason. Only the shipped chunking knows, and this models it.
 *
 * ── WHAT IT MODELS ──────────────────────────────────────────────────────────
 *
 * A route's chunk contains the CSS transitively imported by its module graph.
 * So for each lazily-loaded route: walk the graph, collect the stylesheets in
 * it, add the always-loaded ones, and check every class rendered by any
 * component in that graph against the result.
 *
 * A class that no stylesheet in the repo defines is skipped — that is a
 * Tailwind utility or a typo, and neither is this file's business.
 *
 *   node scripts/css-audit.mjs
 */
import fs from 'fs';
import path from 'path';

const SRC = 'src';

/**
 * The stylesheets every screen gets regardless of route.
 *
 * Golf.css is here because it is imported by src/main.jsx — see the long note
 * there about why the app's shared button and list row live under golf's name.
 */
export const GLOBAL_CSS = ['src/index.css', 'src/pages/games/golf/css/Golf.css'];

function resolveImport(fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const c of [base, `${base}.js`, `${base}.jsx`, `${base}.css`,
    path.join(base, 'index.js'), path.join(base, 'index.jsx')]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return path.relative(process.cwd(), c);
  }
  return null;
}

const importsOf = (file) => {
  const src = fs.readFileSync(file, 'utf8');
  return [...src.matchAll(/(?:from\s+|import\s+)['"]([^'"]+)['"]/g)]
    .map(m => resolveImport(file, m[1])).filter(Boolean);
};

/** Every file reachable from `entry` through relative imports. */
function graph(entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  if (!/\.(js|jsx)$/.test(entry)) return seen;
  for (const dep of importsOf(entry)) graph(dep, seen);
  return seen;
}

function classesDefined(cssPath) {
  const css = fs.readFileSync(cssPath, 'utf8');
  return new Set([...css.matchAll(/\.([a-zA-Z][a-zA-Z0-9_-]*)/g)].map(m => m[1]));
}

/**
 * Class names a file puts in a className.
 *
 * A token left ending in "-" is the stub of an interpolated name — the source
 * of `golf-difficulty-${d}` cannot say what the real classes are — so it is
 * skipped rather than reported.
 */
function classesUsed(src) {
  const out = new Set();
  for (const m of src.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{"([^"]*)"\})/g)) {
    const text = m[1] || m[2] || m[3] || '';
    for (const c of text.replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) {
      if (c && !c.endsWith('-') && /^[a-zA-Z]/.test(c)) out.add(c);
    }
  }
  return out;
}

function everyStylesheet(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) everyStylesheet(p, out);
    else if (e.name.endsWith('.css')) out.push(p);
  }
  return out;
}

/** Every class a route renders but whose stylesheet that route never loads. */
export function unstyledClasses() {
  const definedSomewhere = new Map();
  for (const p of everyStylesheet(SRC)) {
    for (const c of classesDefined(p)) {
      if (!definedSomewhere.has(c)) definedSomewhere.set(c, []);
      definedSomewhere.get(c).push(p);
    }
  }
  const globalDefined = new Set(GLOBAL_CSS.flatMap(p => [...classesDefined(p)]));

  // ── THE CHUNK BOUNDARIES ARE EVERY DYNAMIC IMPORT, NOT JUST APP'S ─────────
  //
  // The first version of this looked only at App.jsx's import() calls, and so
  // it did not check the one screen it was written to catch: FriendsPage is
  // lazy-loaded from HomePage, not from App, and a lazy import anywhere makes a
  // chunk. The audit reported a clean app while the reported bug was still on
  // the screen — and passed a sabotage that removed the very import that fixed
  // it. Scanning every file for import() is what makes it true.
  const jsFiles = [];
  (function walkJs(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== '__tests__') walkJs(p); }
      else if (/\.(js|jsx)$/.test(e.name)) jsFiles.push(p);
    }
  })(SRC);

  const routes = [...new Set(jsFiles.flatMap(f =>
    [...fs.readFileSync(f, 'utf8').matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)]
      .map(m => resolveImport(f, m[1])).filter(Boolean)))];
  routes.unshift('src/App.jsx');

  const problems = [];
  for (const route of routes) {
    const files = [...graph(route)];
    const chunkCss = files.filter(f => f.endsWith('.css'));
    const available = new Set([
      ...globalDefined,
      ...chunkCss.flatMap(p => [...classesDefined(p)]),
    ]);
    for (const f of files.filter(x => /\.jsx$/.test(x))) {
      for (const c of classesUsed(fs.readFileSync(f, 'utf8'))) {
        if (available.has(c) || !definedSomewhere.has(c)) continue;
        problems.push({ route, file: f, cls: c, definedIn: definedSomewhere.get(c) });
      }
    }
  }
  return { routes, problems };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { routes, problems } = unstyledClasses();
  console.log(`routes checked: ${routes.length}`);
  if (!problems.length) {
    console.log('✓ every route loads the CSS for every class it renders');
    process.exit(0);
  }
  const byClass = new Map();
  for (const p of problems) {
    const k = `${p.cls}  (defined in ${p.definedIn.join(', ')})`;
    if (!byClass.has(k)) byClass.set(k, new Set());
    byClass.get(k).add(`${p.route} → ${p.file}`);
  }
  console.log(`✗ ${byClass.size} classes render with no rules on some route\n`);
  for (const [cls, where] of [...byClass].sort()) {
    console.log(cls);
    for (const w of [...where].slice(0, 3)) console.log(`    ${w}`);
    if (where.size > 3) console.log(`    …and ${where.size - 3} more`);
  }
  process.exit(1);
}
