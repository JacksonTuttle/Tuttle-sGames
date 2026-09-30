/**
 * attackProbe.test.js - SCRATCH. security-breaker probe, delete after reading.
 * Every case here ATTEMPTS an attack and expects 'denied'. Anything that comes
 * back 'allowed' is a real finding.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  doc, setDoc, updateDoc, increment, serverTimestamp, Timestamp, getDocs,
  collection, query, where, limit,
} from 'firebase/firestore';
import fs from 'fs';

let env;
const ATTACKER = 'attacker1';
const VICTIM = 'victim1';

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: `demo-probe-${Date.now()}`,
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
const create = async (db, path, id, data) => {
  try { await setDoc(doc(db, path, id), data); return 'allowed'; } catch { return 'denied'; }
};
const upd = async (db, path, id, payload) => {
  try { await updateDoc(doc(db, path, id), payload); return 'allowed'; } catch { return 'denied'; }
};
const ago = (s) => Timestamp.fromMillis(Date.now() - s * 1000);

const receipt = (over = {}) => ({
  attackerUid: ATTACKER, attackerTurtle: 'Shelly',
  defenderUid: VICTIM, defenderTurtle: 'Nibs',
  attackerWon: true, amount: 1125000, tier: 'epic',
  settled: false, unsettledFor: VICTIM, createdAt: serverTimestamp(), ...over,
});

describe('ATTACK 1 - a forged receipt on a GRAND road', () => {
  it('is refused, because no honest battle can happen there (encounterChance 0)', async () => {
    for (const road of ['odyssey', 'maelstrom', 'sunless', 'starless', 'leviathan']) {
      expect(await create(as(ATTACKER), 'battles', `g_${road}`, receipt({ tier: road })),
        `a grand-road receipt on ${road} is accepted`).toBe('denied');
    }
  });

  it('cannot carry more than an ordinary road even so', async () => {
    expect(await create(as(ATTACKER), 'battles', 'over',
      receipt({ tier: 'leviathan', amount: 1125001 }))).toBe('denied');
  });
});

describe('ATTACK 2 - billing a stranger who was never on the road', () => {
  it('is refused when the victim has no turtle at all', async () => {
    await seed('users', VICTIM, { coins: 5000000 });
    // No turtles/victim1 document. No quest. Nothing to rob.
    expect(await create(as(ATTACKER), 'battles', 'b1', receipt())).toBe('denied');
  });

  it('is rate-limited: a second receipt against the same victim is refused', async () => {
    await seed('users', VICTIM, { coins: 5000000 });
    await create(as(ATTACKER), 'battles', 'b1', receipt());
    expect(await create(as(ATTACKER), 'battles', 'b2', receipt())).toBe('denied');
  });

  it('cannot be written twenty times in a row', async () => {
    const results = [];
    for (let i = 0; i < 20; i++) {
      results.push(await create(as(ATTACKER), 'battles', `spam${i}`, receipt()));
    }
    expect(results.filter(r => r === 'allowed').length,
      'receipts can be mass-produced against one victim').toBeLessThan(2);
  });
});

describe('ATTACK 3 - the victim-side debit, repeated', () => {
  it('has a cooldown, so a drained victim cannot be drained again in one visit', async () => {
    await seed('users', VICTIM, { coins: 10000000, ttBattleAt: ago(1) });
    const pay = () => upd(as(VICTIM), 'users', VICTIM, {
      coins: increment(-1125000), ttBattleAt: serverTimestamp(),
    });
    expect(await pay()).toBe('allowed');   // the honest first settle
    expect(await pay(), 'a second debit lands with no cooldown at all').toBe('denied');
  });
});

describe('ATTACK 4 - the credit side, without any battle document', () => {
  it('requires a battle receipt to exist', async () => {
    await seed('users', ATTACKER, { coins: 100, ttBattleAt: ago(99999) });
    expect(await upd(as(ATTACKER), 'users', ATTACKER, {
      coins: increment(1125000), ttBattleAt: serverTimestamp(),
    }), 'a battle credit is payable with no battle anywhere').toBe('denied');
  });
});

describe('ATTACK 5 - roads and the grand ceiling', () => {
  it('refuses a quest on a road the turtle has never found', async () => {
    await seed('turtles', ATTACKER, {
      name: 'Shelly', fortune: 1, speed: 1, shell: 1, satchel: 1,
      quest: null, roads: [], collectedAt: ago(10), createdAt: ago(10),
    });
    expect(await upd(as(ATTACKER), 'turtles', ATTACKER, {
      quest: { tier: 'leviathan', startedAt: serverTimestamp(), ms: 4896000 },
    }), 'a fresh turtle can walk the Leviathan road on its first trip').toBe('denied');
  });

  it('refuses granting the whole map in one write', async () => {
    await seed('turtles', ATTACKER, {
      name: 'Shelly', fortune: 1, speed: 1, shell: 1, satchel: 1,
      quest: { tier: 'short', startedAt: ago(9000), ms: 7200000 },
      roads: [], collectedAt: ago(9000), createdAt: ago(9000), lifetime: 0, voyages: 0,
    });
    expect(await upd(as(ATTACKER), 'turtles', ATTACKER, {
      quest: null, collectedAt: serverTimestamp(), charms: null,
      roads: ['reef', 'kelp', 'trade', 'wreck', 'trench', 'deep', 'monsoon',
        'odyssey', 'maelstrom', 'sunless', 'starless', 'leviathan'],
    })).toBe('denied');
  });

  it('holds the grand cooldown: two 13.5M claims in a day', async () => {
    await seed('users', ATTACKER, { coins: 100, ttGrandAt: ago(90000) });
    expect(await upd(as(ATTACKER), 'users', ATTACKER, {
      coins: increment(13500000), ttGrandAt: serverTimestamp(),
    })).toBe('allowed');
    expect(await upd(as(ATTACKER), 'users', ATTACKER, {
      coins: increment(13500000), ttGrandAt: serverTimestamp(),
    }), 'the grand cooldown is not holding').toBe('denied');
  });

  it('holds the grand ceiling at 13,500,000 exactly', async () => {
    await seed('users', ATTACKER, { coins: 100, ttGrandAt: ago(90000) });
    expect(await upd(as(ATTACKER), 'users', ATTACKER, {
      coins: increment(13500001), ttGrandAt: serverTimestamp(),
    })).toBe('denied');
  });

  it('refuses a quest on a road that does not exist', async () => {
    await seed('turtles', ATTACKER, {
      name: 'Shelly', fortune: 1, speed: 1, shell: 1, satchel: 1,
      quest: null, roads: [], collectedAt: ago(10), createdAt: ago(10),
    });
    expect(await upd(as(ATTACKER), 'turtles', ATTACKER, {
      quest: { tier: 'infinite', startedAt: serverTimestamp(), ms: 4896000 },
    })).toBe('denied');
  });

  it('refuses a grand quest shorter than the grand road really is', async () => {
    await seed('turtles', ATTACKER, {
      name: 'Shelly', fortune: 10, speed: 10, shell: 10, satchel: 10,
      quest: null, roads: [], collectedAt: ago(10), createdAt: ago(10),
    });
    expect(await upd(as(ATTACKER), 'turtles', ATTACKER, {
      quest: { tier: 'leviathan', startedAt: serverTimestamp(), ms: 4896000 },
    }), 'a 72-hour road can be walked in 81 minutes').toBe('denied');
  });
});

describe('ATTACK 6 - laundering the mint through a forged loss', () => {
  it('refuses a receipt that PAYS the defender (attackerWon false) from a stranger', async () => {
    // Two accounts: A signs a receipt saying B beat him for a full haul.
    // B then credits himself under isValidTurtleBattle with a paper trail.
    expect(await create(as(ATTACKER), 'battles', 'gift',
      receipt({ attackerWon: false, amount: 1125000 }))).toBe('denied');
  });
});

describe('ATTACK 7 - the victim query', () => {
  it('cannot be used to enumerate other peoples battles', async () => {
    await seed('battles', 'b1', { ...receipt(), createdAt: new Date() });
    let out = 'denied';
    try {
      await getDocs(query(collection(as('nosy'), 'battles'),
        where('unsettledFor', '==', VICTIM), limit(20)));
      out = 'allowed';
    } catch { out = 'denied'; }
    expect(out).toBe('denied');
  });
});
