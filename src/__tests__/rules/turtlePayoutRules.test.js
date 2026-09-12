/**
 * turtlePayoutRules.test.js — the payloads the CLIENT actually sends, against
 * the real ruleset.
 *
 * ── WHY THIS FILE IS SEPARATE FROM firestoreRules.test.js ───────────────────
 *
 * Because that file could not have caught either of the two bugs this was
 * written for, and neither could any test shaped like it. It builds each
 * payload by hand, and it builds it the way the RULE spells things:
 *
 *     coins: increment(7000), ttAt: serverTimestamp()
 *
 * The client had been sending `ttCollectAt` since the feature shipped. The rule
 * was right, the test agreed with the rule, and every satchel collection in the
 * game was refused — the write matched no clause in the dispatcher, the satchel
 * emptied anyway (its turtle-doc half is a separate clause), and the coins never
 * arrived. 546 rules tests, all green, all typing their own payloads.
 *
 * The second was the one a player reported: a charm left on the turtle made the
 * write that ENDS a rescue fail isTurtleQuestEnd, so a won rescue could not be
 * banked and — because `tried: true` was already written — could not be walked
 * away from either. The turtle was stuck captured for good.
 *
 * So every case below seeds the state a real player is in and sends the shape
 * the client sends, with the OLD shape asserted denied right beside it. A case
 * that only checks the new shape passes just as well on a rule that admits
 * everything.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, increment, serverTimestamp, Timestamp } from 'firebase/firestore';
import fs from 'fs';

let env;
const PLAYER = 'player1';

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: `demo-turtle-${Date.now()}`,
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
      host: '127.0.0.1',
      port: 8089,
    },
  });
});
afterAll(async () => { if (env) await env.cleanup(); });
beforeEach(async () => { if (env) await env.clearFirestore(); });

const seed = (path, id, data) => env.withSecurityRulesDisabled(
  (ctx) => setDoc(doc(ctx.firestore(), path, id), data));
const as = (uid) => env.authenticatedContext(uid, {
  email: `${uid}@example.com`, email_verified: true,
}).firestore();
const attempt = async (db, path, id, payload) => {
  try { await updateDoc(doc(db, path, id), payload); return 'allowed'; }
  catch { return 'denied'; }
};
const ago = (s) => Timestamp.fromMillis(Date.now() - s * 1000);

/** A maxed turtle, taken on a finished Epic Voyage, one rescue already spent. */
const captured = (extra = {}) => ({
  name: 'Shelly', color: 'violet', pattern: 'plates',
  fortune: 10, speed: 10, shell: 10, satchel: 10, prestige: 50,
  lifetime: 5000000, voyages: 40, collectedAt: ago(7200),
  quest: { tier: 'epic', startedAt: ago(40000), ms: 36000000, captured: true, tried: true },
  ...extra,
});

/** What resolveEscape sends to turtles/{uid}, as it sends it. */
const escapeEnd = (over = {}) => ({
  quest: null,
  collectedAt: serverTimestamp(),
  lifetime: increment(990000),
  voyages: increment(1),
  charms: null,
  ...over,
});

describe('ending a rescue', () => {
  it('is allowed on a turtle carrying no charm', async () => {
    // The control. Without it every case below could be passing because the
    // seeded turtle is malformed rather than because of the charm.
    await seed('turtles', PLAYER, captured());
    expect(await attempt(as(PLAYER), 'turtles', PLAYER, escapeEnd())).toBe('allowed');
  });

  it('IS REFUSED IF THE CHARM IS LEFT ON — the bug, from the rules side', async () => {
    // The exact payload the client used to send: no `charms` key at all.
    await seed('turtles', PLAYER, captured({ charms: { lure: true } }));
    const { charms, ...withoutClearingCharms } = escapeEnd();
    expect(charms).toBe(null);   // the key this case is about removing
    expect(await attempt(as(PLAYER), 'turtles', PLAYER, withoutClearingCharms),
      'the rules now let a quest end with a charm still on the turtle, which '
      + 'means the fix in resolveEscape is no longer the thing holding this')
      .toBe('denied');
  });

  it('IS ALLOWED ONCE THE CHARM IS CLEARED, which is what the client sends now', async () => {
    await seed('turtles', PLAYER, captured({ charms: { lure: true } }));
    expect(await attempt(as(PLAYER), 'turtles', PLAYER, escapeEnd()),
      'a rescue on a charmed turtle still cannot be banked — the turtle is '
      + 'stuck captured and can never be sent out again')
      .toBe('allowed');
  });

  it('is allowed for a LOST rescue too, which is how a stuck turtle gets home', async () => {
    // The "already spent" screen's one button, on a charmed turtle. It was
    // refused identically, and that is what turned a lost payout into a save
    // nothing could move.
    await seed('turtles', PLAYER, captured({ charms: { banner: true } }));
    expect(await attempt(as(PLAYER), 'turtles', PLAYER,
      escapeEnd({ lifetime: increment(0) }))).toBe('allowed');
  });
});

describe('the rescue payout itself', () => {
  it('pays 990,000 with the six-hour clock clear', async () => {
    // The number from the report, on the tier it came from: an Epic Voyage at
    // 6x. Well inside MAX_ESCAPE, so the ceiling was never what refused it.
    await seed('users', PLAYER, { coins: 500, ttEscapeAt: ago(30000) });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(990000), ttEscapeAt: serverTimestamp(),
    })).toBe('allowed');
  });

  it('refuses it inside the six hours, which is what markAttempt checks for', async () => {
    await seed('users', PLAYER, { coins: 500, ttEscapeAt: ago(600) });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(990000), ttEscapeAt: serverTimestamp(),
    })).toBe('denied');
  });
});

describe('emptying the satchel', () => {
  it('IS REFUSED WITH ttCollectAt — what the client sent for the whole of its life', async () => {
    await seed('users', PLAYER, { coins: 500, ttAt: ago(21600) });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(7000), ttCollectAt: serverTimestamp(),
    }), 'a clause for ttCollectAt has appeared — then the client fix is no '
      + 'longer what makes the satchel pay, and one of the two is now dead')
      .toBe('denied');
  });

  it('IS ALLOWED WITH ttAt, which is what it sends now', async () => {
    await seed('users', PLAYER, { coins: 500, ttAt: ago(21600) });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(7000), ttAt: serverTimestamp(),
    })).toBe('allowed');
  });

  it('works on a player who has never collected, which is everybody', async () => {
    // `ttAt` has never been written by any client, so the first collection
    // after this ships lands on a document that has no such field. The rule
    // defaults it to 1970 and scales the payout by elapsed time, so the very
    // first one must not be refused for having no clock to measure from.
    await seed('users', PLAYER, { coins: 500 });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(7000), ttAt: serverTimestamp(),
    })).toBe('allowed');
  });

  it('still rate-limits a second collection a minute later', async () => {
    // What the stamp is FOR. The trickle is bounded by what the satchel could
    // have accrued since the last collection, so tapping twice pays pennies.
    await seed('users', PLAYER, { coins: 500, ttAt: ago(60) });
    expect(await attempt(as(PLAYER), 'users', PLAYER, {
      coins: increment(7000), ttAt: serverTimestamp(),
    })).toBe('denied');
  });
});
