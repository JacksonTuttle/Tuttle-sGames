/**
 * prefetchModule.test.js — the app filing a bug report about its own deploy.
 *
 * ── THE REPORT THIS EXISTS FOR ──────────────────────────────────────────────
 *
 * "Importing a module script failed." — Safari's wording for a dynamic import
 * that 404s — seen twice, `where: promise`, route `/home`, no stack, on build
 * 2.104.3.0. That build had been replaced on gh-pages four hours earlier, so a
 * phone had booted the old bundle out of its own cache and then asked for a
 * lazy chunk that no longer existed.
 *
 * `where: promise` is the whole diagnosis. It means the rejection reached
 * `window.onunhandledrejection` — not a Suspense boundary, not a catch — and
 * the only promises on the home screen with nobody holding them were the three
 * module-scope `const m = import(...)` prefetches. The handlers on those go on
 * later: in an effect that waits for a Firestore snapshot, or in a tap handler
 * that may never run at all.
 *
 * ── WHY IT IS TESTED AGAINST NODE AND NOT AGAINST jsdom ─────────────────────
 *
 * jsdom does not wire real promise rejections through to a `window`
 * 'unhandledrejection' event — dispatching one by hand (which is what
 * errorLog.test.js does, correctly, for what IT is testing) proves only that a
 * listener is attached. It would say nothing at all about whether this module
 * leaves a rejection unheld, which is the entire fault.
 *
 * So the assertion is made against the runtime that DOES answer that question:
 * node's own `unhandledRejection`, which fires on exactly the same rule a
 * browser uses — the end of the microtask checkpoint the promise rejected in,
 * with no handler attached. Hence the `setTimeout` hop, which puts the check
 * one macrotask later, after that decision has been made.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import fs from 'fs';
import { prefetchModule } from '../../utils/prefetchModule';

/** Reached through globalThis because eslint configures the BROWSER globals for
 *  src/ — which is right, since everything else here really does run in one.
 *  A bare `process` is a lint error, and the lint gate is a ratchet. */
const proc = globalThis.process;

/** Exactly what the phone reported, so the test reads like the issue. */
const chunkGone = () => new Error('Importing a module script failed.');

/** One macrotask, which is where node decides a rejection was nobody's. */
const nextMacrotask = () => new Promise(resolve => setTimeout(resolve, 0));

/**
 * Run `body`, and hand back every rejection node considered unhandled.
 *
 * The listener is removed in a `finally`: leaving one attached would silently
 * change how EVERY later test file in this worker reports a stray rejection.
 */
async function unhandledDuring(body) {
  const seen = [];
  const onUnhandled = reason => seen.push(reason);
  proc.on('unhandledRejection', onUnhandled);
  try {
    await body();
    await nextMacrotask();
  } finally {
    proc.off('unhandledRejection', onUnhandled);
  }
  return seen;
}

describe('a prefetch whose chunk is gone', () => {
  it('IS NEVER UNHANDLED, so the app does not file a report about a deploy', async () => {
    const seen = await unhandledDuring(async () => {
      // No `await`, no `.then`, nothing attached afterwards — the production
      // shape exactly. lootBoxModule sits in a const until somebody taps Claim,
      // which may be never.
      prefetchModule(() => Promise.reject(chunkGone()));
    });

    expect(seen.map(e => e?.message), 'the rejection reached window.onunhandledrejection').toEqual([]);
  });

  it('still fails for whoever actually needed it — nothing is swallowed', async () => {
    // The report is suppressed; the failure is not. The Claim handler's own
    // try/catch has to keep seeing this, or a dead button would say nothing.
    const getter = prefetchModule(() => Promise.reject(chunkGone()));

    await expect(getter()).rejects.toThrow('Importing a module script failed.');
  });

  it('RETRIES ON USE, so one bad moment does not kill the session', async () => {
    // Before this, the rejected promise lived in a module-scope const and every
    // later `await` got the same rejection back — so a phone that lost the
    // network for one second at boot had a Claim button that stayed broken
    // until the app was closed and reopened.
    let attempt = 0;
    const getter = prefetchModule(() => {
      attempt += 1;
      return attempt === 1 ? Promise.reject(chunkGone()) : Promise.resolve({ openLootBox: 'here' });
    });

    await nextMacrotask();          // the prefetch has failed by now
    await expect(getter()).resolves.toEqual({ openLootBox: 'here' });
    expect(attempt, 'the failed prefetch was handed back instead of retried').toBe(2);
  });
});

describe('a prefetch that worked', () => {
  it('is not fetched a second time — the whole point of prefetching', async () => {
    // The reason these imports are at module scope at all is that the download
    // starts at boot rather than on the tap. A getter that re-imported every
    // time would move the cost back onto the tap and undo that.
    let calls = 0;
    const mod = { LOOT_TIERS: [] };
    const getter = prefetchModule(() => { calls += 1; return Promise.resolve(mod); });

    await expect(getter()).resolves.toBe(mod);
    await expect(getter()).resolves.toBe(mod);

    expect(calls, 'the module was re-imported on use').toBe(1);
  });

  it('resolves without any timer running, which is what the fake-timer tests need', async () => {
    // challengeClaimRetry and challengeClaimStampede are fake-timer tests
    // covering a real report ("she completed the daily tasks but can't open the
    // boxes"). A dynamic import never resolves once vitest installs fake timers;
    // this wrapper must not add a timer of its own on top of that, or those
    // tests break for a new reason.
    const getter = prefetchModule(() => Promise.resolve({ ok: true }));

    // Nothing but microtasks — no timer advance anywhere in this test.
    await expect(getter()).resolves.toEqual({ ok: true });
  });
});

/**
 * ── AND THE GUARD THAT MAKES THE FIX STICK ──────────────────────────────────
 *
 * Everything above tests prefetchModule, and every one of those tests would go
 * on passing if DailyChallenges and GamesPage never called it. That is the same
 * shape of hole as "one remaining static path is enough" in the bundle budget:
 * the helper is not the fix, USING it everywhere is the fix.
 *
 * There were three of these when the report came in and all three arrived
 * separately, months apart, each one a reasonable-looking way to start a
 * download early. So the fourth is a matter of time unless something says so on
 * the day it is written — which is what this does, in the words of the fault.
 */
describe('nothing starts an import and then lets go of it', () => {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });

  /** `const x = import('…')` at the start of a line — the exact shape that
   *  leaves a rejection with nobody holding it. A dynamic import that is
   *  awaited, returned, or `.then`ed on the spot is fine and is not matched. */
  const UNHELD = /^[ \t]*(?:const|let|var)\s+[\w$]+\s*=\s*import\s*\(/m;

  // Tracked files only, and via git, for repoIntegrity's reason: the disk can
  // carry an untracked scratch copy that nobody else would ever build. Paths
  // are relative to the repo root, which is where vitest runs.
  const sources = git('ls-files', 'src')
    .split('\n')
    .filter(f => /\.jsx?$/.test(f) && !f.includes('__tests__'));

  it('HAS SOURCE FILES TO CHECK — the sweep is not silently empty', () => {
    // The sweep below is a filter over this list, so an empty list passes it
    // while checking nothing whatsoever. Both files the report came from are
    // named, because a sweep that has stopped reaching them is the failure
    // that would otherwise look like a clean run.
    expect(sources.length).toBeGreaterThan(100);
    expect(sources).toContain('src/pages/GamesPage.jsx');
    expect(sources).toContain('src/components/DailyChallenges.jsx');
  });

  it('holds a handler on every module-scope import(), or the app reports the next deploy', () => {
    const offenders = sources.filter(f => UNHELD.test(fs.readFileSync(f, 'utf8')));

    expect(
      offenders,
      'wrap it in prefetchModule() — a bare import() in a const rejects into '
      + 'window.onunhandledrejection and the app files a crash report about a deploy',
    ).toEqual([]);
  });

  it('would have caught the three that caused the report', () => {
    // The guard above is only worth having if it actually recognises the thing.
    // Without this, a typo in the pattern turns it into a test that passes on
    // everything for ever — which is the failure mode this repo keeps hitting.
    expect(UNHELD.test("const lootBoxModule = import('../utils/economy/lootBox');")).toBe(true);
    expect(UNHELD.test('const placementSettlers = import("../utils/placementSettlers");')).toBe(true);
    expect(UNHELD.test("  const m = import('./x');")).toBe(true);

    // And that it leaves the shapes that are already safe alone.
    expect(UNHELD.test("const m = prefetchModule(() => import('./x'));")).toBe(false);
    expect(UNHELD.test("const C = lazyRoute(() => import('./Screen'));")).toBe(false);
    expect(UNHELD.test("  return import('./x').then(m => m.go());")).toBe(false);
    expect(UNHELD.test("  const m = await import('./x');")).toBe(false);
  });
});
