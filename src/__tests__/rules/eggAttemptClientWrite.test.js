/**
 * eggAttemptClientWrite.test.js — the REAL client writer against the REAL
 * rules.
 *
 * ── THE GAP THIS CLOSES, WHICH HAS NOW SWALLOWED TWO BUGS ───────────────────
 *
 * Everything about the hunters log is tested twice and neither test sees the
 * whole thing:
 *
 *   · eggAttemptLog.test.js runs the real recordEggStep() against a MOCKED
 *     Firestore, so the rule never evaluates. It cannot see a refusal.
 *   · firestoreRules.test.js runs the real rules against a HAND-ROLLED write,
 *     so the client code never runs. It cannot see the client sending a
 *     different shape from the one the case types out.
 *
 * The first bug lived exactly there: `allow read` was admin-only, the client
 * reads before it writes, and the panel showed one hunter for days. I wrote
 * at the time that the two halves never meet. They still did not, so this is
 * the file where they do — the actual module, talking to the actual emulator,
 * signed in as an ordinary player.
 *
 * `../../firebase` is pointed at an emulator context, which is the only mock
 * here. Everything downstream of it is the shipped code.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';

const PLAYER = 'client1';
const h = vi.hoisted(() => ({ db: null, user: null }));

// The ONE seam. Everything the module does with it is the real thing.
vi.mock('../../firebase', () => ({
  get db() { return h.db; },
  get auth() { return { currentUser: h.user }; },
}));

const { recordEggStep, __resetEggAttemptLog, EGG_FINAL_STEP } =
  await import('../../utils/eggAttemptLog');

let env;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: `demo-client-${Date.now()}`,
    firestore: {
      rules: (await import('node:fs')).readFileSync('firestore.rules', 'utf8'),
      host: '127.0.0.1',
      port: 8089,
    },
  });
});
afterAll(async () => { if (env) await env.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  __resetEggAttemptLog();
  h.db = env.authenticatedContext(PLAYER, {
    email: `${PLAYER}@example.com`, email_verified: true,
  }).firestore();
  h.user = { uid: PLAYER, isAnonymous: false };
});

/** What actually landed, read with the rules off. */
const stored = async () => {
  let out;
  await env.withSecurityRulesDisabled(async (ctx) => {
    out = (await getDoc(doc(ctx.firestore(), 'eggAttempts', PLAYER))).data();
  });
  return out || null;
};

describe('an ordinary player, writing their own row', () => {
  it('LANDS — the shape the client sends is the shape the rule accepts', async () => {
    /**
     * The whole point of the file. Every field, every type, every transform,
     * exactly as the shipped module sends them, judged by the shipped rules.
     *
     * Sabotage: tighten any clause of eggAttemptMine() past what the client
     * sends — `best` to a string, `tries` to a literal, a fourth field in
     * hasOnly — and this fails where neither existing suite would.
     */
    expect(await recordEggStep(1), 'the client could not write its own row').toBe(true);
    const row = await stored();
    expect(row, 'nothing reached the database').toBeTruthy();
    expect(row.best).toBe(1);
    expect(row.tries, 'increment() on a missing document did not resolve to 1').toBe(1);
    expect(row.at, 'the server stamp is missing').toBeTruthy();
  });

  it('AND SO DOES THE WHOLE RUN, step one to the finish', async () => {
    // The sequence as a real player produces it, through the real watermark
    // cache. A refusal at any step leaves `best` short of 3.
    for (let step = 1; step <= EGG_FINAL_STEP; step++) {
      expect(await recordEggStep(step), `step ${step} was refused`).toBe(true);
    }
    const row = await stored();
    expect(row.best, 'somebody who finished the egg is not recorded as having finished')
      .toBe(EGG_FINAL_STEP);
    expect(row.tries).toBe(EGG_FINAL_STEP);
  });

  it('and the row an admin would LIST is the row the client wrote', async () => {
    // The panel reads the collection as an admin. This is the join between
    // what gets written and what gets shown, which is the half the bug
    // report was about: "the load hunters wasn't loading my tester user".
    await recordEggStep(3);
    const adminDb = env.authenticatedContext('owner1', {
      email: 'jacksontuttlemail@gmail.com', email_verified: true,
    }).firestore();
    const { collection, getDocs } = await import('firebase/firestore');
    const snap = await getDocs(collection(adminDb, 'eggAttempts'));
    const ids = snap.docs.map((d) => d.id);
    expect(ids, 'the admin listing does not contain the player who just finished')
      .toContain(PLAYER);
    expect(snap.docs[0].data().best).toBe(3);
  });

  it('reads its own watermark back, which is what it writes against', async () => {
    // The first bug in one line: the client reads before it writes, and the
    // read being refused is silent.
    await recordEggStep(2);
    __resetEggAttemptLog();
    let read = 'denied';
    try { await getDoc(doc(h.db, 'eggAttempts', PLAYER)); read = 'allowed'; } catch { /* empty */ }
    expect(read, 'the client cannot read the watermark it must respect').toBe('allowed');
    // And a lower step after the reset is correctly declined by the client
    // rather than refused by the server.
    expect(await recordEggStep(1)).toBe(false);
    expect((await stored()).best).toBe(2);
  });
});

describe('what the server still refuses', () => {
  it('A GUEST, even though the client checks first', async () => {
    // Belt (the client's isAnonymous check) and braces (the rule's
    // !isGuest()). This exercises the braces by lying to the client.
    h.user = { uid: 'ghost1', isAnonymous: false };
    h.db = env.authenticatedContext('ghost1', {
      email: 'ghost1@example.com',
      firebase: { sign_in_provider: 'anonymous' },
    }).firestore();
    expect(await recordEggStep(1), 'a guest row reached the database').toBe(false);
  });

  it('and a row about somebody else, however the client is pointed', async () => {
    // The client always uses auth.currentUser.uid, so this lies to it: the
    // signed-in context is PLAYER and the module is told it is someone else.
    h.user = { uid: 'victim1', isAnonymous: false };
    expect(await recordEggStep(1)).toBe(false);
    let out;
    await env.withSecurityRulesDisabled(async (ctx) => {
      out = (await getDoc(doc(ctx.firestore(), 'eggAttempts', 'victim1'))).data();
    });
    expect(out, 'a row was written about another account').toBeFalsy();
  });

  it('and a hand-rolled write that is NOT what the client sends', async () => {
    // The control: proves the emulator in this file is actually enforcing
    // the ruleset, rather than every case above passing because nothing is.
    let verdict = 'allowed';
    try {
      await setDoc(doc(h.db, 'eggAttempts', PLAYER), { best: 9, tries: 1, at: new Date() });
    } catch { verdict = 'denied'; }
    expect(verdict, 'the rules are not being enforced in this file at all')
      .toBe('denied');
  });
});
