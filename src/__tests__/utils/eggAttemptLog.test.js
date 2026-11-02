/**
 * eggAttemptLog.test.js — the admin-only record of who has been hunting.
 *
 * "Can we also keep a log of the people that have tried to get close to the
 * Easter egg and what the farthest step they have gotten is?"
 *
 * Three things have to hold, and they pull in different directions:
 *
 *   · IT HAS TO BE WORTH READING. "The farthest step" means a watermark — a
 *     row that fell back to 1 because somebody idly tapped the sound button
 *     again would make the whole panel a lie.
 *   · IT MUST NOT BECOME THE EGG'S SECURITY. Nothing reads `best` to decide a
 *     payout, and that is the only reason a number the browser chose is
 *     acceptable at all.
 *   · IT MUST NOT COST ANYBODY THE RUN. The player is mid-sequence on a
 *     one-minute clock. Every failure here is swallowed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';

const h = vi.hoisted(() => ({
  /** The stored row, or null for a player with no row yet. */
  stored: null,
  /** Every setDoc that went through, in order. */
  writes: [],
  /** Who is signed in. */
  user: { uid: 'me', isAnonymous: false },
  /** Make the next read or write blow up. */
  failRead: false,
  failWrite: false,
  /** How many times the stored row has been fetched. */
  reads: 0,
}));

vi.mock('../../firebase', () => ({ db: {}, get auth() { return { currentUser: h.user }; } }));
vi.mock('firebase/firestore', () => ({
  collection: (_db, name) => ({ name }),
  doc: (_db, col, id) => ({ col, id }),
  getDoc: async (ref) => {
    h.reads += 1;
    if (h.failRead) throw new Error('offline');
    return { exists: () => h.stored !== null, data: () => ({ ...h.stored }), ref };
  },
  getDocs: async () => ({ docs: [] }),
  setDoc: async (ref, data, opts) => {
    if (h.failWrite) throw new Error('permission-denied');
    h.writes.push({ col: ref.col, id: ref.id, data, opts });
  },
  // Stand-ins that record what was asked for, which is the only thing the
  // module's correctness depends on: the real transforms are resolved by the
  // server, and the rule is what checks them. The emulator cases in
  // firestoreRules.test.js prove the rule against the real thing.
  increment: (n) => ({ __increment: n }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
}));

const { recordEggStep, startEggAttemptLog, __resetEggAttemptLog, EGG_FINAL_STEP } =
  await import('../../utils/eggAttemptLog');
const { noteEggStep, __resetEggProgress, EGG_SEQUENCE, EGG_STEP_ENDS } =
  await import('../../utils/easterEgg');

beforeEach(() => {
  h.stored = null; h.writes = []; h.user = { uid: 'me', isAnonymous: false };
  h.failRead = false; h.failWrite = false; h.reads = 0;
  __resetEggAttemptLog();
  __resetEggProgress();
});
afterEach(() => { __resetEggAttemptLog(); });

/** Walk the whole sequence on the real clock, as a player would. */
const runWholeThing = () => { for (const t of EGG_SEQUENCE) noteEggStep(t); };

describe('recording a step', () => {
  it('WRITES THE PLAYER\'S OWN ROW, with the step, a count and a server stamp', async () => {
    expect(await recordEggStep(1)).toBe(true);
    expect(h.writes).toHaveLength(1);
    const w = h.writes[0];
    expect(w.col, 'the row went somewhere other than eggAttempts').toBe('eggAttempts');
    expect(w.id, 'the row is not keyed by the writer\'s own uid').toBe('me');
    expect(w.data.best).toBe(1);
    expect(w.data.tries, 'tries is not an increment, so two tabs could agree on one total')
      .toEqual({ __increment: 1 });
    expect(w.data.at, 'the stamp is the writer\'s clock, which can say anything')
      .toEqual({ __serverTimestamp: true });
  });

  it('STORES NO NAME, because the subject of the row can write the row', async () => {
    /**
     * The room-chat hole, which is the most player-harmful one this app has
     * had: a message carrying a denormalised name could be posted under
     * somebody else's name and face. The panel looks the name up from
     * users/{uid}, which another player cannot write.
     *
     * Sabotage: add `name:` to the write and this fails.
     */
    await recordEggStep(2);
    expect(Object.keys(h.writes[0].data).sort()).toEqual(['at', 'best', 'tries']);
  });

  it('CLIMBS, and never falls back', async () => {
    // "The farthest step they have gotten." A row that dropped to 1 because
    // somebody tapped the sound button again would make the panel useless.
    h.stored = { best: 2, tries: 4 };
    expect(await recordEggStep(1), 'a lower step was written over a higher one').toBe(false);
    expect(await recordEggStep(2), 'the same step was written twice').toBe(false);
    expect(h.writes, 'something was written for a step already recorded').toHaveLength(0);
    expect(await recordEggStep(3)).toBe(true);
    expect(h.writes[0].data.best).toBe(3);
  });

  it('reads the stored row ONCE and then trusts its own cache', async () => {
    // Three steps a run, and the read is only there to find the watermark a
    // previous session left. Re-reading before each would triple the cost of
    // a run for nothing. COUNTED rather than argued: an extra getDoc is
    // invisible to every other assertion here.
    await recordEggStep(1);
    await recordEggStep(2);
    await recordEggStep(3);
    expect(h.writes).toHaveLength(3);
    expect(h.reads, 'the stored row was fetched before every write').toBe(1);

    // With the cache cleared the read happens again.
    __resetEggAttemptLog();
    await recordEggStep(1);
    expect(h.reads).toBe(2);
  });
});

describe('who is not logged', () => {
  it('NOT A GUEST — a thrown-away account is a row nobody can put a name to', async () => {
    h.user = { uid: 'ghost', isAnonymous: true };
    expect(await recordEggStep(1)).toBe(false);
    expect(h.writes).toHaveLength(0);
  });

  it('and not somebody signed out', async () => {
    h.user = null;
    expect(await recordEggStep(1)).toBe(false);
    expect(h.writes).toHaveLength(0);
  });

  it('and not a step number that cannot exist', async () => {
    for (const bad of [0, -1, 4, 1.5, '2', null, undefined, NaN]) {
      expect(await recordEggStep(bad), `step ${String(bad)} was written`).toBe(false);
    }
    expect(h.writes).toHaveLength(0);
  });
});

describe('it cannot cost anybody the run', () => {
  it('SWALLOWS A REFUSED WRITE, rather than throwing into a tap handler', async () => {
    /**
     * This is reached from the onClick of a sound button and two tabs, on a
     * one-minute clock. A rejection escaping here would be an unhandled
     * rejection at best and, in the version where the caller awaited it, a
     * dead sequence with nothing on screen to explain it.
     */
    h.failWrite = true;
    await expect(recordEggStep(1)).resolves.toBe(false);
  });

  it('STILL WRITES WHEN THE READ FAILS, which is how the log shipped dead', async () => {
    /**
     * THE BUG, in the half of it that is this module's fault.
     *
     * `allow read` on eggAttempts was admin-only, and this reads the stored
     * watermark before writing. So every non-admin's read was refused, the
     * catch swallowed it exactly as designed, and nobody but the admin was
     * ever logged — a panel that said one person had been hunting when two
     * had.
     *
     * The rule is fixed. This is the belt: a read that fails for ANY reason —
     * a tunnel, a rule nobody noticed — must cost a watermark and not the row.
     * It is safe because the rule is the real watermark, so a write that would
     * fall is refused by the server rather than by a guess here.
     */
    h.failRead = true;
    expect(await recordEggStep(1), 'a failed read threw the write away').toBe(true);
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0].data.best).toBe(1);
  });

  it('and does not remember a failed read as a watermark of zero', async () => {
    /**
     * The read that fails tells us NOTHING, so nothing may be remembered from
     * it — otherwise one bad read early in a session would have every later
     * write claiming the watermark was 0.
     *
     * The case that proves it is a failed read AND a refused write, because a
     * write that SUCCEEDS is itself proof of the watermark: the rule refuses a
     * `best` that falls, so the server accepting 1 means the stored value was
     * at most 1 and caching that is sound. It is the refusal that leaves us
     * knowing nothing, and that is the state the next step must re-read from.
     */
    h.failRead = true; h.failWrite = true;
    expect(await recordEggStep(1)).toBe(false);
    expect(h.reads).toBe(1);

    h.failRead = false; h.failWrite = false;
    h.stored = { best: 2, tries: 4 };
    expect(await recordEggStep(3)).toBe(true);
    expect(h.reads, 'the failed read was cached instead of retried').toBe(2);
    expect(await recordEggStep(1), 'it wrote under the watermark it had just read')
      .toBe(false);
  });

  it('and an offline write is still swallowed', async () => {
    h.failWrite = true;
    await expect(recordEggStep(1)).resolves.toBe(false);
  });

  it('and nothing in the app awaits it', () => {
    // The two call sites fire and forget on purpose. An `await` in either
    // would put a network round trip between a tap and the toast.
    for (const f of ['src/components/EggStepToast.jsx', 'src/components/EasterEggPrize.jsx']) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, `${f} awaits the attempt log`).not.toMatch(/await\s+startEggAttemptLog/);
    }
  });
});

describe('wired to the real sequence', () => {
  it('LOGS EACH STEP AS IT LANDS, driven by the actual taps', async () => {
    startEggAttemptLog();
    runWholeThing();
    // The listeners fire synchronously; the writes they start do not.
    await new Promise((r) => setTimeout(r, 0));
    expect(h.writes.map((w) => w.data.best),
      'the steps were not recorded as the taps landed').toEqual([1, 2, 3]);
  });

  it('writes NOTHING for a player who never gets a step in', async () => {
    // The whole reason it fires on a step boundary and not on a tap: the first
    // tap of this sequence is somebody turning the roulette dealer off.
    startEggAttemptLog();
    for (let i = 0; i < 4; i++) noteEggStep('sound');
    await new Promise((r) => setTimeout(r, 0));
    expect(h.writes, 'four taps of a sound button put somebody in the log').toHaveLength(0);
  });

  it('starts listening once, however many screens ask', async () => {
    startEggAttemptLog();
    startEggAttemptLog();
    startEggAttemptLog();
    for (let i = 0; i < 5; i++) noteEggStep('sound');
    await new Promise((r) => setTimeout(r, 0));
    expect(h.writes, 'each mount added another listener and another write')
      .toHaveLength(1);
  });

  it('THE FINISH COUNTS AS THE STEP AFTER THE LAST MID-SEQUENCE ONE', () => {
    // Derived rather than written as 3, so a fourth step added to the egg does
    // not quietly leave the log capping at three. The rules bound `best` at 3
    // and would have to move with it, which is what this pins.
    expect(EGG_FINAL_STEP).toBe(EGG_STEP_ENDS.length + 1);
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const clause = rules.match(/function eggAttemptMine\(uid\)[\s\S]*?\n {4}\}/)?.[0] || '';
    expect(clause, 'the rule no longer bounds best, or does it at another number')
      .toContain(`d.best <= ${EGG_FINAL_STEP}`);
  });
});

describe('nothing is paid on it, which is the whole reason it is allowed to exist', () => {
  it('THE MODULE CANNOT TOUCH COINS, not merely does not', async () => {
    /**
     * `best` is a number a browser chose and no rule can referee the taps. The
     * only thing standing between that and an exploit is that no payout reads
     * it. So: this module writes one collection and imports no coin path at
     * all, and the day somebody wires one in, this fails.
     */
    const src = fs.readFileSync('src/utils/eggAttemptLog.js', 'utf8');
    // The IMPORTS, not the whole file: the header talks about coins at length
    // and should be allowed to, and a test that broke on a word in a comment
    // would be fixed by deleting the comment.
    const imports = src.match(/^import .*$/gm).join('\n');
    expect(imports, 'the attempt log imports a coin path')
      .not.toMatch(/economy|coinLog|coins/);
    const cols = [...src.matchAll(/doc\(db,\s*'([^']+)'/g)].map((m) => m[1]);
    expect([...new Set(cols)], 'it writes somewhere other than its own collection')
      .toEqual(['eggAttempts']);
  });

  it('AND THE PAYOUT DOES NOT READ IT', () => {
    // The bound is `eggFoundAt` on the user document, inside a transaction.
    // A Cloud Function that consulted eggAttempts would be taking a browser's
    // word for ten billion coins.
    const fns = fs.readFileSync('functions/index.js', 'utf8');
    expect(fns, 'a Cloud Function reads the attempt log').not.toContain('eggAttempts');
  });
});
