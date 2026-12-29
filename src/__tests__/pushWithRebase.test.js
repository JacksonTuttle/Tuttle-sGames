/**
 * pushWithRebase.test.js — the ship's push step, against real repositories.
 *
 * ── WHY REAL REPOS AND NOT A MOCK OF GIT ────────────────────────────────────
 *
 * The bug this is about was a misreading of what git DOES when a push loses a
 * race: ship.mjs assumed it could not happen, and died with a raw execSync
 * error object three times in one afternoon, each time after committing. A mock
 * that returns whatever string I think git prints would encode the same
 * assumption and pass while the real thing kept failing.
 *
 * So these make a bare repo and two clones in a temp directory, move the remote
 * underneath one of them for real, and check that the commit arrives. It costs
 * a second and it is the only version of this test worth having.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pushWithRebase, looksBehind } from '../../scripts/lib/pushWithRebase.mjs';

let root;
const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/**
 * What landed on the "remote", read with the bare repo named EXPLICITLY.
 *
 * These three assertions used to be `git(originDir, 'log', '--oneline', 'main')`
 * — git run with its working directory inside a bare repository, which works
 * right up until the machine sets `safe.bareRepository = explicit`. GitHub's
 * runner image now does, in SYSTEM config, so three tests that had been green
 * since they were written started failing with
 *
 *     fatal: cannot use bare repository '/tmp/ship-push-…/origin.git'
 *            (safe.bareRepository is 'explicit')
 *
 * and blocked every ship on the runner — including the one that found it. That
 * setting exists to stop a bare repo being picked up by ACCIDENT from a parent
 * directory; naming it with --git-dir is the deliberate form it asks for, so
 * this is the same read, stated the way git now wants it, and it keeps working
 * whatever the host's config says.
 */
const remoteLogOf = (bare) =>
  execFileSync('git', ['--git-dir', bare, 'log', '--oneline', 'main'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** run() in the shape pushWithRebase wants: never throws, reports the status. */
const runner = (cwd) => (cmd) => {
  try {
    const out = execFileSync('sh', ['-c', cmd],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, out };
  } catch (e) {
    return { ok: false, out: `${e.stdout || ''}${e.stderr || ''}` };
  }
};

const io = (cwd, log = []) => ({
  run: runner(cwd),
  sleep: () => {},              // the tests never wait on a real clock
  log: (l) => log.push(l),
});

function commit(cwd, file, text) {
  fs.writeFileSync(path.join(cwd, file), text);
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', `add ${file}`);
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ship-push-'));
  const bare = path.join(root, 'origin.git');
  fs.mkdirSync(bare);
  git(bare, 'init', '-q', '--bare', '--initial-branch=main');
  for (const name of ['mine', 'theirs']) {
    const dir = path.join(root, name);
    git(root, 'clone', '-q', bare, dir);
    git(dir, 'config', 'user.email', 'ship@test');
    git(dir, 'config', 'user.name', 'Ship Test');
    git(dir, 'config', 'rebase.autoStash', 'false');
  }
  // one shared starting commit
  const mine = path.join(root, 'mine');
  commit(mine, 'README.md', 'start\n');
  git(mine, 'push', '-q', '-u', 'origin', 'main');
  git(path.join(root, 'theirs'), 'pull', '-q', '--rebase');
});

afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('the ship pushes even when the remote moved', () => {
  it('pushes straight through when nothing is in the way', () => {
    const mine = path.join(root, 'mine');
    commit(mine, 'a.txt', 'a\n');
    const r = pushWithRebase(io(mine));
    expect(r.ok).toBe(true);
    expect(r.rebases, 'it rebased when it did not need to').toBe(0);
    expect(remoteLogOf(path.join(root, 'origin.git'))).toContain('add a.txt');
  });

  it('REBASES AND SUCCEEDS when a scheduled job pushed first', () => {
    /**
     * The exact failure that killed the ship three times: the daily-players
     * workflow commits to main between the gates passing and the push landing.
     * Before this, git exited non-zero, execSync threw, and the script died
     * with the version already bumped and committed.
     */
    const mine = path.join(root, 'mine');
    const theirs = path.join(root, 'theirs');
    commit(theirs, 'daily.json', '{"players":3}\n');   // the scheduled job
    git(theirs, 'push', '-q', 'origin', 'main');
    commit(mine, 'feature.txt', 'my change\n');        // my ship, now behind

    const log = [];
    const r = pushWithRebase(io(mine, log));
    expect(r.ok, 'the push never landed').toBe(true);
    expect(r.rebases, 'it did not rebase').toBe(1);
    expect(log.join(' ')).toMatch(/remote moved/);

    // BOTH commits are on the remote, and mine is on top — a rebase, not a
    // force-push that threw their work away.
    const remoteLog = remoteLogOf(path.join(root, 'origin.git'));
    expect(remoteLog).toContain('add feature.txt');
    expect(remoteLog, 'the scheduled job\'s commit was discarded').toContain('add daily.json');
    expect(remoteLog.split('\n')[0], 'my commit is not on top').toContain('feature.txt');
  });

  it('keeps up with a remote that moves AGAIN during the retry', () => {
    // One rebase is not a guarantee; the window is open until the push lands.
    const mine = path.join(root, 'mine');
    const theirs = path.join(root, 'theirs');
    commit(theirs, 'first.txt', '1\n');
    git(theirs, 'push', '-q', 'origin', 'main');
    commit(mine, 'feature.txt', 'my change\n');

    let pushes = 0;
    const base = io(mine);
    const r = pushWithRebase({
      ...base,
      run: (cmd) => {
        // Slip a second remote commit in just before the first push attempt.
        if (cmd.startsWith('git push') && pushes++ === 0) {
          commit(theirs, 'second.txt', '2\n');
          git(theirs, 'push', '-q', 'origin', 'main');
        }
        return base.run(cmd);
      },
    });
    expect(r.ok).toBe(true);
    expect(r.rebases).toBeGreaterThanOrEqual(1);
    const remoteLog = remoteLogOf(path.join(root, 'origin.git'));
    for (const f of ['feature.txt', 'first.txt', 'second.txt']) {
      expect(remoteLog, `${f} is missing from the remote`).toContain(f);
    }
  });

  it('DOES NOT REBASE on a network failure — it waits and retries', () => {
    /**
     * The other half of telling the two failures apart. Rebasing on a fetch
     * that itself failed can leave the branch somewhere surprising, and no
     * amount of rebasing makes a packet arrive.
     */
    const mine = path.join(root, 'mine');
    commit(mine, 'a.txt', 'a\n');
    let attempts = 0;
    const waits = [];
    const r = pushWithRebase({
      run: (cmd) => {
        if (cmd.startsWith('git push')) {
          attempts += 1;
          if (attempts < 3) return { ok: false, out: 'fatal: unable to access ... Connection reset' };
        }
        return runner(mine)(cmd);
      },
      sleep: (s) => waits.push(s),
      log: () => {},
    });
    expect(r.ok).toBe(true);
    expect(r.rebases, 'it rebased for a network problem').toBe(0);
    expect(waits, 'it did not back off between attempts').toEqual([2, 4]);
  });

  it('gives up with a reason rather than looping forever', () => {
    const mine = path.join(root, 'mine');
    commit(mine, 'a.txt', 'a\n');
    const waits = [];
    const r = pushWithRebase({
      run: (cmd) => (cmd.startsWith('git push')
        ? { ok: false, out: 'fatal: Could not read from remote repository' }
        : runner(mine)(cmd)),
      sleep: (s) => waits.push(s),
      log: () => {},
    });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('network');
    expect(r.attempts).toBe(5);
    expect(waits).toEqual([2, 4, 8, 16]);
  });

  it('reports a rebase conflict instead of pretending it pushed', () => {
    // A conflict is the one case a script must not paper over: the work is
    // committed and safe, and a person has to choose.
    const mine = path.join(root, 'mine');
    const theirs = path.join(root, 'theirs');
    commit(theirs, 'clash.txt', 'theirs\n');
    git(theirs, 'push', '-q', 'origin', 'main');
    commit(mine, 'clash.txt', 'mine\n');
    const r = pushWithRebase(io(mine));
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('rebase');
    // And it left the rebase in progress for a person to resolve, rather than
    // silently aborting the work.
    expect(fs.existsSync(path.join(mine, '.git', 'rebase-merge'))
      || fs.existsSync(path.join(mine, '.git', 'rebase-apply'))).toBe(true);
  });

  it('recognises every way git says "you are behind"', () => {
    for (const line of [
      '! [rejected]        main -> main (non-fast-forward)',
      'hint: Updates were rejected because the remote contains work',
      'error: failed to push some refs; fetch first',
      'Updates were rejected because the tip of your current branch is behind its remote',
    ]) {
      expect(looksBehind(line), `not recognised: ${line}`).toBe(true);
    }
    for (const line of [
      'fatal: unable to access ... Connection reset by peer',
      'fatal: Could not read from remote repository',
      '',
    ]) {
      expect(looksBehind(line), `wrongly read as behind: ${line}`).toBe(false);
    }
  });
});

describe('where a ship starts when the last one was interrupted', () => {
  it('COMMITS when there are changes, RESUMES when there are not', async () => {
    /**
     * The second half of the same afternoon. When the push died, the version
     * had already been bumped and committed — and re-running bumped it again
     * and made a second commit for one change. The repo carries the scar:
     * duplicate commits at 2.83 and 2.84, squashed by hand.
     *
     * A normal ship always has changes, because changes are why you ran it. A
     * clean tree with an unpushed commit is an interrupted ship and the only
     * thing left is the push.
     */
    const { shipStage } = await import('../../scripts/lib/pushWithRebase.mjs');
    expect(shipStage({ dirty: true, ahead: 0 })).toBe('commit');
    // Dirty wins even with unpushed commits: new work is still new work.
    expect(shipStage({ dirty: true, ahead: 3 })).toBe('commit');
    expect(shipStage({ dirty: false, ahead: 1 }),
      'a re-run after a failed push would bump the version a second time')
      .toBe('resume');
    expect(shipStage({ dirty: false, ahead: 0 }),
      'shipping nothing would commit an empty change').toBe('nothing');
  });
});
