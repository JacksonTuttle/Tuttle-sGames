/**
 * turtleBattle.test.js — the writes a robbery makes, and the ones it must not.
 *
 * A battle is a transfer between two players' balances, and Firestore rules
 * cannot enforce a transfer: they judge one document at a time, so nothing in
 * the rules can tie "he was paid" to "she was docked". Everything that makes
 * this safe therefore lives in what the CLIENT writes and how big it is
 * allowed to be, which means it lives here.
 *
 * Four things are checked, and each of them is a real way this could go wrong:
 *
 *   · the raider's spoils go in their own write, under their own stamp, so
 *     they are bounded separately from the quest haul rather than forcing the
 *     quest ceiling up for every player in the game;
 *   · a LOST battle writes no coin line at all, because nothing moved — a line
 *     for a payout that never happened would break the balance audit for
 *     exactly the player who was robbed;
 *   · a settlement can never push somebody below zero, and can never be
 *     applied twice;
 *   · and nothing on any path can move more than MAX_STEAL, which is the one
 *     number the rules and this file have to agree on.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));

const h = vi.hoisted(() => ({
  updates: [], adds: [], logs: [], balance: 1000000, roster: [], defenderBattles: [],
}));

vi.mock('../../utils/economy/coinLog', () => ({
  logCoins: (line) => { h.logs.push(line); return Promise.resolve(true); },
}));

vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ col, id }),
  collection: (_db, col) => ({ col }),
  query: (base, ...parts) => ({ ...base, parts }),
  where: (field, op, value) => ({ field, op, value }),
  limit: (n) => ({ limitTo: n }),
  updateDoc: async (ref, data) => { h.updates.push({ ref, data }); },
  addDoc: async (ref, data) => { h.adds.push({ ref, data }); return { id: 'battle1' }; },
  getDoc: async () => ({ exists: () => true, data: () => ({ coins: h.balance }) }),
  getDocs: async (q) => {
    // The two queries this module makes are told apart by what they filter on,
    // the same way Firestore itself would.
    const fields = (q.parts || []).map(p => p.field).filter(Boolean);
    const rows = fields.includes('unsettledFor') ? h.defenderBattles : h.roster;
    return { forEach: (fn) => rows.forEach(r => fn({ id: r.id ?? r.uid, data: () => r })) };
  },
  setDoc: vi.fn(), deleteDoc: vi.fn(), onSnapshot: vi.fn(),
  increment: (n) => ({ inc: n }),
  arrayUnion: (...v) => ({ union: v }),
  // claimQuest sends the quest clear and the haul in ONE batch, so a failed
  // payout can no longer leave the quest cleared and the coins unpaid — see
  // turtleBanking.test.js. Buffered and applied on commit, like the real thing;
  // these tests read h.updates and do not care which path a write arrived by.
  writeBatch: () => {
    const ops = [];
    return {
      update: (ref, data) => { ops.push({ ref, data }); },
      commit: async () => { h.updates.push(...ops); },
    };
  },
  serverTimestamp: () => ({ server: true }),
}));

const t = await import('../../utils/turtle/turtle');
const art = await import('../../utils/turtle/turtleArtifacts');

const HOUR = 3600000;
const turtle = (over = {}) => ({
  name: 'Shelly', color: 'moss', pattern: 'plates',
  fortune: 1, speed: 1, shell: 1, satchel: 1, quest: null, ...over,
});

/** A turtle standing on the doormat with a finished quest behind him. */
const home = (over = {}) => turtle({
  quest: { tier: 'day', ms: 6 * HOUR, startedAt: { toMillis: () => Date.now() - 7 * HOUR } },
  ...over,
});

/** A turtle out on the road, part way through, carrying something. */
const traveller = (uid, over = {}) => ({
  uid, name: `T-${uid}`, fortune: 5, speed: 5, shell: 5, satchel: 5,
  quest: { tier: 'epic', ms: 24 * HOUR, startedAt: { toMillis: () => Date.now() - 12 * HOUR } },
  ...over,
});

/** rand() reading from a script, so each roll in a claim can be pinned
 *  separately: mishap first, then the encounter, then the fight. */
const script = (...values) => {
  let i = 0;
  return () => (i < values.length ? values[i++] : values[values.length - 1]);
};
const NO_MISHAP = 0.999;
const MEET_SOMEBODY = 0;

const coinWrites = () => h.updates.filter(u => u.ref.col === 'users' && 'coins' in u.data);
const stamped = (key) => coinWrites().find(u => key in u.data);

beforeEach(() => {
  h.updates.length = 0; h.adds.length = 0; h.logs.length = 0;
  h.roster.length = 0; h.defenderBattles.length = 0;
  h.balance = 1000000;
});

describe('an ordinary claim, with nobody on the road', () => {
  it('banks the haul and fights nothing', async () => {
    const me = home();
    const r = await t.claimQuest('me', me, script(NO_MISHAP, 0.999));
    expect(r.battle).toBeFalsy();
    expect(r.coins).toBe(t.questHaul(t.tierById('day'), me));
    expect(stamped('ttQuestAt').data.coins).toEqual({ inc: r.coins });
    expect(stamped('ttBattleAt')).toBeUndefined();
    expect(h.adds).toHaveLength(0);
  });

  it('still banks the haul when an encounter rolls but nobody is out', async () => {
    // The roster is empty. Meeting nobody must be an ordinary claim, not an
    // error — a player must never be blocked from bringing his own turtle home
    // because the opponent lookup came back empty.
    const me = home();
    const r = await t.claimQuest('me', me, script(NO_MISHAP, MEET_SOMEBODY));
    expect(r.battle).toBeFalsy();
    expect(r.coins).toBeGreaterThan(0);
    expect(h.adds).toHaveLength(0);
  });
});

describe('winning a fight on the way home', () => {
  it('banks the haul and the spoils in two separate writes', async () => {
    // Separate on purpose. Folding the spoils into the quest write would mean
    // widening the quest ceiling to hold both, which raises what a forged
    // PLAIN quest claim is worth for every player in the game, including the
    // ones who never fight.
    h.roster.push(traveller('victim'));
    const me = home({ fortune: 10, speed: 10, shell: 10, satchel: 10 });
    const r = await t.claimQuest('me', me, script(NO_MISHAP, MEET_SOMEBODY, 0));

    expect(r.battle.attackerWon).toBe(true);
    expect(r.coins).toBe(t.questHaul(t.tierById('day'), me));
    expect(stamped('ttQuestAt').data.coins).toEqual({ inc: r.coins });
    expect(stamped('ttBattleAt').data.coins).toEqual({ inc: r.battle.amount });
    expect(r.battle.amount).toBe(t.carrying(h.roster[0]));
  });

  it('writes a receipt naming both sides', async () => {
    h.roster.push(traveller('victim'));
    const me = home({ shell: 10, speed: 10 });
    await t.claimQuest('me', me, script(NO_MISHAP, MEET_SOMEBODY, 0));

    expect(h.adds).toHaveLength(1);
    const rec = h.adds[0].data;
    expect(h.adds[0].ref.col).toBe('battles');
    expect(rec.attackerUid).toBe('me');
    expect(rec.defenderUid).toBe('victim');
    expect(rec.attackerWon).toBe(true);
    expect(rec.settled).toBe(false);
    // Points at the victim, which is what puts it in his open queue.
    expect(rec.unsettledFor).toBe('victim');
    expect(rec.tier).toBe('day');
    expect(Number.isInteger(rec.amount)).toBe(true);
  });

  it('logs the spoils apart from the haul', async () => {
    h.roster.push(traveller('victim'));
    await t.claimQuest('me', home({ shell: 10, speed: 10 }), script(NO_MISHAP, MEET_SOMEBODY, 0));
    const sources = h.logs.map(l => l.source);
    expect(sources).toContain('turtleQuest');
    expect(sources).toContain('turtleBattle');
  });
});

describe('losing a fight on the way home', () => {
  const loseIt = () => t.claimQuest('me', home(), script(NO_MISHAP, MEET_SOMEBODY, 0.999));

  it('banks nothing at all — the haul is what was fought over', async () => {
    h.roster.push(traveller('bandit', { fortune: 10, speed: 10, shell: 10, satchel: 10 }));
    const r = await loseIt();
    expect(r.battle.attackerWon).toBe(false);
    expect(r.coins).toBe(0);
    expect(coinWrites()).toHaveLength(0);
  });

  it('writes NO coin line, because no coins moved', async () => {
    // The subtle one. A "you lost 900" line reads well on the tracker and
    // would be wrong: the tracker rebuilds a balance by adding its lines up,
    // and a line for a payout that never happened would make every robbed
    // player fail the balance audit.
    h.roster.push(traveller('bandit', { fortune: 10, speed: 10, shell: 10, satchel: 10 }));
    await loseIt();
    expect(h.logs).toHaveLength(0);
  });

  it('still clears the quest, so the loss cannot be re-rolled', async () => {
    h.roster.push(traveller('bandit', { fortune: 10, speed: 10, shell: 10, satchel: 10 }));
    await loseIt();
    const turtleWrite = h.updates.find(u => u.ref.col === 'turtles');
    expect(turtleWrite.data.quest).toBeNull();
  });

  it('records the haul as what the winner is owed', async () => {
    h.roster.push(traveller('bandit', { fortune: 10, speed: 10, shell: 10, satchel: 10 }));
    const me = home();
    await loseIt();
    expect(h.adds[0].data.amount).toBe(t.questHaul(t.tierById('day'), me));
  });
});

describe('nothing on any path may move more than one haul', () => {
  it('caps the spoils at MAX_STEAL even against the richest possible turtle', async () => {
    const rich = traveller('rich', { fortune: 10, speed: 10, shell: 10, satchel: 10 });
    rich.quest = { tier: 'epic', ms: 24 * HOUR, startedAt: { toMillis: () => Date.now() - 48 * HOUR } };
    h.roster.push(rich);
    const me = home({ fortune: 10, speed: 10, shell: 10, satchel: 10 });
    const r = await t.claimQuest('me', me, script(NO_MISHAP, MEET_SOMEBODY, 0));
    expect(r.battle.amount).toBeLessThanOrEqual(t.MAX_STEAL);
    expect(h.adds[0].data.amount).toBeLessThanOrEqual(t.MAX_STEAL);
  });

  it('caps a settlement at MAX_STEAL however large the document claims to be', async () => {
    // The document is written by the other player. It is capped by the rules
    // too, but a client that trusted it would be one rule change away from
    // paying out whatever a forger typed.
    await t.settleBattle('me', {
      id: 'b1', attackerWon: false, amount: 99999999,
      attackerTurtle: 'Big', defenderTurtle: 'Shelly',
    });
    expect(stamped('ttBattleAt').data.coins).toEqual({ inc: t.MAX_STEAL });
  });
});

describe('settling up afterwards', () => {
  it('pays the winner and marks the battle settled', async () => {
    const paid = await t.settleBattle('me', {
      id: 'b1', attackerWon: false, amount: 4000,
      attackerTurtle: 'Bandit', defenderTurtle: 'Shelly',
    });
    expect(paid).toBe(4000);
    expect(stamped('ttBattleAt').data.coins).toEqual({ inc: 4000 });
    const flip = h.updates.find(u => u.ref.col === 'battles');
    expect(flip.data.settled).toBe(true);
    expect(h.logs[0].source).toBe('turtleBattle');
    expect(h.logs[0].amount).toBe(4000);
  });

  it('docks the loser', async () => {
    const paid = await t.settleBattle('me', {
      id: 'b1', attackerWon: true, amount: 4000,
      attackerTurtle: 'Bandit', defenderTurtle: 'Shelly',
    });
    expect(paid).toBe(-4000);
    expect(stamped('ttBattleAt').data.coins).toEqual({ inc: -4000 });
    expect(h.logs[0].amount).toBe(-4000);
  });

  it('never docks somebody below zero', async () => {
    // A player who opens the game to a balance of minus forty thousand has
    // been handed a bill, not a game.
    h.balance = 120;
    const paid = await t.settleBattle('me', {
      id: 'b1', attackerWon: true, amount: 4000,
      attackerTurtle: 'Bandit', defenderTurtle: 'Shelly',
    });
    expect(paid).toBe(-120);
    expect(stamped('ttBattleAt').data.coins).toEqual({ inc: -120 });
  });

  it('settles a battle it could not collect on, so it stops coming back', async () => {
    h.balance = 0;
    await t.settleBattle('me', {
      id: 'b1', attackerWon: true, amount: 4000,
      attackerTurtle: 'Bandit', defenderTurtle: 'Shelly',
    });
    expect(coinWrites()).toHaveLength(0);
    expect(h.logs).toHaveLength(0);
    expect(h.updates.find(u => u.ref.col === 'battles').data.settled).toBe(true);
  });

  it('asks for open battles with ONE equality filter, which is all Firestore will index here', async () => {
    // Two filters would be a composite index, and this project deploys rules
    // but no indexes — so `unsettledFor` carries both facts at once: whose
    // battle it is, and that it is still open.
    h.defenderBattles.push({ id: 'b1', attackerWon: true, amount: 10 });
    const list = await t.pendingBattles('me');
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('b1');
  });

  it('blanks the open-queue marker when it settles, so it never comes back', async () => {
    await t.settleBattle('me', {
      id: 'b1', attackerWon: true, amount: 4000,
      attackerTurtle: 'Bandit', defenderTurtle: 'Shelly',
    });
    const flip = h.updates.find(u => u.ref.col === 'battles');
    expect(flip.data.unsettledFor).toBe('');
    expect(flip.data.settled).toBe(true);
  });
});

describe('picking somebody to fight', () => {
  it('never picks you', async () => {
    h.roster.push(traveller('me'));
    expect(await t.findOpponent('me')).toBeNull();
  });

  it('skips a turtle who is already captured — he has troubles of his own', async () => {
    const held = traveller('held');
    held.quest.captured = true;
    h.roster.push(held);
    expect(await t.findOpponent('me')).toBeNull();
  });

  it('skips a turtle carrying nothing, because robbing him would pay nothing', async () => {
    h.roster.push(traveller('fresh', {
      quest: { tier: 'epic', ms: 24 * HOUR, startedAt: { toMillis: () => Date.now() } },
    }));
    expect(await t.findOpponent('me')).toBeNull();
  });

  it('picks one of the turtles who is genuinely out', async () => {
    h.roster.push(traveller('a'), traveller('b'));
    const foe = await t.findOpponent('me', Date.now(), () => 0.9);
    expect(['a', 'b']).toContain(foe.uid);
  });
});

/**
 * MILESTONES AND CHESTS, as writes.
 *
 * `lifetime` is the number that decides free ranks, so what matters is that it
 * moves by exactly what was actually paid — not by what was rolled, and not by
 * what was at stake. A turtle robbed on the road earned nothing, and his ladder
 * must not move.
 */
describe('what gets banked towards a milestone', () => {
  const turtleWrite = () => h.updates.find(u => u.ref.col === 'turtles');

  it('banks a satchel collection', async () => {
    const t2 = await import('../../utils/turtle/turtle');
    const him = turtle({ collectedAt: { toMillis: () => Date.now() - 3 * HOUR } });
    const got = await t2.collectSatchel('me', him);
    expect(turtleWrite().data.lifetime).toEqual({ inc: got });
  });

  it('banks a quest haul and the spoils together', async () => {
    h.roster.push(traveller('victim'));
    const me = home({ fortune: 10, speed: 10, shell: 10, satchel: 10 });
    const r = await t.claimQuest('me', me, script(NO_MISHAP, MEET_SOMEBODY, 0));
    expect(turtleWrite().data.lifetime).toEqual({ inc: r.coins + r.battle.amount });
  });

  it('BANKS NOTHING WHEN HE WAS ROBBED — he brought nothing home', async () => {
    // The one that matters. Moving the ladder by a haul that never arrived
    // would pay free ranks for coins the player never received.
    h.roster.push(traveller('bandit', { fortune: 10, speed: 10, shell: 10, satchel: 10 }));
    await t.claimQuest('me', home(), script(NO_MISHAP, MEET_SOMEBODY, 0.999));
    expect(turtleWrite().data.lifetime).toEqual({ inc: 0 });
  });

  it('never asks for a step the rules would refuse', async () => {
    // The rules cap one homecoming at 450,000. A maxed turtle winning the
    // dearest quest and robbing the richest satchel is the largest this can
    // legitimately be, and it has to fit.
    const rich = traveller('rich', { fortune: 10, speed: 10, shell: 10, satchel: 10 });
    rich.quest = { tier: 'epic', ms: 24 * HOUR, startedAt: { toMillis: () => Date.now() - 48 * HOUR } };
    h.roster.push(rich);
    const me = turtle({
      fortune: 10, speed: 10, shell: 10, satchel: 10,
      quest: { tier: 'epic', ms: 24 * HOUR, startedAt: { toMillis: () => Date.now() - 25 * HOUR } },
    });
    const r = await t.claimQuest('me', me, script(NO_MISHAP, MEET_SOMEBODY, 0));
    expect(turtleWrite().data.lifetime.inc).toBeLessThanOrEqual(450000);
    expect(r.coins + r.battle.amount).toBeLessThanOrEqual(450000);
  });
});

describe('a chest on the road', () => {
  const turtleWrite = () => h.updates.find(u => u.ref.col === 'turtles');

  it('adds exactly one thing when the roll hits', async () => {
    // rand() is read for the mishap, the encounter, the chest, then what the
    // chest holds. A chest is either a look or an artifact now, and it must
    // never be both or more than one.
    const me = home();
    await t.claimQuest('me', me, script(NO_MISHAP, 0.999, 0, 0.99, 0));
    const w = turtleWrite().data;
    const added = [w.cosmetics, w.artifacts].filter(Boolean);
    expect(added).toHaveLength(1);
    expect(added[0].union).toHaveLength(1);
  });

  it('writes no cosmetics field at all when the roll misses', async () => {
    // An empty arrayUnion on every homecoming is a write the rules would have
    // to allow for nothing.
    await t.claimQuest('me', home(), script(NO_MISHAP, 0.999, 0.999));
    expect(turtleWrite().data.cosmetics).toBeUndefined();
  });

  it('still turns up for a turtle who came home robbed', async () => {
    // A chest has nothing to do with whether the quest went well, and that is
    // the point of it.
    h.roster.push(traveller('bandit', { fortune: 10, speed: 10, shell: 10, satchel: 10 }));
    await t.claimQuest('me', home(), script(NO_MISHAP, MEET_SOMEBODY, 0.999, 0, 0.99, 0));
    const w = turtleWrite().data;
    expect(w.cosmetics || w.artifacts).toBeTruthy();
  });

  it('SPENDS THE CHARMS, whatever the quest did', async () => {
    // A charm that survived its quest would be a permanent effect bought once.
    const me = home({ charms: { ward: true, lure: true } });
    await t.claimQuest('me', me, script(NO_MISHAP, 0.999, 0.999));
    expect(turtleWrite().data.charms).toBeNull();
  });
});

describe('spending a free rank', () => {
  it('moves the rank and the counter, and NO coins', async () => {
    const him = turtle({ lifetime: 150000, tokensUsed: 0 });
    const rank = await t.upgradeTrack('me', him, 'fortune', true);
    expect(rank).toBe(2);
    const w = h.updates.find(u => u.ref.col === 'turtles');
    expect(w.data.fortune).toBe(2);
    expect(w.data.tokensUsed).toEqual({ inc: 1 });
    expect(coinWrites()).toHaveLength(0);
  });

  it('writes no coin line, because no coins moved', async () => {
    // The tracker rebuilds balances by adding its lines up. A line for a
    // purchase nobody paid for would make this player fail the balance audit.
    await t.upgradeTrack('me', turtle({ lifetime: 150000 }), 'fortune', true);
    expect(h.logs).toHaveLength(0);
  });

  it('REFUSES ONE THAT WAS NEVER EARNED', async () => {
    // Enough brought home to be allowed rank 2, but no milestone token — so
    // the refusal has to be about the token, not about the rank gate.
    await expect(t.upgradeTrack('me', turtle({ lifetime: 700 }), 'fortune', true))
      .rejects.toThrow(/free/i);
    expect(h.updates).toHaveLength(0);
  });

  it('refuses one on a turtle who has not brought home enough for the rank', async () => {
    // The other half: a milestone token does not buy past the work gate.
    await expect(t.upgradeTrack('me', turtle({ lifetime: 10, tokensUsed: 0 }), 'fortune', true))
      .rejects.toThrow(/brought home/i);
  });

  it('refuses one on a track already at the top', async () => {
    await expect(t.upgradeTrack('me', turtle({ lifetime: 150000, fortune: 10 }), 'fortune', true))
      .rejects.toThrow(/top/i);
  });
});

/**
 * PRESTIGE, as a write.
 *
 * The rules refuse anything but the exact shape, so a client that asks for
 * more does not cheat — it simply breaks, and breaks in the worst possible
 * place: the one button in the game that costs ten million coins of upgrades.
 * So what is pinned here is the KEY SET, not just the values.
 */
describe('sending him round again', () => {
  // The whole game maxed — turtle tracks AND the tiger's claws, which is what
  // prestige asks for now.
  const topped = (over = {}) =>
    turtle({
      fortune: 10, speed: 10, shell: 10, satchel: 10,
      huntName: 'Rajah', huntPower: 10, huntSpeed: 10, huntFury: 10,
      ...over,
    });
  const write = () => h.updates.find(u => u.ref.col === 'turtles');

  it('resets every track and moves the level by one', async () => {
    const lvl = await t.prestigeTurtle('me', topped({ prestige: 1 }));
    expect(lvl).toBe(2);
    expect(write().data).toEqual({
      fortune: 1, speed: 1, shell: 1, satchel: 1, prestige: 2,
    });
  });

  it('WRITES NOTHING THE RULES WOULD REFUSE', async () => {
    // isTurtlePrestige allows exactly these five keys. Touching `tokensUsed`
    // here would clear the free-rank counter and hand out five fresh ones
    // every prestige — the rules stop it, so the only thing that would
    // actually happen is the button failing for everybody.
    await t.prestigeTurtle('me', topped({ lifetime: 20000000, tokensUsed: 5 }));
    expect(Object.keys(write().data).sort())
      .toEqual(['fortune', 'prestige', 'satchel', 'shell', 'speed']);
  });

  it('refuses a turtle who has not maxed every track', async () => {
    await expect(t.prestigeTurtle('me', topped({ satchel: 9 })))
      .rejects.toThrow(/not ready/i);
    expect(h.updates).toHaveLength(0);
  });

  it('SENDS ONE ROUND WHOSE CLAWS ARE UNTOUCHED', async () => {
    // This used to refuse. It was the bug: the hunt shares the document, so
    // the gate quietly asked for the tiger too — while the button and the
    // rules page both promised the four turtle tracks and nothing else.
    // Players maxed all four, were told to max all four, and were stuck.
    // The tiger has its own ladder; neither waits on the other.
    const lvl = await t.prestigeTurtle('me', topped({ huntName: null, huntPower: 1, huntSpeed: 1, huntFury: 1 }));
    expect(lvl).toBe(1);
    expect(write().data).toEqual({
      fortune: 1, speed: 1, shell: 1, satchel: 1, prestige: 1,
    });
  });

  it('LEAVES THE CLAWS ALONE when it does go round again', async () => {
    // Prestige resets the four turtle tracks and nothing else. Sending the
    // tiger back to rank one as well was never asked for, and taking a maxed
    // companion away from somebody is not a side effect to slip in quietly.
    await t.prestigeTurtle('me', topped({ prestige: 3 }));
    const keys = Object.keys(write().data);
    for (const claw of ['huntPower', 'huntSpeed', 'huntFury', 'huntName']) {
      expect(keys, `prestige touched ${claw}`).not.toContain(claw);
    }
  });

  it('refuses one who is out on a quest', async () => {
    await expect(t.prestigeTurtle('me', topped({
      quest: { tier: 'epic', ms: 1, startedAt: { toMillis: () => Date.now() } },
    }))).rejects.toThrow(/not ready/i);
  });

  it('refuses one past the top of the ladder', async () => {
    // Derived rather than typed: the cap moved from 5 to 25 and a hard-coded
    // sixth would have gone on passing while testing nothing.
    await expect(t.prestigeTurtle('me', topped({ prestige: t.MAX_PRESTIGE })))
      .rejects.toThrow(/not ready/i);
    expect(h.updates).toHaveLength(0);
  });

  it('allows the one just below the top', async () => {
    // The other side of the same boundary, which the old case never checked.
    const lvl = await t.prestigeTurtle('me', topped({ prestige: t.MAX_PRESTIGE - 1 }));
    expect(lvl).toBe(t.MAX_PRESTIGE);
  });
});

/**
 * ARTIFACTS, as writes and as effects.
 *
 * Four of the five hang a charm on the next quest; the fifth acts on one
 * already running. What is checked is that each does the thing it promises,
 * that a charm is spent by the quest it was hung on, and that the Staff never
 * asks for something the rules would refuse.
 */
describe('using an artifact', () => {
  const owner = (over = {}) => turtle({ artifacts: [...art.ARTIFACT_IDS], ...over });
  const write = () => h.updates.find(u => u.ref.col === 'turtles');

  it('hangs a charm on the next quest', async () => {
    await t.spendArtifact('me', owner(), 'ward');
    expect(write().data.charms.ward).toBe(true);
    expect(write().data.wardAt).toEqual({ server: true });
  });

  it('REFUSES ONE HE HAS NOT FOUND', async () => {
    await expect(t.spendArtifact('me', turtle({ artifacts: [] }), 'ward'))
      .rejects.toThrow(/not found/i);
    expect(h.updates).toHaveLength(0);
  });

  it('refuses one that is still resting', async () => {
    await expect(t.spendArtifact('me', owner({ wardAt: { toMillis: () => Date.now() } }), 'ward'))
      .rejects.toThrow(/resting/i);
  });

  it('refuses a charm once he has already set off', async () => {
    // A charm hung mid-quest is a charm bought after seeing the risk.
    await expect(t.spendArtifact('me', owner({
      quest: { tier: 'day', ms: 6 * HOUR, startedAt: { toMillis: () => Date.now() } },
    }), 'ward')).rejects.toThrow(/before he sets off/i);
  });

  it('A WARD TURNS A CAPTURE INTO AN ORDINARY HOMECOMING', async () => {
    // rand 0 would normally mean captured.
    const me = home({ charms: { ward: true } });
    const r = await t.claimQuest('me', me, script(0, 0.999));
    expect(r.captured).toBe(false);
    expect(r.warded).toBe(true);
    expect(r.coins).toBe(t.questHaul(t.tierById('day'), me));
  });

  it('a ward changes nothing on a quest that was going to be fine', async () => {
    const me = home({ charms: { ward: true } });
    const r = await t.claimQuest('me', me, script(NO_MISHAP, 0.999));
    expect(r.warded).toBeUndefined();
  });

  it('A BANNER WINS THE FIGHT, against a turtle that would have flattened him', async () => {
    h.roster.push(traveller('bandit', { fortune: 10, speed: 10, shell: 10, satchel: 10 }));
    const me = home({ charms: { banner: true } });
    const r = await t.claimQuest('me', me, script(NO_MISHAP, MEET_SOMEBODY, 0.999));
    expect(r.battle.attackerWon).toBe(true);
  });

  it('THE STAFF ENDS THE JOURNEY WHERE IT STANDS', async () => {
    const out = owner({
      quest: { tier: 'epic', ms: 24 * HOUR, startedAt: { toMillis: () => Date.now() - 3 * HOUR } },
    });
    await t.spendArtifact('me', out, 'staff');
    const q = write().data.quest;
    // Cut to how long he has actually been gone, so he is due NOW rather than
    // retroactively — everything else on the screen reads that number.
    expect(q.ms).toBeGreaterThan(2.9 * HOUR);
    expect(q.ms).toBeLessThan(3.1 * HOUR);
    expect(q.tier).toBe('epic');
    expect(write().data.staffAt).toEqual({ server: true });
  });

  it('never lengthens a quest, however early it is used', async () => {
    const out = owner({
      quest: { tier: 'short', ms: 2 * HOUR, startedAt: { toMillis: () => Date.now() - 60000 } },
    });
    await t.spendArtifact('me', out, 'staff');
    expect(write().data.quest.ms).toBeLessThanOrEqual(2 * HOUR);
  });

  it('WILL NOT SKIP A NET — the escape is the best thing in the game', async () => {
    await expect(t.spendArtifact('me', owner({
      quest: { tier: 'epic', ms: 24 * HOUR, startedAt: { toMillis: () => Date.now() - 30 * HOUR }, captured: true },
    }), 'staff')).rejects.toThrow(/net/i);
  });

  it('refuses the staff on a turtle who is not out at all', async () => {
    await expect(t.spendArtifact('me', owner(), 'staff')).rejects.toThrow(/not on a quest/i);
  });
});
