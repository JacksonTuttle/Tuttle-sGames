/**
 * deployEnv.mjs — getting the deploy's credentials to the repository that
 * actually does the pushing.
 *
 * ── THE FAILURE, WHICH COST THE SITE EIGHT WEEKS ────────────────────────────
 *
 * `npm run deploy` is `gh-pages -d dist`, and gh-pages does NOT push from this
 * working tree. It reads `remote.origin.url`, `git clone`s that URL into a
 * SEPARATE repository under `node_modules/.cache/gh-pages/`, commits `dist`
 * there and pushes from there
 * (`node_modules/gh-pages/lib/index.js` → `Git.clone`, `lib/git.js`).
 *
 * An agent session's GitHub token lives in a credential helper installed with
 * `git config --local`, so it is in `.git/config` of THIS repository and
 * nowhere else — there is no global and no system helper on the runner. Local
 * config is per-repository by definition, so the cache clone is its own
 * repository and cannot see it. The push asks for a password, there is no
 * terminal, and git gives up:
 *
 *     fatal: could not read Password for 'https://x-access-token@github.com':
 *            terminal prompts disabled
 *
 * ship.mjs calls `run('npm run deploy')` with no try/catch, so the script dies
 * THERE — before its own "verify on gh-pages" step ever runs. That is why this
 * never showed up as a failed verification and why `main` quietly collected a
 * version that no phone was ever served: 2.152.2.0 was committed and pushed on
 * 2026-11-11 and the site sat on 2.152.1.0, published 2026-11-03, for eight
 * weeks. The fix for issue #38 was in that gap the whole time.
 *
 * ── WHY THE ENVIRONMENT AND NOT `git config --global` ───────────────────────
 *
 * The obvious repair is to copy the helper into global config before deploying.
 * That writes a credential helper to disk for EVERY repository on the machine
 * and leaves it there after the deploy. `GIT_CONFIG_COUNT` does the same job
 * through the environment of the deploy child process only: nothing is written
 * to any config file, and nothing outside that child and its descendants — the
 * clone and the push are both descendants — can see it.
 *
 * ── AND WHY "NO HELPER" MUST MEAN "CHANGE NOTHING" ──────────────────────────
 *
 * `GIT_CONFIG_COUNT` is a promise about how many `GIT_CONFIG_KEY_n` variables
 * exist, and git treats a broken promise as fatal: with the count set and the
 * key absent, EVERY git command in the child dies with `fatal: missing config
 * key GIT_CONFIG_KEY_0`. So a run with no credential helper — a person on their
 * own laptop, where the credentials are in a global helper or an SSH remote —
 * must get its environment back untouched rather than a count of one over
 * nothing. That is the one way this file could turn a working deploy into a
 * broken one, which is why it has its own test.
 */

/** The git config key for the one setting that matters, matched case-insensitively
 *  because git lowercases section and variable names but not the URL in between. */
const CREDENTIAL_PREFIX = /^credential\./i;

/**
 * Every `credential.*` setting in THIS repository's local config, as
 * `[key, value]` pairs.
 *
 * Read generically rather than asking for `credential.https://github.com.helper`
 * by name: the action that installs it has changed the exact key before, and a
 * hard-coded key that stops matching fails the same silent way this whole file
 * is about. `run` is injected so the test can point it at a temp repository.
 */
export function localCredentialConfig(run) {
  let out = '';
  try {
    // --get-regexp exits 1 when nothing matches, which execSync throws on. That
    // is not an error here; it is a laptop with its credentials somewhere else.
    out = run("git config --local --get-regexp '^credential\\.'") || '';
  } catch {
    return [];
  }
  return out.split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map((line) => {
      // Split on the FIRST space only. The helper's value is
      // `!'/path/to/.git-credential-gh-token'` today and a value with a space in
      // it — a path under "Program Files", a helper with an argument — would be
      // truncated into something that silently resolves no credentials at all.
      const at = line.indexOf(' ');
      return at < 0 ? [line, ''] : [line.slice(0, at), line.slice(at + 1)];
    })
    .filter(([key]) => CREDENTIAL_PREFIX.test(key));
}

/**
 * `baseEnv` with `pairs` added as `GIT_CONFIG_*` entries, for a child process.
 *
 * APPENDS rather than starting at zero. If the caller's environment already
 * carries `GIT_CONFIG_COUNT` — a CI runner is entitled to set it — then writing
 * `GIT_CONFIG_COUNT=1` would not add one setting, it would silently discard
 * every setting the runner put there and renumber ours over the top of theirs.
 */
export function deployEnv(baseEnv, pairs) {
  if (!pairs?.length) return baseEnv;
  const start = Number(baseEnv.GIT_CONFIG_COUNT) || 0;
  const env = { ...baseEnv };
  pairs.forEach(([key, value], i) => {
    env[`GIT_CONFIG_KEY_${start + i}`] = key;
    env[`GIT_CONFIG_VALUE_${start + i}`] = value;
  });
  env.GIT_CONFIG_COUNT = String(start + pairs.length);
  return env;
}
