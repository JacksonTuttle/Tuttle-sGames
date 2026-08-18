/**
 * repoIntegrity.test.js — every file the code imports is actually in the repo,
 * under exactly that name.
 *
 * THE BUG THIS EXISTS FOR, and it is a nasty one because it is invisible on the
 * machine where the code was written.
 *
 * GamesPage.jsx imported `./css/GamesPage.css`. The file committed to git was
 * `Gamespage.css` — lowercase p. What bridged the two was an untracked SYMLINK
 * sitting in the working tree, which somebody had added to `.git/info/exclude`
 * so it would not show up in `git status`. Locally everything worked: the tests
 * passed, the build passed, the site deployed. The repository could not be
 * cloned and built by anybody, including CI.
 *
 * It stayed hidden for months because no test imported GamesPage. The moment
 * one did, the rules-deploy workflow went red — and it went red on a commit
 * carrying a Firestore rules change, so the thing actually blocked was a
 * security rule, not a stylesheet.
 *
 * WHY A TEST AND NOT JUST A RENAME. The rename fixes today's instance; nothing
 * stops the next one. Every mechanism that hides this — a case-only mismatch on
 * a case-insensitive filesystem, a stray symlink, a file that was never `git
 * add`ed — has the same signature: the import resolves from the working tree
 * and does not exist in the index. That is exactly what is checked here, and it
 * is checked against `git ls-files` rather than against the disk, because the
 * disk is the thing that is lying.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });

/** Everything git knows about, including a rename staged but not yet committed
 *  — otherwise fixing one of these could not be verified before committing it. */
function trackedFiles() {
  const tracked = new Set(git('ls-files').split('\n').filter(Boolean));
  // Staged work counts, so `git add` is enough to ask "would a fresh clone of
  // what I am about to commit build". Without this the check fires on every
  // new file in a feature that is not finished yet, which is noise — and a
  // guard that cries wolf during ordinary work is one people learn to ignore,
  // which is precisely how the case it exists for got through.
  for (const line of git('diff', '--cached', '--name-status').split('\n')) {
    const parts = line.split('\t');
    if (!parts[0]) continue;
    if (parts[0].startsWith('R') && parts.length >= 3) {
      tracked.delete(parts[1]);
      tracked.add(parts[2]);
    } else if (parts[0].startsWith('A') && parts.length >= 2) {
      tracked.add(parts[1]);
    } else if (parts[0].startsWith('D') && parts.length >= 2) {
      tracked.delete(parts[1]);
    }
  }
  return tracked;
}

/**
 * Relative imports, anchored to the start of a line.
 *
 * The anchor is load-bearing. Without it this matches import statements quoted
 * INSIDE other code — the shop tests assert on the text of an import line, and
 * an unanchored pattern reads that as a real dependency and reports a file that
 * was never meant to exist.
 */
const IMPORT_RE = /^\s*(?:import\s+(?:[^'"]*?\s+from\s+)?|export\s+[^'"]*?\s+from\s+|@import\s+(?:url\()?)['"](\.[^'"]+)['"]/gm;

/** What a bundler will try, in order, for a bare specifier. */
const EXTENSIONS = ['', '.js', '.jsx', '.ts', '.tsx', '.json', '.css',
  '/index.js', '/index.jsx'];

const SOURCE_RE = /\.(jsx?|tsx?|css)$/;

describe('the repository can be cloned and built by somebody else', () => {
  const tracked = trackedFiles();
  const sources = [...tracked].filter(f => f.startsWith('src/') && SOURCE_RE.test(f));

  it('HAS SOURCE FILES TO CHECK — the sweep is not silently empty', () => {
    // Every case below is a loop over this list. An empty list would make all
    // of them pass while checking nothing at all.
    expect(sources.length).toBeGreaterThan(100);
    expect(sources, 'the file this whole test was written for is missing')
      .toContain('src/pages/GamesPage.jsx');
  });

  it('IMPORTS ONLY FILES THAT ARE COMMITTED, under exactly that name', () => {
    const broken = [];
    for (const file of sources) {
      const text = fs.readFileSync(file, 'utf8');
      for (const match of text.matchAll(IMPORT_RE)) {
        const spec = match[1];
        const base = path.posix.normalize(
          path.posix.join(path.posix.dirname(file), spec));
        if (!EXTENSIONS.some(ext => tracked.has(base + ext))) {
          // Whether it resolves on THIS disk is the interesting half: if it
          // does, the working tree is hiding the breakage from whoever is
          // reading this failure.
          const onDisk = EXTENSIONS.some(ext => fs.existsSync(base + ext));
          broken.push(`${file} imports "${spec}" — not in git`
            + (onDisk ? ' (but present in your working tree, which is why it looks fine here)' : ''));
        }
      }
    }
    expect(broken, `\n${broken.join('\n')}\n`).toEqual([]);
  });

  it('CONTAINS NO SYMLINKS UNDER src/', () => {
    // The specific device that hid it. A symlink is not a portable way to have
    // a file: git stores it as a link, and a checkout on a filesystem that does
    // not support them gets a text file containing a path.
    const links = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isSymbolicLink()) links.push(`${full} -> ${fs.readlinkSync(full)}`);
        else if (entry.isDirectory()) walk(full);
      }
    };
    walk('src');
    expect(links, `\n${links.join('\n')}\n`).toEqual([]);
  });

  it('HIDES NOTHING UNDER src/ IN .git/info/exclude', () => {
    // The other half of the disguise, and the reason nobody noticed: a local
    // exclude keeps the offending file out of `git status`, so the working tree
    // looks clean while carrying something the repository does not have.
    // `.gitignore` is deliberately not checked — that one is committed, so it
    // is a shared decision rather than a private one.
    if (!fs.existsSync('.git/info/exclude')) return;
    const hidden = fs.readFileSync('.git/info/exclude', 'utf8')
      .split('\n')
      .map(l => l.trim())
      .filter(l => l && !l.startsWith('#') && l.includes('src/'));
    expect(hidden, `\n${hidden.join('\n')}\n`).toEqual([]);
  });
});
