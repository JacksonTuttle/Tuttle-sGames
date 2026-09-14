/**
 * jsxDefined.test.js — every component a file renders is one it defines or
 * imports.
 *
 * ── THE BUG THIS CATCHES ────────────────────────────────────────────────────
 *
 * "ReferenceError: Coin is not defined", from the owner's phone, on 2.106.1.0,
 * route /home. The coin-emoji sweep (2.105.6.0) turned 62 `🪙` into `<Coin />`
 * and added the import to every file but one: SettingsPage.jsx, where the two
 * uses sit in the ADMIN panel - the user list and the custom-tag requests.
 * Everything green for three releases, because:
 *
 *   - the suite never renders the admin branch as an admin;
 *   - the screenshot harness signs in as a plain player;
 *   - ESLint here has no react plugin, so `react/jsx-no-undef` does not run,
 *     and core `no-undef` does not look at JSX identifiers.
 *
 * So a reference to a component that does not exist in the file is a fault
 * nothing static in this repo could see, and it surfaces at the first render
 * of that branch, by the one person who reaches it. This is the static check
 * that was missing: for every .jsx file, every `<Capitalised` tag must be
 * imported, declared, destructured, or a parameter in that file. It is a
 * heuristic (it reads text, not scopes), tuned until it reports nothing on
 * the repo as it stands; a false positive is a name to add to the patterns,
 * and a true one is a crash on somebody's phone.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { execSync } from 'child_process';

const files = execSync('git ls-files src').toString().split('\n')
  .filter(f => f.endsWith('.jsx') && !f.includes('__tests__'));

/** Is `name` brought into scope somewhere in this file's text? */
function definedIn(code, name) {
  const n = `\\b${name}\\b`;
  return [
    new RegExp(`import[^;]*${n}[^;]*from`),                 // import X / { X } / X as Y
    new RegExp(`\\b(function|const|let|var|class)\\s+${n}`),  // declared
    new RegExp(`\\{[^}]*${n}[^}]*\\}\\s*=`),                  // const { X } = ...
    new RegExp(`\\(\\s*\\{[^}]*${n}[^}]*\\}`),                // function F({ X })
    new RegExp(`${n}\\s*=`),                                  // X = lazy(...)
  ].some(re => re.test(code));
}

describe('every component a file renders exists in that file', () => {
  it('finds no JSX tag without a definition or import', () => {
    const bad = [];
    for (const f of files) {
      const code = fs.readFileSync(f, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      const tags = new Set([...code.matchAll(/<([A-Z][A-Za-z0-9_]*)[\s/>.]/g)].map(m => m[1]));
      for (const t of tags) if (!definedIn(code, t)) bad.push(`${f} renders <${t}> and never defines or imports it`);
    }
    expect(bad, `\n${bad.join('\n')}\n`).toEqual([]);
  });

  it('is not vacuous: it sees an undefined tag when one is planted', () => {
    expect(definedIn('export default function A() { return <Coin />; }', 'Coin')).toBe(false);
    expect(definedIn('import Coin from "./Coin"; export default function A() { return <Coin />; }', 'Coin')).toBe(true);
  });
});
