/**
 * dynamicImportHandled.test.js — a bare import() never files a bug report
 * about the last deploy.
 *
 * Every deploy replaces the whole gh-pages branch, so a tab booted from cache
 * afterwards asks for chunks that no longer exist. Routes reload once
 * (lazyRoute.js), boot-time prefetches attach a handler from the first
 * microtask (prefetchModule.js) - and any OTHER `import()` chained with
 * `.then` and no `.catch` is an unhandled rejection the moment a chunk is
 * gone, which installGlobalErrorLogging writes down as "Importing a module
 * script failed." under `promise`. App.jsx's block-watch import was exactly
 * that, and it filed from /home and /word-hunt on builds replaced hours
 * before. So: every `import(...).then(` in src carries a `.catch(`.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== '__tests__') walk(p, out); }
    else if (/\.(js|jsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe('dynamic imports with a .then', () => {
  it('EVERY ONE HAS A .catch, or a stale tab reports the deploy as a bug', () => {
    const bare = [];
    for (const file of walk('src')) {
      const src = fs.readFileSync(file, 'utf8');
      // A statement starting at import("...") and running to its semicolon,
      // across lines: the handler chain is what is being checked.
      const re = /\bimport\((["'])[^"']+\1\)\s*\.then\(([\s\S]*?);/g;
      let m;
      while ((m = re.exec(src))) {
        if (!/\.catch\(/.test(m[0])) bare.push(`${file}: ${m[0].split('\n')[0].trim()}`);
      }
    }
    expect(bare, 'these import().then chains have no .catch').toEqual([]);
  });
});
