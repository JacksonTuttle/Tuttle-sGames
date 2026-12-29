/**
 * deployEnv.test.js — the ship's deploy step, against real repositories.
 *
 * ── THE FAILURE THESE PREVENT ───────────────────────────────────────────────
 *
 * `npm run deploy` is `gh-pages -d dist`, and gh-pages pushes from a SEPARATE
 * clone it makes under `node_modules/.cache/gh-pages/`, not from this working
 * tree. An agent session's GitHub token is a credential helper installed with
 * `git config --local`, so that clone cannot see it; the push asked for a
 * password, there was no terminal, and ship.mjs died at `run('npm run deploy')`
 * before its own "verify on gh-pages" step could say a word. The site stayed on
 * 2.152.1.0 (published 2026-11-03) until 2026-12-29 while main carried
 * 2.152.2.0 and the fix for issue #38, and every error-triage run in between
 * was dead on arrival.
 *
 * ── WHY REAL REPOS AND NOT A MOCK OF GIT ────────────────────────────────────
 *
 * Same reason as pushWithRebase.test.js next door: the bug IS a misreading of
 * what git does with config scope. A mock that returns whatever I believe git
 * prints would encode the same misreading and pass while the deploy kept dying.
 * So these make a bare repo and two clones in a temp directory, put a sentinel
 * helper in ONE of them with `git config --local`, and ask the other what it can
 * see — first the way the deploy used to run, then the way it runs now.
 *
 * The first test is the load-bearing one, and it asserts BOTH directions on
 * purpose: a test that only checks the fixed case passes just as happily if
 * local config had been visible to the cache clone all along, which would mean
 * the diagnosis was wrong and the fix was decoration.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
// Imported rather than taken off the global: eslint runs src/ with the browser
// globals, where a bare `process` is a no-undef error, and the lint gate is
// compared to a baseline that a new error would push past.
import process from 'node:process';
import { deployEnv, localCredentialConfig } from '../../scripts/lib/deployEnv.mjs';

/** The real key the claude-code-action installs, URL and all. */
const KEY = 'credential.https://github.com.helper';
const SENTINEL = "!'/tmp/a path/.git-credential-gh-token'";

let root;
let mine;    // this working tree — where ship.mjs runs, and where the token is
let cache;   // gh-pages' own clone — a different repository, same remote

const git = (cwd, args, env) => execFileSync('git', args,
  { cwd, encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] });

/** run() in the shape ship.mjs passes: a shell command, cwd'd at the repo. */
const runner = (cwd) => (cmd) => execFileSync('sh', ['-c', cmd],
  { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** What `git config --get KEY` answers in `cwd`, or '' when it answers nothing. */
function visibleTo(cwd, env) {
  try { return git(cwd, ['config', '--get', KEY], env).trim(); }
  catch { return ''; }
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ship-deploy-'));
  const bare = path.join(root, 'origin.git');
  fs.mkdirSync(bare);
  git(bare, ['init', '-q', '--bare', '--initial-branch=main']);
  mine = path.join(root, 'mine');
  cache = path.join(root, 'cache');
  git(root, ['clone', '-q', bare, mine]);
  git(root, ['clone', '-q', bare, cache]);
  // The token, exactly where the action puts it: local config of THIS repo.
  git(mine, ['config', '--local', KEY, SENTINEL]);
});

afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe("the deploy's credentials reach gh-pages' own clone", () => {
  it('is invisible to the cache clone without the environment, and visible with it', () => {
    // The repository ship.mjs runs in can see its own token. If this ever fails
    // the setup is wrong and the rest of the test proves nothing.
    expect(visibleTo(mine)).toBe(SENTINEL);

    const pairs = localCredentialConfig(runner(mine));
    expect(pairs).toContainEqual([KEY, SENTINEL]);

    // THE BUG. gh-pages clones into its own repository and runs git from there,
    // and `git config --local` does not cross that boundary. This is the empty
    // string that became "could not read Password ... terminal prompts disabled".
    expect(visibleTo(cache)).toBe('');

    // THE FIX. The same clone, the same git, the deploy child's environment.
    expect(visibleTo(cache, deployEnv(process.env, pairs))).toBe(SENTINEL);
  });

  it('keeps a value that contains spaces intact', () => {
    // --get-regexp prints `key value` on one line, so splitting on every space
    // truncates `!'/tmp/a path/...'` to `!'/tmp/a` — a helper git would run and
    // get nothing from, which looks exactly like having no credentials at all.
    const [[, value]] = localCredentialConfig(runner(mine));
    expect(value).toBe(SENTINEL);
  });

  it('hands back the environment untouched when there is no credential helper', () => {
    // A person on their own laptop: credentials in a global helper, or an SSH
    // remote, and nothing matching `credential.*` locally. GIT_CONFIG_COUNT is a
    // promise about how many GIT_CONFIG_KEY_n exist and git treats a broken one
    // as fatal — a count of 1 over no key makes EVERY git command in the deploy
    // die with `fatal: missing config key GIT_CONFIG_KEY_0`. So this is the one
    // way this file could turn a working deploy into a broken one.
    const plain = path.join(root, 'plain');
    git(root, ['clone', '-q', path.join(root, 'origin.git'), plain]);
    const pairs = localCredentialConfig(runner(plain));
    expect(pairs).toEqual([]);

    const env = deployEnv({ PATH: process.env.PATH }, pairs);
    expect(env.GIT_CONFIG_COUNT).toBeUndefined();
    // And prove it against git rather than against the object: a child with this
    // environment must still be able to run at all.
    expect(() => git(plain, ['rev-parse', '--git-dir'], env)).not.toThrow();
  });

  it('appends to a GIT_CONFIG_COUNT the runner already set, rather than over it', () => {
    // Renumbering from zero would not add one setting — it would silently drop
    // every setting the environment already carried and claim ours were those.
    const base = {
      ...process.env,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'user.name',
      GIT_CONFIG_VALUE_0: 'Already Here',
    };
    const env = deployEnv(base, [[KEY, SENTINEL]]);
    expect(env.GIT_CONFIG_COUNT).toBe('2');
    expect(git(cache, ['config', '--get', 'user.name'], env).trim()).toBe('Already Here');
    expect(visibleTo(cache, env)).toBe(SENTINEL);
  });
});

describe('ship.mjs actually uses it', () => {
  /**
   * Without this, every test above can be perfect while the deploy step still
   * runs with a bare `{ stdio: 'inherit' }` and dies exactly as before. That is
   * this repository's standing failure mode — a fix that is correct and not
   * wired in — and it is worth a four-line assertion on the source.
   */
  const ship = fs.readFileSync(
    path.join(process.cwd(), 'scripts/ship.mjs'), 'utf8');

  it('passes the credential environment to the deploy child', () => {
    const from = ship.indexOf("step('deploy')");
    const to = ship.indexOf("step('verify on gh-pages')");
    expect(from).toBeGreaterThan(-1);
    expect(to).toBeGreaterThan(from);
    const deployStep = ship.slice(from, to);
    expect(deployStep).toContain('npm run deploy');
    expect(deployStep).toMatch(/env:\s*deployEnv\(/);
    expect(deployStep).toContain('localCredentialConfig(');
  });
});
