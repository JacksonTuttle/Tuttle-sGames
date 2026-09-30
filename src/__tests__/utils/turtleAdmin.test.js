/**
 * turtleAdmin.test.js — every button on the test panel, pressed.
 *
 * A panel of shortcuts whose own buttons are never pressed is the same problem
 * it exists to solve, one level up: the least-used path is the one that quietly
 * stops working. So this walks ADMIN_ACTIONS and runs all of them rather than
 * spot-checking a few.
 *
 * The other thing checked here is that none of it touches coins. Setting up a
 * state is not the same as being paid for it — an admin testing a capture must
 * be testing the real capture, with the real payout going through the real
 * ceilings, or the test is of something that does not exist in production.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ writes: [] }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ col, id }),
  updateDoc: async (ref, data) => { h.writes.push({ ref, data }); },
  getDoc: vi.fn(), setDoc: vi.fn(), deleteDoc: vi.fn(), onSnapshot: vi.fn(),
  increment: (n) => ({ inc: n }), serverTimestamp: () => ({ server: true }),
  collection: vi.fn(), query: vi.fn(), where: vi.fn(), limit: vi.fn(),
  getDocs: vi.fn(), addDoc: vi.fn(), arrayUnion: (...v) => ({ union: v }),
}));

const a = await import('../../utils/turtle/turtleAdmin');
const t = await import('../../utils/turtle/turtle');
const r = await import('../../utils/turtle/turtleRewards');

const turtle = (over = {}) => ({
  name: 'Shelly', fortune: 1, speed: 1, shell: 1, satchel: 1, quest: null, ...over,
});

beforeEach(() => { h.writes.length = 0; });
const last = () => h.writes[h.writes.length - 1].data;

/**
 * THE ONE ACTION ALLOWED NEAR THE MONEY DOCUMENT, named here rather than
 * inferred.
 *
 * Every other button writes to `turtles/{uid}` and nothing else, and that was
 * a deliberate boundary: a panel that can reach `users/{uid}` is one mistake
 * away from being a coin button. Clearing the payout cooldowns has to cross
 * it, because the cooldowns are stamps on the user document — so the crossing
 * is pinned to one id and one field list instead of the rule being dropped.
 */
const USER_DOC_ACTIONS = ['payoutReady'];

describe('every button on the panel', () => {
  it('RUNS, ALL OF THEM, AND WRITES SOMETHING', async () => {
    for (const action of a.ADMIN_ACTIONS) {
      h.writes.length = 0;
      await action.run('me', turtle());
      expect(h.writes, `${action.id} wrote nothing`).toHaveLength(1);
      const expected = USER_DOC_ACTIONS.includes(action.id) ? 'users' : 'turtles';
      expect(h.writes[0].ref.col, `${action.id} wrote to the wrong place`).toBe(expected);
    }
  });

  it('NEVER TOUCHES COINS, on any of them', async () => {
    // The whole point, and it is about COINS rather than about which document
    // a write lands on. Setting up a state is not being paid for it — the
    // payout still has to go the ordinary way, through the ordinary limits, or
    // an admin is testing something production does not do.
    for (const action of a.ADMIN_ACTIONS) {
      h.writes.length = 0;
      await action.run('me', turtle());
      for (const w of h.writes) {
        // `coins` only. `lifetime` is the turtle's own earned-so-far stat and
        // several buttons set it on purpose to reach a milestone — it is a
        // number on turtles/{uid}, not money.
        expect(Object.keys(w.data), `${action.id} moved coins`).not.toContain('coins');
        if (!USER_DOC_ACTIONS.includes(action.id)) {
          expect(w.ref.col, `${action.id} touched the user doc`).not.toBe('users');
        }
      }
    }
  });

  it('CLEARS ONLY THE COOLDOWN STAMPS, and not the satchel rate limiter', async () => {
    /**
     * The field list is the whole of the safety here, so it is asserted rather
     * than trusted. A `coins` key added to this write later would be a coin
     * button on the one action allowed to reach the money document.
     *
     * `ttAt` is excluded ON PURPOSE and its absence is checked: it is the
     * satchel's rate limiter, and its clause bounds a collection by elapsed
     * time alone up to a 450,000 ceiling — so clearing it does not make
     * anything testable, it hands over 450,000 coins for two button presses.
     * Every other stamp on the list gates a payout that still has to be
     * earned.
     */
    h.writes.length = 0;
    await a.clearPayoutCooldowns('me');
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0].ref.col).toBe('users');
    expect(h.writes[0].ref.id).toBe('me');
    expect(Object.keys(h.writes[0].data).sort()).toEqual([...a.PAYOUT_STAMPS].sort());
    expect(a.PAYOUT_STAMPS, 'clearing ttAt is a coin faucet, not a test shortcut')
      .not.toContain('ttAt');
    expect(a.PAYOUT_STAMPS, 'the rescue cooldown is the one that was asked about')
      .toContain('ttEscapeAt');
    // Epoch, so every clause reads it as "no wait" rather than as a recent
    // claim. A stamp of `now` would make the cooldown WORSE.
    for (const v of Object.values(h.writes[0].data)) {
      expect(v instanceof Date && v.getTime() === 0, 'a stamp was not cleared to 1970')
        .toBe(true);
    }
  });

  it('AND THE CLEARED STAMPS REALLY DO LIFT THE WAIT', async () => {
    // Read back through the model the screen uses, rather than asserting that
    // 1970 "looks cleared": payoutWaitMs is what decides whether the button is
    // offered, and a stamp it still counted as recent would leave the panel
    // saying it had done something it had not.
    // Read as a Firestore Timestamp, which is the shape these come back as —
    // tsMillis understands `toMillis()` and numbers, and a raw JS Date reads
    // as 0. Writing a Date is correct (Firestore converts it on the way in);
    // asserting against one here would have passed for the wrong reason.
    const stamp = (ms) => ({ toMillis: () => ms });
    for (const f of a.PAYOUT_STAMPS) {
      expect(t.payoutWaitMs(stamp(0), f, Date.now()), `${f} still reads as waiting`)
        .toBe(0);
    }
    // And the check is not vacuous: a fresh stamp DOES read as a wait.
    expect(t.payoutWaitMs(stamp(Date.now()), 'ttEscapeAt', Date.now()))
      .toBeGreaterThan(0);
  });

  it('gives every button a group and a label', async () => {
    const all = [...a.ADMIN_ACTIONS, ...a.QUEST_SEED_ACTIONS];
    for (const action of all) {
      expect(action.label.length).toBeGreaterThan(0);
      expect(a.ADMIN_GROUPS, `${action.id} is in a group the panel never renders`)
        .toContain(action.group);
    }
    expect(new Set(all.map(x => x.id)).size, 'two buttons share an id').toBe(all.length);
  });
});

/**
 * ONE FINISHED QUEST PER ROAD.
 *
 * This existed as two hand-written buttons — a Short Trip and a Great Voyage —
 * and every road added since was reachable only by waiting out its real
 * duration. Three of them now take between a day and a half and three days,
 * which makes "wait for it" the same as "never tested".
 *
 * What is checked is that each button produces a quest the GAME agrees is
 * finished and is of the tier it claims. A button that wrote a quest of the
 * wrong tier, or one still an hour from home, would look completely right in
 * the panel and waste the time it exists to save.
 */
describe('finishing any road on demand', () => {
  it('HAS ONE FOR EVERY ROAD, generated rather than listed', async () => {
    expect(a.QUEST_SEED_ACTIONS).toHaveLength(t.QUEST_TIERS.length);
    expect(a.QUEST_SEED_ACTIONS.map(x => x.id).sort())
      .toEqual(t.QUEST_TIERS.map(q => `finish_${q.id}`).sort());
  });

  it('SEEDS A QUEST THE GAME READS AS FINISHED, on every road', async () => {
    for (const action of a.QUEST_SEED_ACTIONS) {
      await action.run('me', turtle());
      const q = last().quest;
      const tierId = action.id.replace('finish_', '');
      expect(q.tier, `${action.id} seeded the wrong tier`).toBe(tierId);
      expect(
        t.questDone({ quest: { ...q, startedAt: { toMillis: () => q.startedAt.getTime() } } }),
        `${action.id} is not actually claimable`,
      ).toBe(true);
    }
  });

  it('COVERS THE ROADS MEASURED IN DAYS — the ones this is really for', async () => {
    const grand = t.QUEST_TIERS.filter(q => q.grand);
    expect(grand.length, 'no grand roads to cover').toBeGreaterThan(0);
    for (const tier of grand) {
      const action = a.QUEST_SEED_ACTIONS.find(x => x.id === `finish_${tier.id}`);
      expect(action, `${tier.id} cannot be finished from the panel`).toBeTruthy();
      await action.run('me', turtle());
      // Backdated past its FULL length, which for these is up to 72 hours —
      // a seeder that backdated by a fixed hour would leave them unfinished.
      const q = last().quest;
      expect(q.ms).toBeGreaterThanOrEqual(tier.hours * 3600000 * 0.6);
      expect(q.startedAt.getTime() + q.ms).toBeLessThan(Date.now());
    }
  });

  it('MOVES NO COINS — payouts still go the ordinary way', async () => {
    for (const action of a.QUEST_SEED_ACTIONS) {
      await action.run('me', turtle());
      expect(Object.keys(last()), `${action.id} moved coins`).not.toContain('coins');
    }
  });
});

describe('the states it sets up are the real ones', () => {
  it('finishes a quest in the past, which is what makes it claimable', async () => {
    await a.seedFinishedQuest('me', turtle(), 'short');
    const q = last().quest;
    expect(q.tier).toBe('short');
    expect(q.startedAt.getTime() + q.ms).toBeLessThan(Date.now());
    expect(t.questDone({ quest: { ...q, startedAt: { toMillis: () => q.startedAt.getTime() } } }))
      .toBe(true);
  });

  it('leaves a running quest genuinely unfinished', async () => {
    await a.seedRunningQuest('me', turtle(), 'epic', 30);
    const q = last().quest;
    expect(q.startedAt.getTime() + q.ms).toBeGreaterThan(Date.now());
  });

  it('captures him in a way the capture screen recognises', async () => {
    await a.seedCaptured('me', turtle(), 'epic');
    const q = last().quest;
    expect(t.isCaptured({ quest: q })).toBe(true);
    expect(t.escapeSpent({ quest: q })).toBe(false);
  });

  it('spends the attempt in a way the spent screen recognises', async () => {
    await a.seedEscapeSpent('me', turtle(), 'epic');
    expect(t.escapeSpent({ quest: last().quest })).toBe(true);
  });

  it('sets a milestone that really pays a free rank', async () => {
    await a.setMilestone('me', 0);
    const d = last();
    expect(r.tokensAvailable({ lifetime: d.lifetime, tokensUsed: d.tokensUsed }))
      .toBeGreaterThan(0);
  });

  it('maxes him in a way that really unlocks prestige', async () => {
    // Prestige asks for the four turtle tracks and nothing else, so the
    // turtle-only shortcut has to be enough on its own. A shortcut that no
    // longer reaches the state it is named after is worse than no shortcut,
    // because it looks like it worked.
    await a.setRanks('me', 10);
    expect(t.canPrestige({ ...turtle(), ...last() }),
      'the turtle-only shortcut should reach prestige by itself').toBe(true);

    await a.maxEverything('me');
    expect(t.canPrestige({ ...turtle(), ...last() })).toBe(true);
  });

  it('the claw shortcuts really move the claws the hunt reads', async () => {
    await a.setClaws('me', 10);
    const d = last();
    expect(d).toMatchObject({ huntPower: 10, huntSpeed: 10, huntFury: 10 });
    expect(t.huntRanks(d)).toEqual({ power: 10, speed: 10, fury: 10 });
  });

  it('FINDS ROADS THE QUEST BOARD REALLY PUTS UP', async () => {
    // The point of the shortcut: most of the board is days of quests away by
    // playing, and a board cannot be tested against a road nobody has found.
    await a.findAllRoads('me');
    const known = t.knownTiers(last()).map(q => q.id);
    expect(known).toHaveLength(t.QUEST_TIERS.length);
    for (const id of t.FINDABLE_TIERS) expect(known).toContain(id);
  });

  it('UNLOCKS THE GRAND ROADS TOO, which are gated behind all the others', async () => {
    // These cannot be found until every ordinary road already has been, so
    // they are the furthest thing on the board from reachable — and the ones
    // an admin most needs to put in front of themselves.
    await a.findAllRoads('me');
    const known = t.knownTiers(last()).map(q => q.id);
    for (const id of t.GRAND_TIERS) {
      expect(known, `${id} is still not on the board`).toContain(id);
    }
    expect(t.GRAND_TIERS.length).toBeGreaterThan(0);
  });

  it('widens the board as far as it goes', async () => {
    await a.findAllRoads('me');
    const board = t.questBoard({ name: 'Shelly', collectedAt: null, ...last() });
    expect(board.length).toBe(t.boardSize(last()));
    expect(board.length).toBeGreaterThan(t.BOARD_SIZE);
  });

  it('IS IDEMPOTENT — pressing it twice does not stack roads', async () => {
    await a.findAllRoads('me');
    await a.findAllRoads('me');
    expect(last().roads).toHaveLength(t.FINDABLE_TIERS.length);
  });

  it('puts a turtle back to a new player’s board', async () => {
    await a.forgetRoads('me');
    expect(t.knownTiers(last()).map(q => q.id)).toEqual(t.STARTING_TIERS);
    expect(t.boardSize(last())).toBe(t.BOARD_SIZE);
  });

  it('wakes a tiger the hunt screen will actually show', async () => {
    await a.wakeTiger('me');
    expect(last().huntName).toBeTruthy();
  });

  it('unlocks looks the wardrobe really recognises', async () => {
    await a.unlockAllCosmetics('me');
    expect(r.foundCosmetics({ cosmetics: last().cosmetics })).toHaveLength(r.RARE_IDS.length);
    expect(r.hasCosmetic({ cosmetics: last().cosmetics }, 'obsidian')).toBe(true);
  });

  it('resets the spin far enough back to really be spinnable', async () => {
    await a.resetSpin('me');
    expect(last().rushedAt.getTime()).toBeLessThan(Date.now() - 24 * 3600000);
  });

  it('CLAMPS whatever it is handed, rather than writing nonsense', async () => {
    // These take numbers straight from a caller. A rank of 99 or a prestige of
    // -3 written to the document would break every clock and curve that reads
    // it, and the admin write path is exactly the one with no rule to catch it.
    await a.setRanks('me', 99);
    expect(last().fortune).toBe(t.MAX_RANK);
    await a.setRanks('me', -5);
    expect(last().fortune).toBe(1);
    // Above the cap rather than a literal 99: the ladder has grown three times
    // and each time a hard-coded "too high" quietly became a legal level.
    await a.setPrestige('me', t.MAX_PRESTIGE + 49);
    expect(last().prestige).toBe(t.MAX_PRESTIGE);
    await a.setPrestige('me', -1);
    expect(last().prestige).toBe(0);
    await a.setMilestone('me', 999);
    expect(last().lifetime).toBe(r.MILESTONES[r.MILESTONES.length - 1].at);
  });

  it('seeds an opponent who is genuinely carrying something', async () => {
    await a.seedOpponent('other', { rank: 5, hoursIn: 12 });
    const d = last();
    const foe = { ...d, quest: { ...d.quest, startedAt: { toMillis: () => d.quest.startedAt.getTime() } } };
    expect(t.carrying(foe)).toBeGreaterThan(0);
  });
});

describe('the admin write path exists in the rules', () => {
  it('is granted to admins, and to nobody else', async () => {
    // None of the above works without it, and it is the one deliberate hole in
    // the feature — so it is asserted rather than assumed.
    const fs = await import('fs');
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const from = rules.indexOf('match /turtles/{ownerUid}');
    const block = rules.slice(from, rules.indexOf('\n    }', from));
    expect(block).toContain('allow update: if isAdminEmail();');
    // And the ordinary path is untouched: every player clause still applies.
    expect(block).toContain('request.auth.uid == ownerUid');
  });
});
