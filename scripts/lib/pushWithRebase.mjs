/**
 * pushWithRebase.mjs — get a commit onto main when the remote keeps moving.
 *
 * ── WHY THIS IS A MODULE AND NOT THREE LINES IN ship.mjs ────────────────────
 *
 * It WAS one line in ship.mjs — `run('git push -u origin main')`, no error
 * handling — and it killed the ship three times in one afternoon. Every time it
 * died AFTER the version had been bumped and committed, so the ship was
 * half-done, and the only output was a raw execSync error object: `stdout:
 * null`, a pid, and a node version. That tells you nothing about which step
 * failed, why, or what state the repo is now in.
 *
 * The cause is ordinary rather than exotic. Scheduled workflows commit to main
 * in this repo — the daily-players job, error triage — so a push landing behind
 * the remote is a normal Tuesday. The response a person makes by hand every
 * time is fetch, rebase, push again.
 *
 * It lives here, separately, because a thing that has broken three times should
 * be TESTED, and the only honest way to test "what happens when the remote
 * moved underneath you" is to make a real repository, move it underneath, and
 * watch. That test cannot exist while the logic is inline in a script whose
 * other steps run the full suite and deploy a website — see
 * src/__tests__/pushWithRebase.test.js, which does exactly that against
 * throwaway repos in a temp directory.
 *
 * ── THE TWO FAILURES ARE NOT THE SAME FAILURE ───────────────────────────────
 *
 * A NON-FAST-FORWARD means somebody else pushed first. Rebasing fixes it and
 * waiting does not.
 *
 * A NETWORK failure means the packet did not arrive. Waiting fixes it and
 * rebasing does not — worse, rebasing on a fetch that itself failed can leave
 * the branch somewhere surprising.
 *
 * Telling them apart is the whole job, and getting it wrong in either direction
 * produces a script that appears to hang or one that gives up on a problem it
 * could have solved itself.
 */

/** Text git prints when the push lost a race, in the several ways it says it. */
const BEHIND = /non-fast-forward|fetch first|\[rejected\]|behind its remote|Updates were rejected/i;

export function looksBehind(output) {
  return BEHIND.test(output || '');
}

/**
 * Push HEAD to origin/main, rebasing onto whatever arrived first.
 *
 * @param {object} io injected so the test can drive it without a network:
 *   run(cmd) -> { ok, out }   never throws; `ok` is the exit status
 *   sleep(seconds)            called between network retries
 *   log(line)
 * @returns {{ ok: boolean, rebases: number, attempts: number, reason?: string }}
 */
export function pushWithRebase(io, { maxAttempts = 5 } = {}) {
  let rebases = 0;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const push = io.run('git push -u origin main 2>&1');
    if (push.ok) return { ok: true, rebases, attempts: attempt };

    if (looksBehind(push.out)) {
      io.log(`  push rejected — the remote moved. Rebasing (attempt ${attempt}).`);
      const fetch = io.run('git fetch origin main -q');
      if (!fetch.ok) return { ok: false, rebases, attempts: attempt, reason: 'fetch' };
      const rebase = io.run('git rebase origin/main');
      if (!rebase.ok) return { ok: false, rebases, attempts: attempt, reason: 'rebase' };
      rebases += 1;
      // No sleep: nothing is waiting on a timer, the remote is simply ahead and
      // now it is not. Sleeping here would only make a normal ship slower.
      continue;
    }

    if (attempt === maxAttempts) {
      return { ok: false, rebases, attempts: attempt, reason: 'network', out: push.out };
    }
    const wait = 2 ** attempt;
    io.log(`  push failed, retrying in ${wait}s (attempt ${attempt} of ${maxAttempts})`);
    io.sleep(wait);
  }
  return { ok: false, rebases, attempts: maxAttempts, reason: 'network' };
}

/**
 * ── WHERE A SHIP SHOULD START, GIVEN WHAT THE REPO LOOKS LIKE ───────────────
 *
 * The second thing that went wrong when the push died: re-running bumped the
 * version AGAIN and made a SECOND commit for one change. This repo has the scar
 * — duplicate commits at 2.83 and 2.84 for a single change, cleaned up by hand
 * with a squash.
 *
 * The signal is the working tree. A normal ship always has changes, because
 * changes are the reason to run it; a tree with nothing to commit but a commit
 * that never reached the remote is an interrupted ship, and the only thing left
 * to do is push it.
 *
 * @param {{dirty: boolean, ahead: number}} state
 * @returns {'commit'|'resume'|'nothing'}
 */
export function shipStage({ dirty, ahead }) {
  if (dirty) return 'commit';
  if (ahead > 0) return 'resume';
  return 'nothing';
}
