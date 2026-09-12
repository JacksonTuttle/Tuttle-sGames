/**
 * turtleFieldNames.test.js — the client sends the field names the rules
 * dispatch on, and every turtle payout is one write.
 *
 * ── TWO LIVE BUGS, BOTH INVISIBLE, BOTH FOUND FROM ONE SCREENSHOT ───────────
 *
 * "I did the lock thing which was 6 times, which I would have got 990,000
 * coins. It said not enough permission. I go out and go back in and it says
 * the rescue was already spent. I never received the coins."
 *
 * THE RESCUE. resolveEscape's turtle-doc write goes through isTurtleQuestEnd,
 * which ends with `request.resource.data.get('charms', null) == null` — a quest
 * may not end with a charm still hung on it. claimQuest sends `charms: null`;
 * resolveEscape did not. So a player who hung a Trailmarker or a Banner and was
 * then captured had the write refused, and it STAYED refused: `tried: true` was
 * already on the doc, so the screen offered "the rescue was already spent" and
 * its one button sends the same shape again. The turtle could never come home
 * and never be sent out. Not a lost payout — a bricked save.
 *
 * A Shellward Charm turns a capture into an ordinary homecoming, so the charm
 * most people carry never reaches this path. That is why it took this long.
 *
 * THE SATCHEL, found while checking the first. collectSatchel stamped
 * `ttCollectAt`. The rules dispatch a user-doc write by its exact changed-field
 * set and the satchel's only clause is `hasOnly(['coins', 'ttAt'])`, so the
 * write matched nothing — and could not fall through to the plain-profile-edit
 * branch either, which refuses anything touching protectedUserFields() with
 * `coins` first on that list. Every collection in the game was refused, and the
 * satchel emptied anyway because its turtle-doc half is a separate clause.
 * `ttCollectAt` appears nowhere in firestore.rules at all.
 *
 * ── WHY 546 RULES TESTS DID NOT NOTICE EITHER ───────────────────────────────
 *
 * They write the payload by hand, and they write it the way the RULE spells it:
 *
 *     coins: increment(7000), ttAt: serverTimestamp()
 *
 * which passes against a client that has never sent that field. A rules test
 * that types its own payload proves the rule and nothing else. So these read
 * the field names out of the CLIENT and check them against firestore.rules —
 * the two halves that actually have to agree.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';

const h = vi.hoisted(() => ({ writes: [], batches: [], committed: 0, user: {} }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ path: `${col}/${id}` }),
  getDoc: async () => ({ exists: () => true, data: () => h.user }),
  getDocFromServer: async () => ({ exists: () => true, data: () => h.user }),
  setDoc: async () => {},
  deleteDoc: async () => {},
  updateDoc: async (ref, data) => { h.writes.push({ path: ref.path, data, batched: false }); },
  onSnapshot: () => () => {},
  collection: () => ({}),
  query: () => ({}),
  where: () => ({}),
  limit: () => ({}),
  getDocs: async () => ({ docs: [] }),
  addDoc: async () => ({ id: 'x' }),
  arrayUnion: (...v) => ({ __union: v }),
  increment: (n) => ({ __increment: n }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
  writeBatch: () => {
    const ops = [];
    h.batches.push(ops);
    return {
      update: (ref, data) => { ops.push({ path: ref.path, data, batched: true }); h.writes.push({ path: ref.path, data, batched: true }); },
      set: (ref, data) => { ops.push({ path: ref.path, data, batched: true }); h.writes.push({ path: ref.path, data, batched: true }); },
      commit: async () => { h.committed += 1; },
    };
  },
}));

const T = await import('../../utils/turtle/turtle');

const rules = fs.readFileSync('firestore.rules', 'utf8');

/** The field sets the users/{uid} dispatcher will accept, as written. */
const USER_CLAUSES = [...rules.matchAll(/affected\.hasOnly\((\[[^\]]*\])\)/g)]
  .map(m => (m[1].match(/'([^']+)'/g) || []).map(s => s.replace(/'/g, '')));

/** The keys of the write this client made to users/{uid}. */
const userWriteKeys = () => Object.keys(
  h.writes.filter(w => w.path === 'users/u1').at(-1)?.data || {}).sort();
const turtleWrite = () => h.writes.filter(w => w.path === 'turtles/u1').at(-1);

/** Does any dispatcher clause admit exactly these fields? */
const admitted = (keys) => USER_CLAUSES.some(c => keys.every(k => c.includes(k)));

const turtle = (over = {}) => ({
  name: 'Shelly', fortune: 10, speed: 10, shell: 10, satchel: 10, prestige: 0,
  lifetime: 0, voyages: 3,
  collectedAt: { toMillis: () => Date.now() - 6 * 3600 * 1000 },
  ...over,
});
const capturedOnEpic = (over = {}) => turtle({
  quest: {
    tier: 'epic', ms: 1000,
    startedAt: { toMillis: () => Date.now() - 40 * 3600 * 1000 },
    captured: true, tried: true,
  },
  ...over,
});

beforeEach(() => { h.writes = []; h.batches = []; h.committed = 0; h.user = {}; });

describe('the rules dispatcher is a list of exact field sets', () => {
  it('is being read, or every check below is vacuous', () => {
    expect(USER_CLAUSES.length).toBeGreaterThan(20);
    expect(USER_CLAUSES.some(c => c.includes('ttAt'))).toBe(true);
  });

  it('has no clause for `ttCollectAt` — the name the client used to send', () => {
    expect(rules, 'if this name is in the rules now, the fix below is the wrong '
      + 'half of the pair').not.toContain('ttCollectAt');
  });
});

describe('emptying the satchel', () => {
  it('STAMPS ttAt, WHICH IS THE FIELD THE RULE DISPATCHES ON', async () => {
    await T.collectSatchel('u1', turtle());
    const keys = userWriteKeys();
    expect(keys, 'the satchel write carries a field no clause names, so every '
      + 'collection in the game is refused and the trickle never pays')
      .toEqual(['coins', 'ttAt']);
    expect(admitted(keys)).toBe(true);
  });

  it('pays and stamps in ONE batch, so a refusal cannot empty it for nothing', async () => {
    await T.collectSatchel('u1', turtle());
    expect(h.committed).toBe(1);
    expect(h.writes.every(w => w.batched),
      'the satchel is emptied by one write and paid by another — a refusal '
      + 'between them loses the trickle').toBe(true);
    expect(h.writes.map(w => w.path).sort()).toEqual(['turtles/u1', 'users/u1']);
  });

  it('writes nothing at all when there is nothing in it', async () => {
    // The control: a no-op collection must not stamp the clock, or tapping an
    // empty satchel would start a cooldown against the next real one.
    expect(await T.collectSatchel('u1', turtle({
      collectedAt: { toMillis: () => Date.now() },
    }))).toBe(0);
    expect(h.writes).toHaveLength(0);
  });
});

describe('finishing a rescue', () => {
  it('CLEARS THE CHARM, which is what isTurtleQuestEnd demands', async () => {
    await T.resolveEscape('u1', capturedOnEpic({ charms: { lure: true } }), 0);
    expect(turtleWrite().data, 'the quest-end write leaves a charm on the '
      + 'turtle, so the rules refuse it and the rescue can never be finished — '
      + 'the turtle is stuck captured for good')
      .toHaveProperty('charms', null);
  });

  it('clears it on a LOST rescue too, or the same turtle is stuck', async () => {
    // The path the "already spent" screen's one button takes. It was refused
    // in exactly the same way, which is what turned a lost payout into a
    // turtle that could never come home.
    await T.resolveEscape('u1', capturedOnEpic({ charms: { banner: true } }), null);
    expect(turtleWrite().data).toHaveProperty('charms', null);
  });

  it('matches what the rule actually checks for', () => {
    const at = rules.indexOf('function isTurtleQuestEnd');
    const fn = rules.slice(at, rules.indexOf('\n    }', at));
    expect(fn, 'the charm condition has moved — this test is now guarding '
      + 'nothing').toMatch(/get\('charms', null\) == null/);
  });

  it('CLEARS THE QUEST AND PAYS IN ONE BATCH', async () => {
    await T.resolveEscape('u1', capturedOnEpic(), 0);
    expect(h.committed).toBe(1);
    expect(h.writes.every(w => w.batched),
      'the rescue is settled by two sequential writes again — a refused payout '
      + 'leaves the quest cleared and the coins unpaid, with nothing owing them')
      .toBe(true);
    expect(h.writes.map(w => w.path).sort()).toEqual(['turtles/u1', 'users/u1']);
  });

  it('pays through a field set the dispatcher admits', async () => {
    await T.resolveEscape('u1', capturedOnEpic(), 0);
    const keys = userWriteKeys();
    expect(keys).toEqual(['coins', 'ttEscapeAt']);
    expect(admitted(keys)).toBe(true);
  });

  it('sends no coin write at all when he was not freed', async () => {
    // A losing rescue still ends the quest, and must not stamp the escape
    // clock — that clock is a six-hour cooldown, and spending it on a payout
    // of zero would block the next real rescue.
    await T.resolveEscape('u1', capturedOnEpic(), null);
    expect(h.writes.map(w => w.path)).toEqual(['turtles/u1']);
    expect(h.committed).toBe(1);
  });

  it('stamps the GRAND clock on a grand road, not the ordinary one', async () => {
    // Two clocks, two ceilings. Crossing them would refuse an honest grand
    // rescue, which is the largest payout in the game.
    const grand = turtle({
      quest: {
        tier: 'odyssey', ms: 1000,
        startedAt: { toMillis: () => Date.now() - 80 * 3600 * 1000 },
        captured: true, tried: true,
      },
    });
    await T.resolveEscape('u1', grand, 0);
    expect(userWriteKeys()).toEqual(['coins', 'ttGrandAt']);
  });
});

describe('buying a rank', () => {
  it('takes the coins and grants the rank in one batch', async () => {
    // It paid first and ranked up second, under a comment calling that the
    // safe order. For a purchase it is the unsafe one: a failure between them
    // is the player having paid and got nothing.
    h.user = { coins: 100000000 };
    // A rank is gated on voyages and lifetime as well as coins — see
    // rankAllowed. Seeded past both so this measures the WRITE and not the gate.
    await T.upgradeTrack('u1', turtle({
      fortune: 1, speed: 1, shell: 1, satchel: 1, voyages: 500, lifetime: 50000000,
    }), 'fortune');
    expect(h.committed).toBe(1);
    expect(h.writes.every(w => w.batched)).toBe(true);
    expect(h.writes.map(w => w.path).sort()).toEqual(['turtles/u1', 'users/u1']);
  });
});

describe('the cooldown check in front of a payout', () => {
  it('READS FROM THE SERVER, not from the phone’s cached copy', () => {
    // getDoc may answer out of the local copy, which on a phone shut in a
    // pocket since the last claim can be hours stale — it would report a
    // cooldown clear that the server knows is not, wave the claim through, and
    // leave the rule to refuse the payout. This function exists to stop that.
    const src = fs.readFileSync('src/utils/turtle/turtle.js', 'utf8');
    const fn = src.slice(src.indexOf('export async function payoutWaitFor'),
      src.indexOf('export function bankWaitReason'));
    expect(fn).toContain('getDocFromServer');
    expect(fn, 'a cached read makes the guard advice').not.toMatch(/\bgetDoc\(/);
  });
});
