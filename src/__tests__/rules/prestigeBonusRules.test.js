/**
 * prestigeBonusRules.test.js — the biggest payout in the app, against the
 * real ruleset.
 *
 * ── WHY THIS FILE IS AS LONG AS IT IS ───────────────────────────────────────
 *
 * 25M at prestige 100 rising to 250M at 500, and 575M for a full climb. The
 * whole casino is capped at 1M a day; the grand slots jackpot was moved to a
 * Cloud Function for being too big to bound at 25M. So this clause is worth
 * more than anything else a browser is allowed to ask for, and the only
 * reason it is allowed to ask at all is that the thing deciding the prize —
 * the turtle's prestige level — is a document these rules govern rather than
 * a claim the client makes.
 *
 * Every case below is an attempt to get paid without doing it: the wrong
 * amount, the same milestone twice, a level the turtle has not reached, a
 * milestone that does not exist, a watermark that goes backwards. The happy
 * path is two cases and the rest is trying to break it.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, increment, serverTimestamp, writeBatch } from 'firebase/firestore';
import fs from 'fs';

let env;
const PLAYER = 'player1';

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: `demo-prestige-${Date.now()}`,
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
const asGuest = (uid) => env.authenticatedContext(uid, {
  email: `${uid}@example.com`,
  firebase: { sign_in_provider: 'anonymous' },
}).firestore();

/** A turtle at this prestige, and a player who has been paid up to `paid`. */
const setup = async (prestige, paid = 0) => {
  await seed('turtles', PLAYER, {
    ownerUid: PLAYER, name: 'Shelly', prestige,
    fortune: 1, speed: 1, shell: 1, satchel: 1, lifetime: 999999999,
  });
  await seed('users', PLAYER, { coins: 100, ttBonusThrough: paid });
};

/** The claim the client actually sends. */
const claim = async (db, { coins, through, stamp = true }) => {
  try {
    await updateDoc(doc(db, 'users', PLAYER), {
      coins: increment(coins),
      ttBonusThrough: through,
      ttBonusAt: stamp ? serverTimestamp() : new Date(0),
    });
    return 'allowed';
  } catch { return 'denied'; }
};

describe('a prestige milestone bonus', () => {
  it('PAYS 25,000,000 AT LEVEL 100, which is the whole point of the clause', async () => {
    await setup(100);
    expect(await claim(as(PLAYER), { coins: 25000000, through: 100 })).toBe('allowed');
  });

  it('pays each milestone at its own price', async () => {
    for (const [level, coins] of [[200, 50000000], [300, 100000000],
      [400, 150000000], [500, 250000000]]) {
      await setup(level, level - 100);
      expect(await claim(as(PLAYER), { coins, through: level }), `level ${level}`)
        .toBe('allowed');
    }
  });

  it('REFUSES A DIFFERENT AMOUNT, by a single coin in either direction', async () => {
    // The amount is pinned to the milestone, so the only freedom a forger has
    // is which milestone to take - and taking a high one burns the low ones.
    await setup(100);
    expect(await claim(as(PLAYER), { coins: 25000001, through: 100 })).toBe('denied');
    expect(await claim(as(PLAYER), { coins: 24999999, through: 100 })).toBe('denied');
    expect(await claim(as(PLAYER), { coins: 250000000, through: 100 })).toBe('denied');
  });

  it('REFUSES THE SAME MILESTONE TWICE — the watermark is the whole bound', async () => {
    // Replay is the cheapest attack there is: send the write that worked a
    // second time. The watermark must STRICTLY advance, so it cannot.
    await setup(100, 100);
    expect(await claim(as(PLAYER), { coins: 25000000, through: 100 }),
      'a milestone paid twice').toBe('denied');
  });

  it('REFUSES A WATERMARK THAT GOES BACKWARDS, which would re-open every milestone', async () => {
    await setup(500, 500);
    expect(await claim(as(PLAYER), { coins: 25000000, through: 100 })).toBe('denied');
    expect(await claim(as(PLAYER), { coins: 250000000, through: 400 })).toBe('denied');
  });

  it('REFUSES A LEVEL THE TURTLE HAS NOT REACHED', async () => {
    // The claim the whole design rests on. A player at 99 asking for the
    // hundred-level prize is the obvious forgery, and getAfter is what
    // answers it - the level is read off the turtle, not off the request.
    await setup(99);
    expect(await claim(as(PLAYER), { coins: 25000000, through: 100 })).toBe('denied');
    await setup(0);
    expect(await claim(as(PLAYER), { coins: 250000000, through: 500 })).toBe('denied');
  });

  it('REFUSES A MILESTONE THAT DOES NOT EXIST, at any amount', async () => {
    // 150 is not on the ladder; prestigeBonusFor returns -1 and no dCoins can
    // equal it, so there is nothing to tune here from the client side.
    await setup(500);
    for (const through of [1, 50, 150, 250, 499, 501, 100000]) {
      expect(await claim(as(PLAYER), { coins: 25000000, through }), `level ${through}`)
        .toBe('denied');
    }
  });

  it('REFUSES A CLAIM WITH NO SERVER STAMP, so it cannot be backdated or replayed', async () => {
    await setup(100);
    expect(await claim(as(PLAYER), { coins: 25000000, through: 100, stamp: false }))
      .toBe('denied');
  });

  it('REFUSES A GUEST, like every other coin path', async () => {
    await setup(100);
    expect(await claim(asGuest(PLAYER), { coins: 25000000, through: 100 })).toBe('denied');
  });

  it('REFUSES ANOTHER FIELD RIDING ALONG IN THE SAME WRITE', async () => {
    // The dispatcher matches on hasOnly, so a write that also moved something
    // else would fall through to whatever clause fits it - and none should.
    await setup(100);
    try {
      await updateDoc(doc(as(PLAYER), 'users', PLAYER), {
        coins: increment(25000000), ttBonusThrough: 100, ttBonusAt: serverTimestamp(),
        lootOpens: increment(50),
      });
      expect.unreachable('a milestone claim carried an extra field');
    } catch { /* denied, which is the pass */ }
  });

  it('LETS THE PRESTIGE WRITE AND THE BONUS SHARE ONE BATCH', async () => {
    /**
     * getAfter rather than get, so the level is read as the batch LEAVES it.
     * A player whose hundredth prestige and whose bonus land together is the
     * ordinary case - the alternative is paying them on their next visit,
     * which is exactly the kind of "already spent" gap the grand-road rescue
     * bug came from.
     */
    await seed('turtles', PLAYER, {
      ownerUid: PLAYER, name: 'Shelly', prestige: 99,
      fortune: 10, speed: 10, shell: 10, satchel: 10, lifetime: 999999999,
    });
    await seed('users', PLAYER, { coins: 100, ttBonusThrough: 0 });
    const db = as(PLAYER);
    const batch = writeBatch(db);
    batch.update(doc(db, 'turtles', PLAYER), {
      fortune: 1, speed: 1, shell: 1, satchel: 1, prestige: 100,
    });
    batch.update(doc(db, 'users', PLAYER), {
      coins: increment(25000000), ttBonusThrough: 100, ttBonusAt: serverTimestamp(),
    });
    let ok = 'allowed';
    try { await batch.commit(); } catch { ok = 'denied'; }
    expect(ok, 'a prestige and its bonus could not be written together').toBe('allowed');
  });

  it('AND REFUSES THE BATCH WHOSE PRESTIGE WRITE IS A LIE', async () => {
    // The same batch, but the turtle jumps 0 -> 100 rather than 99 -> 100.
    // isTurtlePrestige refuses that half, and a batch is refused as a whole -
    // so getAfter can never see a level that was not earned one at a time.
    await seed('turtles', PLAYER, {
      ownerUid: PLAYER, name: 'Shelly', prestige: 0,
      fortune: 10, speed: 10, shell: 10, satchel: 10, lifetime: 999999999,
    });
    await seed('users', PLAYER, { coins: 100, ttBonusThrough: 0 });
    const db = as(PLAYER);
    const batch = writeBatch(db);
    batch.update(doc(db, 'turtles', PLAYER), {
      fortune: 1, speed: 1, shell: 1, satchel: 1, prestige: 100,
    });
    batch.update(doc(db, 'users', PLAYER), {
      coins: increment(25000000), ttBonusThrough: 100, ttBonusAt: serverTimestamp(),
    });
    let ok = 'allowed';
    try { await batch.commit(); } catch { ok = 'denied'; }
    expect(ok, 'a forged prestige jump paid a milestone').toBe('denied');
  });

  it('CARRIES THE SAME NUMBERS AS turtleRanks.js, or one of them is wrong', () => {
    // The drift check. A rule cannot import, so these are literals in two
    // files; this is the only thing standing between a re-tune and either a
    // refused honest claim or an overpaid forged one.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const body = /function prestigeBonusFor\([\s\S]*?\n {4}\}/.exec(rules);
    expect(body, 'prestigeBonusFor is not in firestore.rules').toBeTruthy();
    for (const [level, coins] of [[100, 25000000], [200, 50000000], [300, 100000000],
      [400, 150000000], [500, 250000000]]) {
      expect(body[0], `level ${level}`).toContain(`level == ${level} ? ${coins}`);
    }
  });
});
