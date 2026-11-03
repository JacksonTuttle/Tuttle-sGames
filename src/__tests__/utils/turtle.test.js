/**
 * turtle.test.js — Turtle Traveler Tycoon's numbers, and its two clocks.
 *
 * The balance targets came from a decision, not a guess: a starting turtle
 * should be worth roughly a good golf round (~2,000 coins a day) and a fully
 * upgraded one about 100,000 — meaningful, and still a tenth of the daily
 * gambling cap. Curves drift when somebody nudges one number, so those two
 * ends are asserted rather than trusted.
 *
 * The other half is TIME. A quest that takes between two and twenty-four hours
 * is only a quest if the clock is honest, and there are exactly two ways to
 * cheat one: start it in the past, or claim it early. Both are refused by
 * firestore.rules (covered in the emulator suite); what is checked here is
 * that the client never asks for anything the rules would have to refuse, and
 * that the satchel cannot be farmed by tapping.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));
const h = vi.hoisted(() => ({ deleted: [] }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ col, id }),
  deleteDoc: async (ref) => { h.deleted.push(`${ref.col}/${ref.id}`); },
  getDoc: vi.fn(), setDoc: vi.fn(), updateDoc: vi.fn(),
  onSnapshot: vi.fn(), increment: vi.fn(), serverTimestamp: vi.fn(),
}));

const t = await import('../../utils/turtle/turtle');
const spin = await import('../../utils/turtle/turtleSpin');

const HOUR = 3600000;
const turtle = (over = {}) => ({
  name: 'Shelly', color: 'moss', pattern: 'plates',
  fortune: 1, speed: 1, shell: 1, satchel: 1, quest: null, ...over,
});
const maxed = () => turtle({ fortune: 10, speed: 10, shell: 10, satchel: 10 });

/** What a turtle really earns in a day: the better of leaving him to trickle
 *  and chaining whichever quest pays best per hour. The idle rate alone is
 *  under a third of it, so measuring against that overstates every cost by
 *  four times — which is exactly how the first version of the week-long curve
 *  came out wrong. */
function bestPerDay(who) {
  let best = t.ratePerHour(who) * 24;
  for (const tier of t.QUEST_TIERS) {
    const hours = t.questDuration(tier, who) / HOUR;
    best = Math.max(best, (t.questHaul(tier, who) / hours) * 24);
  }
  return best;
}

describe('what a turtle is worth', () => {
  it('starts at roughly two thousand coins a day', () => {
    // Idle for a day plus one 24-hour quest — the realistic best a new turtle
    // can do. Against the rest of the economy that is about a good golf round.
    const idle = t.ratePerHour(turtle()) * 24;
    const quest = t.questHaul(t.tierById('epic'), turtle());
    expect(idle + quest).toBeGreaterThan(1500);
    expect(idle + quest).toBeLessThan(3000);
  });

  it('reaches roughly a hundred thousand a day fully upgraded', () => {
    const idle = t.ratePerHour(maxed()) * 24;
    const quest = t.questHaul(t.tierById('epic'), maxed());
    expect(idle + quest).toBeGreaterThan(80000);
    expect(idle + quest).toBeLessThan(130000);
  });

  it('stays well under the daily gambling cap even at the top', () => {
    // The bar this was balanced against. A turtle that out-earns a full day of
    // the casino would make every other game in the app pointless.
    expect(t.ratePerHour(maxed()) * 24).toBeLessThan(1000000);
  });

  it('pays about the same per hour whichever ORDINARY quest you take', () => {
    // The long trips are for people who cannot check in often, NOT a strictly
    // better choice. If a 24h quest paid double per hour, nobody would ever
    // take a short one and three quarters of the board would be decoration.
    const rates = t.QUEST_TIERS.filter(q => !q.grand)
      .map(tier => t.questHaul(tier, turtle()) / tier.hours);
    expect(Math.max(...rates) / Math.min(...rates)).toBeLessThan(1.5);
  });

  it('PAYS THE GRAND ROADS MORE PER HOUR, because they can pay nothing at all', () => {
    // The one place the rule above is deliberately broken. A road where a
    // maxed turtle is taken more than half the time and can fail his way out
    // of it has to pay a premium, or nobody sane walks it.
    const rate = (tier) => t.questHaul(tier, turtle()) / tier.hours;
    const epic = rate(t.tierById('epic'));
    for (const q of t.QUEST_TIERS.filter(x => x.grand)) {
      expect(rate(q), `${q.id} pays no better per hour than a Great Voyage`)
        .toBeGreaterThan(epic);
      // And not so much better that the rest of the board is decoration —
      // three days of waiting has to be a gamble, not a strictly better plan.
      expect(rate(q), `${q.id} makes every other road pointless`)
        .toBeLessThan(epic * 2.5);
    }
  });

  it('MAKES THE GRAND ROADS RISKIER THAN ANYTHING SHELL CAN FIX', () => {
    // The whole premise. Without the floor, a maxed turtle at Shell 10 sits on
    // a 4% base and even four times the risk leaves him safer on a three-day
    // road than a rank-1 turtle is on a two-hour one.
    const best = maxed();
    const worstOrdinary = Math.max(...t.QUEST_TIERS.filter(q => !q.grand)
      .map(q => t.mishapChance(q, best)));
    for (const q of t.QUEST_TIERS.filter(x => x.grand)) {
      expect(t.mishapChance(q, best), `${q.id} is not risky for a maxed turtle`)
        .toBeGreaterThan(worstOrdinary * 3);
    }
    // Over half the time on the longest road, for the best turtle in the game.
    expect(t.mishapChance(t.tierById('leviathan'), best)).toBeGreaterThan(0.5);
    // And gear cannot buy its way out of it either.
    const armoured = t.mishapChance(t.tierById('leviathan'), best,
      { turtleBody: 'tg_body_void' });
    expect(armoured).toBe(t.mishapChance(t.tierById('leviathan'), best));
  });

  it('makes the long trips riskier, which is what really separates them', () => {
    const risks = t.QUEST_TIERS.map(tier => t.mishapChance(tier, turtle()));
    expect(risks).toEqual([...risks].sort((a, b) => a - b));
    expect(risks[risks.length - 1]).toBeGreaterThan(risks[0] * 2);
  });
});

describe('upgrades', () => {
  it('makes every track do something at rank 10 that it did not at rank 1', () => {
    // A track that reads well and changes nothing is the worst kind of
    // upgrade: it takes real coins for a number that moves on screen only.
    expect(t.ratePerHour(maxed())).toBeGreaterThan(t.ratePerHour(turtle()) * 10);
    expect(t.questDuration(t.tierById('epic'), maxed()))
      .toBeLessThan(t.questDuration(t.tierById('epic'), turtle()));
    expect(t.mishapChance(t.tierById('epic'), maxed()))
      .toBeLessThan(t.mishapChance(t.tierById('epic'), turtle()));
    expect(t.satchelCap(maxed())).toBeGreaterThan(t.satchelCap(turtle()) * 10);
  });

  it('KEEPS EVERY RANK A REAL DECISION, measured against what it earns', () => {
    // This used to pin a ten-million-coin total, back when maxing a turtle took
    // a hundred and seventy-seven days of income. That number was not a sink,
    // it was a wall — and the same wall let anybody with a casino balance buy
    // the whole tree in one sitting, so it protected nothing either.
    //
    // What matters now is the RATIO: a rank has to cost enough that buying it
    // is a decision rather than a formality. Each one is checked against what
    // the turtle earns per day at the rank it is bought from.
    for (let rank = 1; rank < t.MAX_RANK; rank++) {
      const at = turtle({ fortune: rank, speed: rank, shell: rank, satchel: rank });
      const perDay = t.ratePerHour(at) * 24;
      const cost = t.upgradeCost(rank);
      expect(cost / perDay, `rank ${rank + 1} is pocket change`).toBeGreaterThan(0.15);
      expect(cost / perDay, `rank ${rank + 1} is a wall`).toBeLessThan(20);
    }
  });

  it('is reachable in about a week, which is the whole point of the curve', () => {
    // The number that was actually asked for. Simulated against the real
    // income curve: a keeper who keeps his turtle working reaches a fully
    // maxed one — and therefore prestige — in roughly seven days.
    const perTrack = t.UPGRADE_COST.reduce((a, b) => a + b, 0);
    const total = perTrack * t.TRACKS.length;
    expect(total).toBeGreaterThan(200000);
    expect(total).toBeLessThan(700000);
    // And the whole tree costs a few days at the income it unlocks, so the
    // SECOND prestige is paced by the work gate rather than by the coins.
    expect(total / bestPerDay(maxed())).toBeLessThan(7);
  });

  it('AGREES WITH THE WORK GATE IN firestore.rules', () => {
    // The rules repeat these as literals because a rule cannot import. If the
    // two drift, an honest player's upgrade is refused by the server for a
    // reason nothing on screen explains.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const from = rules.indexOf('function withinRankGate');
    const block = rules.slice(from, rules.indexOf('\n    }', from));
    for (const gate of t.RANK_GATE) {
      expect(block, `rules do not know about ${gate}`).toContain(`>= ${gate} * scale`);
    }
    // Nine thresholds for nine ranks above the first.
    expect(t.RANK_GATE).toHaveLength(t.MAX_RANK - 1);
  });

  it('opens ranks in step, and asks more each prestige', () => {
    expect(t.rankAllowed({ lifetime: 0 })).toBe(1);
    expect(t.rankAllowed({ lifetime: t.RANK_GATE[0] })).toBe(2);
    expect(t.rankAllowed({ lifetime: 99999999 })).toBe(t.MAX_RANK);
    // The same work buys less the second time round, which is what keeps the
    // later laps a commitment rather than a formality.
    expect(t.rankAllowed({ lifetime: t.RANK_GATE[0], prestige: 3 })).toBe(1);
  });

  it('SAYS WHICH of the two things is missing', () => {
    // Coins short and work short are different problems with different fixes,
    // and a button that just says "locked" tells a player neither.
    expect(t.upgradeBlockedReason(turtle({ lifetime: 0 }), 'fortune', 9e9))
      .toMatch(/brought home/i);
    expect(t.upgradeBlockedReason(turtle({ lifetime: 5000 }), 'fortune', 0))
      .toMatch(/needs/i);
    expect(t.upgradeBlockedReason(turtle({ lifetime: 5000 }), 'fortune', 9e9)).toBeNull();
    expect(t.upgradeBlockedReason(maxed(), 'fortune', 9e9)).toMatch(/top/i);
  });

  it('gets dearer every single rank', () => {
    for (let i = 1; i < t.UPGRADE_COST.length; i++) {
      expect(t.UPGRADE_COST[i]).toBeGreaterThan(t.UPGRADE_COST[i - 1]);
    }
    expect(t.upgradeCost(t.MAX_RANK), 'rank 10 still charges for an 11th').toBeNull();
  });

  it('refuses a rank outside 1..10, however it is stored', () => {
    expect(t.ranks({ fortune: 0 }).fortune).toBe(1);
    expect(t.ranks({ fortune: 99 }).fortune).toBe(10);
    expect(t.ranks({}).fortune).toBe(1);
    expect(t.ranks({ fortune: 'lots' }).fortune).toBe(1);
  });
});

describe('the satchel', () => {
  it('fills at the hourly rate', () => {
    const now = Date.now();
    expect(t.pendingCoins(turtle(), now - 2 * HOUR, now)).toBe(t.ratePerHour(turtle()) * 2);
  });

  it('STOPS AT THE CAP — which is what makes Satchel worth buying', () => {
    // Leave him a week and you get one satchel, not a week's worth. Without
    // this the upgrade is decoration and there is no reason to check in.
    const now = Date.now();
    expect(t.pendingCoins(turtle(), now - 7 * 24 * HOUR, now)).toBe(t.satchelCap(turtle()));
  });

  it('is worth nothing the instant it is emptied', () => {
    // The tapping case: collect, collect again, collect again.
    const now = Date.now();
    expect(t.pendingCoins(turtle(), now, now)).toBe(0);
    expect(t.pendingCoins(turtle(), now + 5000, now)).toBe(0);   // clock skew
  });

  it('says when it will be full, and says now when it already is', () => {
    // The screen used to work this out for itself, which is one arithmetic
    // slip away from a countdown that disagrees with the bar above it.
    const now = Date.now();
    const hours = t.satchelCap(turtle()) / t.ratePerHour(turtle());
    expect(t.msUntilFull(turtle(), now, now) / HOUR).toBeCloseTo(hours, 2);
    expect(t.msUntilFull(turtle(), now - 99 * HOUR, now)).toBe(0);
  });

  it('never exceeds what the security rule will allow', () => {
    // MAX_COLLECT is mirrored in firestore.rules. If the curves grew past it,
    // every collection by a maxed turtle would be silently refused — the game
    // would look broken only for the players who had invested the most.
    expect(t.pendingCoins(maxed(), Date.now() - 30 * 24 * HOUR)).toBeLessThanOrEqual(t.MAX_COLLECT);
  });
});

describe('the quest clock', () => {
  it('asks for a length the rules will accept, for every tier and rank', () => {
    // The rule bounds `ms` between 80 minutes and three days, because it
    // cannot know a turtle's Speed. A tier or a curve that fell outside would
    // make that quest unsendable — READ OUT OF THE RULES rather than typed, so
    // a road added here without widening the bound there fails loudly instead
    // of shipping as a button that does nothing.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const body = /function isTurtleQuestStart\(\)[\s\S]*?\n {4}\}/.exec(rules)[0];
    const lo = Number(/get\('ms', 0\) >= (\d+)/.exec(body)[1]);
    const hi = Number(/get\('ms', 0\) <= (\d+)/.exec(body)[1]);
    for (const tier of t.QUEST_TIERS) {
      for (const rank of [1, 5, 10]) {
        const ms = t.questDuration(tier, turtle({ speed: rank }));
        expect(ms, `${tier.id} at speed ${rank}`).toBeGreaterThanOrEqual(lo);
        expect(ms, `${tier.id} at speed ${rank}`).toBeLessThanOrEqual(hi);
      }
    }
  });

  it('counts down from the SERVER stamp, not from when the screen loaded', () => {
    const started = Date.now() - HOUR;
    const out = turtle({ quest: { tier: 'day', startedAt: { toMillis: () => started }, ms: 6 * HOUR } });
    expect(t.questRemaining(out, Date.now())).toBeCloseTo(5 * HOUR, -4);
    expect(t.questDone(out, Date.now())).toBe(false);
  });

  it('is done only once the time has really passed', () => {
    const started = Date.now() - 7 * HOUR;
    const out = turtle({ quest: { tier: 'day', startedAt: { toMillis: () => started }, ms: 6 * HOUR } });
    expect(t.questDone(out, Date.now())).toBe(true);
  });

  it('IS NOT DONE while the server stamp is still in flight', () => {
    // Between the write and the round trip, `startedAt` is a sentinel with no
    // millis. Reading that as 0 would make every brand-new quest instantly
    // claimable — the exact hole the rules exist to close, opened by the
    // client for the one second nobody is looking.
    const pending = turtle({ quest: { tier: 'epic', startedAt: null, ms: 24 * HOUR } });
    expect(t.questDone(pending, Date.now())).toBe(false);
    expect(t.questRemaining(pending, Date.now())).toBe(24 * HOUR);
  });

  it('never asks for a haul the security rule will refuse', () => {
    for (const tier of t.QUEST_TIERS) {
      const ceiling = tier.grand ? t.MAX_GRAND_HAUL : t.MAX_QUEST_HAUL;
      expect(t.questHaul(tier, maxed()), `${tier.id}`).toBeLessThanOrEqual(ceiling);
    }
    // The ordinary ceiling must NOT have crept up to hold a grand haul. That is
    // the whole reason grand roads have a stamp of their own — this ceiling is
    // the one a forger reaches every eighty minutes.
    expect(t.MAX_QUEST_HAUL).toBeLessThan(t.MAX_GRAND_HAUL);
    expect(t.MAX_QUEST_HAUL).toBe(Math.max(...t.QUEST_TIERS.filter(q => !q.grand)
      .map(q => Math.round(q.haul * t.FORTUNE_MULT[t.MAX_RANK - 1]
        * t.PRESTIGE_MULT[t.MAX_PRESTIGE]))));
  });
});

describe('coming home', () => {
  const tier = () => t.tierById('epic');

  it('brings the full haul when nothing goes wrong', () => {
    const r = t.resolveQuest(tier(), turtle(), () => 0.99);
    expect(r.captured).toBe(false);
    expect(r.coins).toBe(t.questHaul(tier(), turtle()));
  });

  it('brings NOTHING at the moment it goes wrong — it goes to the escape', () => {
    // v1 handed back a reduced haul here. Capture replaced that: the haul is
    // not lost and not paid, it is at stake, and the minigame decides.
    const r = t.resolveQuest(tier(), turtle(), () => 0);
    expect(r.captured).toBe(true);
    expect(r.coins).toBe(0);
  });

  it('goes wrong less often with a better shell', () => {
    expect(t.mishapChance(tier(), maxed()))
      .toBeLessThan(t.mishapChance(tier(), turtle()));
  });

  it('never goes wrong more often than not, however rough the road', () => {
    for (const tr of t.QUEST_TIERS) {
      expect(t.mishapChance(tr, turtle())).toBeLessThanOrEqual(0.6);
    }
  });
});

describe('being captured, and getting out', () => {
  const tier = () => t.tierById('epic');

  it('is what a mishap turned out to BE — same odds, same Shell curve', () => {
    // Capture replaced mishaps rather than being bolted on beside them, which
    // is why none of v1's balance had to move and why Shell still means
    // exactly what its description says.
    expect(t.resolveQuest(tier(), turtle(), () => 0).captured).toBe(true);
    expect(t.resolveQuest(tier(), turtle(), () => 0.99).captured).toBe(false);
    expect(t.mishapChance(tier(), maxed())).toBeLessThan(t.mishapChance(tier(), turtle()));
  });

  it('PAYS NOTHING at the moment of capture — the haul is what is at stake', () => {
    const r = t.resolveQuest(tier(), turtle(), () => 0);
    expect(r.coins).toBe(0);
    expect(r.atStake).toBe(t.questHaul(tier(), turtle()));
  });

  it('pays a multiple of the haul for a clean escape', () => {
    const haul = t.questHaul(tier(), turtle());
    expect(t.escapeReward(tier(), turtle(), 0)).toBe(haul * t.ESCAPE_MULT.epic);
  });

  it('ALWAYS beats the ordinary haul, even scraping out on the last life', () => {
    // The floor that stops a capture being a punishment with extra steps: a
    // rescue you barely survived must never be worth less than not being
    // caught at all.
    for (const tr of t.QUEST_TIERS) {
      for (const misses of [0, 1, 2]) {
        expect(t.escapeReward(tr, turtle(), misses),
          `${tr.id} with ${misses} misses`).toBeGreaterThan(t.questHaul(tr, turtle()));
      }
    }
  });

  it('pays more for the roads that are more likely to take him', () => {
    // Risk and reward have to move together or the quest board is not a choice.
    const mult = t.QUEST_TIERS.filter(q => !q.grand).map(tr => t.ESCAPE_MULT[tr.id]);
    expect(mult).toEqual([...mult].sort((a, b) => a - b));
  });

  it('INVERTS THAT ON THE GRAND ROADS, deliberately and for a reason', () => {
    // The multiple rises with length everywhere else because capture is rare.
    // On a road where a maxed turtle is taken more than half the time, a rising
    // multiple would make being captured BETTER than a clean run — the player
    // would be hoping for the thing meant to frighten them, and "high risk"
    // would mean a jackpot with extra steps. The smallest multiple in the game
    // is what keeps the haul the prize and the road the gamble.
    const smallest = Math.min(...Object.values(t.ESCAPE_MULT));
    for (const q of t.QUEST_TIERS.filter(x => x.grand)) {
      expect(t.ESCAPE_MULT[q.id], `${q.id} pays a premium for being caught`)
        .toBe(smallest);
    }
    // The invariant the ordinary roads still keep: a scraped rescue must never
    // pay less than simply not being caught, or the event is a punishment with
    // extra steps.
    expect(smallest * Math.min(...t.ESCAPE_GRADE)).toBeGreaterThan(1);
  });

  it('MAKES THE GRAND LOCKS NARROWER, so a capture can really cost him', () => {
    // A high capture chance alone is not risk. A maxed turtle picks an ordinary
    // lock most times, so without this being taken would just be a detour.
    for (const q of t.QUEST_TIERS.filter(x => x.grand)) {
      for (const lock of [0, 1, 2]) {
        expect(t.escapeZone(lock, 10, null, q.lockScale),
          `${q.id} lock ${lock} is no harder than an ordinary road`)
          .toBeLessThan(t.escapeZone(lock, 10));
      }
    }
    // Narrower with each road, like everything else about them.
    const width = (q) => t.escapeZone(0, 10, null, t.tierById(q).lockScale);
    expect(width('leviathan')).toBeLessThan(width('sunless'));
    expect(width('sunless')).toBeLessThan(width('odyssey'));
  });

  it('never asks for more than the security rule allows', () => {
    for (const tr of t.QUEST_TIERS) {
      const ceiling = tr.grand ? t.MAX_GRAND_ESCAPE : t.MAX_ESCAPE;
      expect(t.escapeReward(tr, maxed(), 0), `${tr.id}`).toBeLessThanOrEqual(ceiling);
    }
    // Derived, not restated: pinning the literal here only asserted that
    // somebody had typed the same number twice, and it moves every time the
    // prestige ladder or the Fortune curve does. What matters is that the
    // rules carry the SAME derived number, which is the drift check below.
    expect(t.MAX_ESCAPE).toBe(Math.round(Math.max(
      ...t.QUEST_TIERS.filter(q => !q.grand).map(
        tr => tr.haul * t.FORTUNE_MULT[t.MAX_RANK - 1]
          * t.PRESTIGE_MULT[t.MAX_PRESTIGE] * (t.ESCAPE_MULT[tr.id] || 2)))));
  });

  it('gives a better Shell a wider gap to aim at', () => {
    // The one upgrade that both stops him being caught AND helps him get out,
    // which is what makes it read as a single idea rather than two.
    for (const lock of [0, 1, 2]) {
      expect(t.escapeZone(lock, 10)).toBeGreaterThan(t.escapeZone(lock, 1));
    }
  });

  it('gets harder with each lock, and stays winnable at rank 1', () => {
    expect(t.escapeZone(1, 1)).toBeLessThan(t.escapeZone(0, 1));
    expect(t.escapeZone(2, 1)).toBeLessThan(t.escapeZone(1, 1));
    // A minigame you cannot beat without upgrades is a paywall, not a game.
    expect(t.escapeZone(2, 1)).toBeGreaterThan(0.1);
    expect(t.escapeSpeed(2)).toBeGreaterThan(t.escapeSpeed(0));
  });

  it('knows a captured turtle from a free one, and a spent attempt', () => {
    const held = turtle({ quest: { tier: 'epic', startedAt: {}, ms: 1, captured: true } });
    expect(t.isCaptured(held)).toBe(true);
    expect(t.escapeSpent(held)).toBe(false);
    expect(t.escapeSpent({ ...held, quest: { ...held.quest, tried: true } })).toBe(true);
    expect(t.isCaptured(turtle())).toBe(false);
  });
});

describe('the quest board', () => {
  it('deals three', () => {
    expect(t.questBoard(turtle({ collectedAt: { toMillis: () => 1 } }))).toHaveLength(3);
  });

  it('ALWAYS OFFERS A SHORT TRIP', () => {
    // A board with nothing under twelve hours tells somebody with ten minutes
    // to come back tomorrow, which is the wrong answer for the tier that
    // exists to be convenient.
    for (let i = 0; i < 60; i++) {
      const board = t.questBoard(turtle({ collectedAt: { toMillis: () => i * 7919 } }));
      expect(board.some(x => x.id === 'short'), `board ${i} had no short trip`).toBe(true);
    }
  });

  it('deals a new hand when he comes home, not the same three forever', () => {
    const hands = new Set();
    for (let i = 0; i < 40; i++) {
      hands.add(t.questBoard(turtle({ collectedAt: { toMillis: () => i * 104729 } }))
        .map(x => x.id).join('|'));
    }
    expect(hands.size, 'the board never changed').toBeGreaterThan(1);
  });

  it('is stable while nothing has changed', () => {
    const a = turtle({ collectedAt: { toMillis: () => 555 } });
    expect(t.questBoard(a).map(x => x.id)).toEqual(t.questBoard(a).map(x => x.id));
  });

  it('offers them shortest first', () => {
    const board = t.questBoard(turtle({ collectedAt: { toMillis: () => 42 } }));
    expect(board.map(x => x.hours)).toEqual([...board.map(x => x.hours)].sort((a, b) => a - b));
  });
});

describe('he looks more upgraded as he gets more upgraded', () => {
  // Straight off the banner, which advertises exactly this: five turtles in a
  // row picking up a hat, goggles, a pack and a jetpack. Ten ranks across four
  // tracks is a lot of coins to spend on numbers that only move a progress
  // bar, so the thing being upgraded has to look it.
  it('starts plain and ends legendary', () => {
    expect(t.gearTier(turtle()).id).toBe('plain');
    expect(t.gearTier(maxed()).id).toBe('jet');
  });

  it('changes several times on the way, not once at the end', () => {
    const seen = new Set();
    for (let r = 1; r <= t.MAX_RANK; r++) {
      seen.add(t.gearTier(turtle({ fortune: r, speed: r, shell: r, satchel: r })).id);
    }
    expect(seen.size, 'he only ever looks two ways').toBeGreaterThanOrEqual(4);
  });

  it('reads the TOTAL, not one favoured track', () => {
    // It should say "this turtle has been invested in", not hand out a badge
    // for whichever track somebody happened to buy first.
    const spread = turtle({ fortune: 5, speed: 5, shell: 5, satchel: 5 });     // 20
    const lopsided = turtle({ fortune: 10, speed: 8, shell: 1, satchel: 1 });  // 20
    expect(t.gearTier(spread).total).toBe(t.gearTier(lopsided).total);
    expect(t.gearTier(spread).id).toBe(t.gearTier(lopsided).id);
  });

  it('never goes backwards as ranks rise', () => {
    const order = t.GEAR_TIERS.map(g => g.id);
    let last = -1;
    for (let r = 1; r <= t.MAX_RANK; r++) {
      const i = order.indexOf(t.gearTier(turtle({ fortune: r, speed: r, shell: r, satchel: r })).id);
      expect(i).toBeGreaterThanOrEqual(last);
      last = i;
    }
  });
});

describe('an admin starting somebody over', () => {
  it('DELETES the turtle rather than blanking it', async () => {
    // The difference is the whole feature: a deleted turtle means the player
    // lands in the hatchery and names a new one. A blanked one would take
    // away their progress AND their fresh start in the same stroke.
    h.deleted.length = 0;
    await t.adminResetTurtle('someone');
    expect(h.deleted).toEqual(['turtles/someone']);
  });

  it('touches nothing on the user doc', () => {
    // The rate-limit stamps there are not progress — they are the clock the
    // security rules measure a payout against. Clearing ttAt would hand the
    // fresh turtle an instant full satchel, which is a reward for being
    // reset.
    const src = fs.readFileSync('src/utils/turtle/turtle.js', 'utf8');
    const fn = src.slice(src.indexOf('export async function adminResetTurtle'));
    expect(fn.slice(0, 200)).not.toMatch(/users|ttAt|coins/);
  });

  it('is admin-only in the rules, not just in the button', () => {
    // Cut to the block's real end rather than a fixed number of characters.
    // The character count broke the moment the turtle rules grew, which is a
    // test failing for a reason that has nothing to do with what it checks.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const from = rules.indexOf('match /turtles/{ownerUid}');
    const block = rules.slice(from, rules.indexOf('\n    }', from));
    expect(block).toContain('allow delete: if isAdminEmail();');
  });

  it('asks before it does it, and says what is lost', () => {
    const page = fs.readFileSync('src/pages/SettingsPage.jsx', 'utf8');
    expect(page).toContain('handleResetTurtle');
    expect(page).toMatch(/window\.confirm\(\s*\n?\s*`Start \$\{name/);
    expect(page).toMatch(/every upgrade/);
    expect(page).toMatch(/coin balance is not touched/);
  });
});

describe('naming him', () => {
  it('takes an ordinary name', () => {
    expect(t.validateTurtleName('Shelly')).toBeNull();
    expect(t.validateTurtleName("O'Shell-2")).toBeNull();
  });

  it('refuses an empty one, an overlong one, and one full of symbols', () => {
    // His name is shown to other players once battles arrive, so it is held to
    // the same shape as everything else players can type.
    expect(t.validateTurtleName('   ')).toMatch(/name/i);
    expect(t.validateTurtleName('x'.repeat(t.MAX_NAME_LEN + 1))).toMatch(/characters/i);
    expect(t.validateTurtleName('<script>')).toMatch(/letters/i);
  });
});

/**
 * TURTLE VS TURTLE.
 *
 * Two things are pinned here, and they are pinned because both have already
 * been wrong once.
 *
 * The ODDS: the first version of fight() multiplied each side's power by a
 * random factor, and the ranges did not overlap — a rank-1 turtle beat a maxed
 * one exactly zero times in twenty thousand fights, while the comment above it
 * promised one in ten. A comment cannot be run, so the numbers are asserted.
 *
 * The ACCOUNTING: a battle is a transfer that Firestore rules cannot enforce,
 * so what bounds it is the size of the stake. Every path is checked against
 * MAX_STEAL, and the log is checked to contain a line only where coins really
 * moved — a line for a payout that never happened would break the balance
 * audit for whichever player got robbed.
 */
describe('what a turtle is carrying', () => {
  const out = (tierId, ms, ago) => turtle({
    quest: { tier: tierId, ms, startedAt: { toMillis: () => Date.now() - ago } },
  });

  it('carries nothing the moment he sets off', () => {
    expect(t.carrying(out('day', 6 * HOUR, 0))).toBe(0);
  });

  it('carries the whole haul once the quest is done', () => {
    const him = out('day', 6 * HOUR, 6 * HOUR);
    expect(t.carrying(him)).toBe(t.questHaul(t.tierById('day'), him));
  });

  it('carries it pro-rata in between — half way is half the haul', () => {
    const him = out('day', 6 * HOUR, 3 * HOUR);
    const full = t.questHaul(t.tierById('day'), him);
    expect(t.carrying(him)).toBeGreaterThan(full * 0.45);
    expect(t.carrying(him)).toBeLessThan(full * 0.55);
  });

  it('carries nothing when he is home, and nothing when he is captured', () => {
    expect(t.carrying(turtle())).toBe(0);
    const held = out('day', 6 * HOUR, 6 * HOUR);
    held.quest.captured = true;
    expect(t.carrying(held)).toBe(0);
  });

  it('never carries more than one battle is allowed to move', () => {
    // The rules cap a battle credit at MAX_STEAL. If a maxed turtle on the
    // dearest quest could carry more than that, the biggest legitimate robbery
    // in the game would be silently refused by the server.
    const rich = maxed();
    rich.quest = { tier: 'epic', ms: 24 * HOUR, startedAt: { toMillis: () => Date.now() - 24 * HOUR } };
    expect(t.carrying(rich)).toBeLessThanOrEqual(t.MAX_STEAL);
  });
});

describe('the odds of a fight', () => {
  const rank = (n) => turtle({ fortune: n, speed: n, shell: n, satchel: n });

  it('is an even fight between equals', () => {
    expect(t.winChance(rank(5), rank(5))).toBeCloseTo(0.5, 6);
  });

  it('favours the stronger turtle, and by more the bigger the gap', () => {
    const near = t.winChance(rank(6), rank(5));
    const far = t.winChance(rank(10), rank(1));
    expect(near).toBeGreaterThan(0.5);
    expect(far).toBeGreaterThan(near);
  });

  it('leaves a beginner about one fight in ten against a maxed turtle', () => {
    // The number the sharpness constant was tuned to hit. A straight ratio
    // would have paid a beginner nearly one in five, which is a poor return on
    // ten million coins of upgrades; nothing at all would make the whole
    // system a tax on new players.
    const p = t.winChance(rank(1), rank(10));
    expect(p).toBeGreaterThan(0.08);
    expect(p).toBeLessThan(0.13);
  });

  it('never makes either side hopeless or certain', () => {
    // A battle you cannot win is a tax with a cutscene; one you cannot lose
    // makes the game pointless for everybody below you.
    expect(t.winChance(rank(1), rank(10))).toBeGreaterThanOrEqual(t.BATTLE_FLOOR);
    expect(t.winChance(rank(10), rank(1))).toBeLessThanOrEqual(1 - t.BATTLE_FLOOR);
  });

  it('ignores Fortune — a rich turtle is a target, not a warrior', () => {
    const rich = turtle({ fortune: 10, speed: 1, shell: 1, satchel: 10 });
    expect(t.battlePower(rich)).toBe(t.battlePower(turtle()));
  });

  it('rolls against exactly that chance', () => {
    const mine = rank(5), theirs = rank(5);
    const p = t.winChance(mine, theirs);
    expect(t.fight(mine, theirs, () => p - 0.0001).won).toBe(true);
    expect(t.fight(mine, theirs, () => p + 0.0001).won).toBe(false);
  });

  it('actually produces those odds over many rolls, not just on paper', () => {
    // The check the first implementation would have failed. winChance() is
    // arithmetic; this runs the dice.
    let wins = 0;
    for (let i = 0; i < 20000; i++) if (t.fight(rank(1), rank(10)).won) wins++;
    expect(wins / 20000).toBeGreaterThan(0.07);
    expect(wins / 20000).toBeLessThan(0.14);
  });

  it('meets somebody more often on a rougher road, but never most of the time', () => {
    expect(t.encounterChance(t.tierById('epic')))
      .toBeGreaterThan(t.encounterChance(t.tierById('short')));
    for (const tr of t.QUEST_TIERS) {
      expect(t.encounterChance(tr)).toBeLessThanOrEqual(0.45);
    }
  });
});

/**
 * PRESTIGE, and the thing it drags along behind it.
 *
 * Every turtle ceiling in firestore.rules is derived from what a legitimate
 * maxed turtle can earn, so raising the maximum raises what a FORGED claim can
 * mint — for everybody, since the rules cannot cheaply know one turtle's
 * prestige while judging a write to another document. That is the whole
 * argument for capping the ladder, and it only holds if the two files agree
 * about the numbers.
 *
 * They drifted the moment prestige landed: four emulator cases were still
 * pinned to the old ceilings. This is the guard that catches it next time, in
 * the cheap suite rather than the one that needs a JDK.
 */
describe('prestige', () => {
  // "Topped" means the WHOLE game now — four turtle tracks and three claws.
  const topped = (over = {}) =>
    turtle({
      fortune: 10, speed: 10, shell: 10, satchel: 10,
      huntName: 'Rajah', huntPower: 10, huntSpeed: 10, huntFury: 10,
      ...over,
    });

  it('is worth nothing until it has been done once', () => {
    expect(t.prestigeMult(turtle())).toBe(1);
    expect(t.prestigeLevel(turtle())).toBe(0);
  });

  it('multiplies BOTH faucets, not just the trickle', () => {
    // Lifting only the trickle would make the reward for resetting a maxed
    // turtle the weakest thing in the game.
    const plain = topped();
    const proud = topped({ prestige: 5 });
    expect(t.ratePerHour(proud)).toBeGreaterThan(t.ratePerHour(plain));
    for (const tier of t.QUEST_TIERS) {
      expect(t.questHaul(tier, proud)).toBeGreaterThan(t.questHaul(tier, plain));
    }
  });

  it('diminishes, and stops', () => {
    /**
     * WHAT THIS RULE IS FOR: a step that GREW would make the top of the ladder
     * pay best, which is the opposite of the intent.
     *
     * ── THE ONE SEAM, PINNED RATHER THAN EXCUSED ──────────────────────────
     *
     * The ladder's top went to 15x, and that could not be done with shrinking
     * rungs: level 50's step is 0.002, so 450 more of those reach 3.802 at the
     * very most, while 15x needs 0.027 a rung. So level 51 is a deliberate
     * jump from the old ladder to the new one — and it is the ONLY one. This
     * collects every level that breaks the rule and asserts the list is
     * exactly [51], so a second jump anywhere, of any size, still fails here.
     * An `if (i === 51) continue` would have excused a whole class of mistake
     * instead of one known number.
     */
    const grew = [];
    const richer = [];
    for (let i = 2; i < t.PRESTIGE_MULT.length; i++) {
      const gain = t.PRESTIGE_MULT[i] - t.PRESTIGE_MULT[i - 1];
      const before = t.PRESTIGE_MULT[i - 1] - t.PRESTIGE_MULT[i - 2];
      if (!(gain <= before + 1e-9)) grew.push(i);
      if (!(gain / t.PRESTIGE_MULT[i - 1] < before / t.PRESTIGE_MULT[i - 2])) richer.push(i);
    }
    expect(grew, 'a rung got bigger somewhere other than the seam at 51').toEqual([51]);
    expect(richer, 'a rung got proportionally richer somewhere other than the seam').toEqual([51]);

    /**
     * AND THE SEAM IS THE ONLY PLACE THE PROPORTIONAL RULE BENDS. Past it the
     * ladder still pays best at the bottom, which is what "diminishing" was
     * ever really about: each rung is worth a smaller share of what the turtle
     * already earns than the rung below it.
     */
    for (let i = 53; i < t.PRESTIGE_MULT.length; i++) {
      const gain = t.PRESTIGE_MULT[i] - t.PRESTIGE_MULT[i - 1];
      const before = t.PRESTIGE_MULT[i - 1] - t.PRESTIGE_MULT[i - 2];
      expect(gain / t.PRESTIGE_MULT[i - 1], `rung ${i} is worth a bigger share than the last`)
        .toBeLessThan(before / t.PRESTIGE_MULT[i - 2]);
    }

    for (let i = 1; i < t.PRESTIGE_MULT.length; i++) {
      expect(t.PRESTIGE_MULT[i], `level ${i} is not a step up`)
        .toBeGreaterThan(t.PRESTIGE_MULT[i - 1]);
    }
    expect(t.PRESTIGE_MULT).toHaveLength(t.MAX_PRESTIGE + 1);
  });

  it('KEEPS EVERY RUNG ANYBODY HAS ALREADY CLIMBED, exactly', () => {
    /**
     * The contract that has survived three extensions — 5 to 25 to 50 to 500 —
     * and the one that would be easiest to break now that 51-500 are
     * GENERATED rather than typed. A turtle sitting at prestige 20 earns
     * 2.46x; a regeneration that re-spaced the ladder to fit a new shape would
     * quietly pay them less for a level they already own, and nothing else in
     * this suite would notice. So the old values are written out here, by
     * hand, one last time.
     */
    const climbed = [
      1, 1.25, 1.45, 1.6, 1.7, 1.75, 1.80, 1.85, 1.90, 1.95, 2.00, 2.05,
      2.10, 2.15, 2.20, 2.25, 2.30, 2.34, 2.38, 2.42, 2.46, 2.50, 2.54,
      2.57, 2.60, 2.63, 2.659, 2.685, 2.709, 2.731, 2.751, 2.769, 2.785,
      2.799, 2.812, 2.824, 2.834, 2.843, 2.851, 2.858, 2.865, 2.871, 2.876,
      2.881, 2.885, 2.889, 2.892, 2.895, 2.898, 2.900, 2.902,
    ];
    climbed.forEach((m, level) => {
      expect(t.PRESTIGE_MULT[level], `level ${level} pays differently than it used to`)
        .toBeCloseTo(m, 10);
    });
  });

  it('GOES TO TEN THOUSAND, and tops out where the ceilings were priced for', () => {
    /**
     * The top multiplier is the number every turtle ceiling in firestore.rules
     * is derived from, so it is pinned here rather than left to whatever the
     * generator happens to produce. 262 is what the rules are priced for.
     *
     * THE LADDER WENT 500 -> 10,000 ON REQUEST, keeping each rung's value
     * rather than spreading the old 15x thinner — which was the choice, made
     * knowing what it costs: 262/15 is 17.5x on every ceiling below, and the
     * dearest of them is what a FORGED grand rescue could mint. See the note
     * on ladderTo() and docs/firestore-rules-notes.md.
     */
    expect(t.MAX_PRESTIGE).toBe(10000);
    expect(t.PRESTIGE_MULT[t.MAX_PRESTIGE]).toBeCloseTo(262, 10);
    // The seam, pinned to its size and its place. There is exactly ONE level
    // whose rung is bigger than the one before it, and it is 51.
    expect(t.PRESTIGE_MULT[51] - t.PRESTIGE_MULT[50]).toBeCloseTo(0.027, 10);
    // The climb through the middle, unchanged from the 500-rung ladder for
    // every level that existed on it — extending the top must not re-price
    // anybody's current level.
    expect(t.PRESTIGE_MULT[100]).toBeCloseTo(4.252, 10);
    expect(t.PRESTIGE_MULT[300]).toBeCloseTo(9.652, 10);
    expect(t.PRESTIGE_MULT[500]).toBeCloseTo(15, 10);
    // And the new half, so "10,000 levels" is not 9,500 of them doing nothing.
    expect(t.PRESTIGE_MULT[1000]).toBeCloseTo(28, 10);
    expect(t.PRESTIGE_MULT[5000]).toBeCloseTo(132, 10);
    // Three decimals all the way down, or the table renders 3.2010000000000005.
    for (const m of t.PRESTIGE_MULT) {
      expect(Math.abs(m * 1000 - Math.round(m * 1000)), `${m} is not a clean thousandth`)
        .toBeLessThan(1e-6);
    }
  });

  it('OWES A MILESTONE ONCE, IN ORDER, AND ONLY WHEN IT IS EARNED', () => {
    /**
     * The watermark arithmetic, on the client side of the same bound the rules
     * enforce. `paidThrough` is what the user document says has been paid;
     * everything here is about never asking for one twice and never skipping
     * one, because the rules would happily allow a skip and the player would
     * simply lose the lower prize.
     */
    expect(t.nextPrestigeBonus(99, 0), 'paid before the level was reached').toBeNull();
    expect(t.nextPrestigeBonus(100, 0)).toEqual({ level: 100, coins: 25000000 });
    expect(t.nextPrestigeBonus(100, 100), 'the same milestone came owing twice').toBeNull();
    // Away for two of them: the LOWER one is owed first, so both get claimed
    // rather than the higher one burning the lower.
    expect(t.nextPrestigeBonus(250, 0)).toEqual({ level: 100, coins: 25000000 });
    expect(t.nextPrestigeBonus(250, 100)).toEqual({ level: 200, coins: 50000000 });
    expect(t.nextPrestigeBonus(250, 200)).toBeNull();
    expect(t.nextPrestigeBonus(500, 400)).toEqual({ level: 500, coins: 250000000 });
    expect(t.nextPrestigeBonus(500, 500)).toBeNull();
    // Junk in a document must not mint anything.
    expect(t.nextPrestigeBonus(null, null)).toBeNull();
    expect(t.nextPrestigeBonus('500', -9)).toEqual({ level: 100, coins: 25000000 });
  });

  it('PAYS 575,000,000 FOR A WHOLE CLIMB, and that is the number to argue with', () => {
    // Written out rather than summed in a loop: this is the total a single
    // player can add to the economy from this feature, it is larger than
    // everything else in the game put together, and it should be impossible to
    // change it by accident without this line turning red.
    const all = t.BONUS_LEVELS.reduce((sum, l) => sum + t.PRESTIGE_BONUS[l], 0);
    expect(all).toBe(575000000);
    expect(t.BONUS_LEVELS).toEqual([100, 200, 300, 400, 500]);
  });

  it('POINTS AT THE NEXT MILESTONE AHEAD, which is all the panel may reveal', () => {
    // Only ever one, because a list of them ends at the last one and the last
    // one is the top of the ladder - the thing that is meant to be unknown.
    expect(t.upcomingPrestigeBonus(0)).toEqual({ level: 100, coins: 25000000 });
    expect(t.upcomingPrestigeBonus(100)).toEqual({ level: 200, coins: 50000000 });
    expect(t.upcomingPrestigeBonus(499)).toEqual({ level: 500, coins: 250000000 });
    expect(t.upcomingPrestigeBonus(500), 'the top told on itself').toBeNull();
  });

  it('CLAMPS a document claiming more levels than exist', () => {
    // It indexes an array. An unclamped level would be undefined, and every
    // number in the game would become NaN.
    expect(t.prestigeMult(topped({ prestige: t.MAX_PRESTIGE + 49 })))
      .toBe(t.PRESTIGE_MULT[t.MAX_PRESTIGE]);
    expect(t.prestigeMult(topped({ prestige: -3 }))).toBe(1);
    expect(Number.isFinite(t.ratePerHour(topped({ prestige: t.MAX_PRESTIGE + 49 })))).toBe(true);
  });

  it('is offered only to a maxed turtle who is home', () => {
    expect(t.canPrestige(topped())).toBe(true);
    expect(t.canPrestige(topped({ satchel: 9 }))).toBe(false);
    expect(t.canPrestige(turtle())).toBe(false);
    expect(t.canPrestige(topped({ quest: { tier: 'epic', ms: 1, startedAt: null } }))).toBe(false);
    expect(t.canPrestige(topped({ prestige: t.MAX_PRESTIGE }))).toBe(false);
  });

  /**
   * THE TIGER IS NO LONGER PART OF THIS, and the reason is worth keeping.
   *
   * Prestige used to require the tiger's claws at ten as well. The reasoning
   * was sound — the hunt shares this document and is half of what there is to
   * build — and it still cost players a day of confusion, because NOTHING ELSE
   * IN THE GAME AGREED WITH IT.
   *
   * The rules page said "once every track is at rank 10, you can send him
   * round again". The button said "Needs every track at rank 10". Only the gate
   * knew about the claws, so a player who maxed all four tracks read a button
   * telling them to do the thing they had just finished doing, with no way to
   * find out what was actually missing.
   *
   * It was reported exactly that way: they max everything and still cannot
   * prestige. Dropped rather than documented, because dropping it is what every
   * piece of copy already promised.
   */
  it('DOES NOT ASK ABOUT THE TIGER AT ALL', () => {
    // The whole of the reported bug, in one assertion: four maxed tracks and
    // claws at 1 is a turtle who can go round again.
    for (const claw of ['huntPower', 'huntSpeed', 'huntFury']) {
      expect(t.canPrestige(topped({ [claw]: 1 })), `${claw} still gates prestige`).toBe(true);
    }
    const noTiger = { ...topped() };
    delete noTiger.huntPower; delete noTiger.huntSpeed; delete noTiger.huntFury;
    expect(t.canPrestige(noTiger), 'a turtle who never woke a tiger is still blocked')
      .toBe(true);
  });

  /**
   * AND EVERY REMAINING REASON SAYS SO OUT LOUD.
   *
   * The button printed one fixed sentence whatever was wrong, which is what
   * made a hidden requirement undiscoverable. A reason rather than a boolean is
   * the pattern the rest of this game already uses — spinBlockedReason,
   * artifactBlockedReason, upgradeBlockedReason — and it is what stops a gate
   * quietly disagreeing with its own button again.
   */
  describe('why he cannot go round again', () => {
    it('says nothing at all when he can', () => {
      expect(t.prestigeBlockedReason(topped())).toBeNull();
    });

    it('NAMES THE TRACK when exactly one is short', () => {
      const reason = t.prestigeBlockedReason(topped({ satchel: 9 }));
      expect(reason, 'it does not name the track that is short').toMatch(/Satchel/i);
      expect(reason).toMatch(/10/);
    });

    it('COUNTS THEM when several are short', () => {
      expect(t.prestigeBlockedReason(topped({ satchel: 9, shell: 8 }))).toMatch(/2 tracks/);
    });

    it('SAYS TO BRING HIM HOME rather than blaming the ranks', () => {
      // A maxed turtle mid-quest used to be told to max his tracks.
      const away = topped({ quest: { tier: 'epic', ms: 1, startedAt: null } });
      expect(t.canPrestige(away)).toBe(false);
      expect(t.prestigeBlockedReason(away)).toMatch(/home/i);
    });

    it('says when there is nothing above him', () => {
      expect(t.prestigeBlockedReason(topped({ prestige: t.MAX_PRESTIGE })))
        .toMatch(/ladder/i);
    });
  });

  /**
   * THE THREE PLACES THIS RULE IS WRITTEN DOWN MUST AGREE.
   *
   * That they did not is the whole bug. The gate, the button and the rules page
   * each described prestige, and the one nobody could read was the one doing
   * the enforcing.
   */
  it('IS DESCRIBED THE SAME WAY BY THE RULES PAGE AND THE GATE', () => {
    const rules = fs.readFileSync('src/pages/games/turtle/TurtleRules.jsx', 'utf8');
    const prestigeSection = rules.slice(rules.indexOf('<h3>Prestige</h3>'),
      rules.indexOf('<h3>Finds</h3>'));

    // What the page promises: the four tracks at rank 10, and the tiger
    // explicitly excused. The second half of that sentence is why this test
    // cannot just forbid the word — the page has to SAY the tiger does not
    // count, because players spent a fortnight believing it did.
    expect(prestigeSection, 'the rules page no longer promises rank 10 on the tracks')
      .toMatch(/rank 10/i);
    expect(prestigeSection, 'the rules page no longer says the tiger is not part of it')
      .toMatch(/tiger has nothing to do with it/i);

    // What the gate enforces. This is the half that was lying: it asked for
    // the tiger while every word the player could read said it did not.
    expect(String(t.canPrestige) + String(t.prestigeBlockedReason),
      'the gate asks about the tiger again, and the rules page says it does not')
      .not.toMatch(/hunt|claw|tiger/i);
  });

  it('never lets a legitimate turtle exceed a ceiling the rules enforce', () => {
    const best = topped({ prestige: t.MAX_PRESTIGE });
    expect(t.pendingCoins(best, Date.now() - 30 * 24 * HOUR)).toBeLessThanOrEqual(t.MAX_COLLECT);
    for (const tier of t.QUEST_TIERS) {
      expect(t.questHaul(tier, best), `${tier.id} haul`)
        .toBeLessThanOrEqual(tier.grand ? t.MAX_GRAND_HAUL : t.MAX_QUEST_HAUL);
      expect(t.escapeReward(tier, best, 0), `${tier.id} escape`)
        .toBeLessThanOrEqual(tier.grand ? t.MAX_GRAND_ESCAPE : t.MAX_ESCAPE);
    }
  });

  it('AGREES WITH THE NUMBERS IN firestore.rules, all four of them', () => {
    /**
     * The drift check. These are written as literals in the rules because a
     * rule cannot import anything, so this is the only thing standing between
     * a re-tune here and a maxed player's best payout being silently refused
     * by the server.
     *
     * ── EACH ONE IS LOOKED FOR IN ITS OWN FUNCTION ──────────────────────────
     *
     * It used to search the whole file, and that made it partly decoration.
     * MAX_QUEST_HAUL and MAX_STEAL are the same number and it appears in four
     * places, so putting isValidTurtleQuest's ceiling back to a stale value
     * left the other three occurrences to satisfy `toContain` — sabotaging it
     * failed nothing. Scoped to the function that has to carry it, every one
     * of those sabotages bites.
     *
     * The two GRAND ceilings were not checked here at all, which is how the
     * dearest payout in the game came to have no drift check of its own.
     */
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const body = (fn) => {
      const m = new RegExp(`function ${fn}\\([\\s\\S]*?\\n {4}\\}`).exec(rules);
      expect(m, `${fn} is not in firestore.rules under that name`).toBeTruthy();
      return m[0];
    };
    expect(body('isValidTurtleCollect'), 'collect ceiling')
      .toContain(`dCoins <= ${t.MAX_COLLECT}`);
    expect(body('isValidTurtleQuest'), 'quest haul ceiling')
      .toContain(`dCoins <= ${t.MAX_QUEST_HAUL}`);
    expect(body('isValidTurtleEscape'), 'escape ceiling')
      .toContain(`dCoins <= ${t.MAX_ESCAPE}`);
    expect(body('isValidTurtleGrandQuest'), 'grand haul/escape ceiling')
      .toContain(`dCoins <= ${t.MAX_GRAND_ESCAPE}`);
    expect(body('isValidTurtleBattle'), 'battle ceiling')
      .toContain(`dCoins <= ${t.MAX_STEAL}`);
    // The receipt ceiling is NOT inside a named function — it sits in the
    // `allow create` for a raid receipt — so it stays a file-wide search. That
    // is safe here and not safe above: `'amount', -1) <= ` appears exactly once
    // in the whole ruleset, so there is no second occurrence to mask a stale
    // first one. Asserted rather than assumed, because the day it appears twice
    // is the day this check goes quiet.
    expect((rules.match(/'amount', -1\) <= /g) || []).length,
      'the receipt ceiling is no longer unique — scope this to its block')
      .toBe(1);
    expect(rules, 'receipt ceiling').toContain(`'amount', -1) <= ${t.MAX_STEAL}`);
    expect(body('isTurtlePrestige'), 'prestige cap')
      .toContain(`next <= ${t.MAX_PRESTIGE}`);
  });

  it('keeps the time-scaled collect bound in step with the rate', () => {
    // isValidTurtleCollect also scales by ELAPSED TIME, at coins-per-hour.
    // That number has to be the best hourly rate any turtle can reach, or a
    // fully prestiged player's collections start getting refused.
    const best = t.ratePerHour(topped({ prestige: t.MAX_PRESTIGE }));
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const m = rules.match(/elapsedMs \* (\d+)/);
    expect(m).toBeTruthy();
    expect(Number(m[1])).toBeGreaterThanOrEqual(best);
  });
});

/**
 * ROADS HE HAS TO FIND.
 *
 * The board dealt three offers out of four tiers, so the choice was really
 * "short, or one of two others" — and it was the same choice on day one as on
 * day ninety. There are twenty roads now and eleven of them are not on the
 * board until he turns them up on a trip.
 *
 * WHERE THEIR NUMBERS SIT IS THE LOAD-BEARING PART. Every ordinary haul is
 * under the Great Voyage's and every length is inside the window the security
 * rules already allow, so the board gets wider without a single ceiling moving
 * — and a ceiling that moves has to move in firestore.rules too, for
 * everybody. The same applies to the two grand roads added later: no shorter
 * than the shortest that already existed, because the cooldown is derived from
 * it, and no dearer than the dearest.
 */
describe('finding new roads', () => {
  const known = (roads) => ({ name: 'Shelly', roads, collectedAt: null });

  it('KEEPS THE ONES HE STARTS WITH ON THE BOARD FROM DAY ONE', () => {
    const ids = t.knownTiers(known([])).map(q => q.id);
    expect(ids).toEqual(t.STARTING_TIERS);
    expect(ids).toContain('short');
    expect(ids).toContain('epic');
  });

  it('HIDES THE ONES HE HAS NOT FOUND', () => {
    expect(t.knownTiers(known([])).map(q => q.id)).not.toContain('deep');
    expect(t.knownTiers(known(['deep'])).map(q => q.id)).toContain('deep');
  });

  it('ignores a road this build has never heard of', () => {
    // A document from a newer build must not put a blank on the board.
    const ids = t.knownTiers(known(['atlantis'])).map(q => q.id);
    expect(ids).toEqual(t.STARTING_TIERS);
  });

  it('WIDENS THE BOARD BY ONE PER ROAD, up to a readable maximum', () => {
    expect(t.boardSize(known([]))).toBe(t.BOARD_SIZE);
    expect(t.boardSize(known(['reef']))).toBe(t.BOARD_SIZE + 1);
    expect(t.boardSize(known(['reef', 'trade', 'deep']))).toBe(t.BOARD_SIZE + 3);
    // The cap, reached by finding everything. Counted rather than written as
    // "+3": there were three findable roads when this was written and eleven
    // after the expansion, and the number in the middle of the assertion was
    // the only thing that had to change — which means it was asserting the
    // size of the catalogue, not the behaviour.
    expect(t.boardSize(known(t.FINDABLE_TIERS))).toBe(t.MAX_BOARD_SIZE);
    expect(t.FINDABLE_TIERS.length, 'a cap nothing can reach is not a cap')
      .toBeGreaterThan(t.MAX_BOARD_SIZE - t.BOARD_SIZE);
  });

  it('PUTS THE FOUND ROADS ON THE ACTUAL BOARD', () => {
    const all = t.questBoard({ name: 'Shelly', collectedAt: null, roads: t.FINDABLE_TIERS });
    expect(all.length).toBe(t.MAX_BOARD_SIZE);
    expect(all.map(q => q.id)).toContain('short');
    // Still sorted by length, so the board reads shortest-first as it always did.
    for (let i = 1; i < all.length; i++) {
      expect(all[i].hours).toBeGreaterThanOrEqual(all[i - 1].hours);
    }
  });

  it('never offers a road he has not found', () => {
    const board = t.questBoard({ name: 'Shelly', collectedAt: null, roads: [] });
    for (const q of board) expect(t.FINDABLE_TIERS).not.toContain(q.id);
    expect(board).toHaveLength(t.BOARD_SIZE);
  });

  it('FINDS THEM ONE AT A TIME, AND STOPS WHEN THERE ARE NONE LEFT', () => {
    const epic = t.tierById('epic');
    expect(t.findRoad(epic, { roads: [] }, () => 0)).toBeTruthy();
    expect(t.findRoad(epic, { roads: t.FINDABLE_TIERS }, () => 0)).toBeNull();
  });

  it('never hands back one already known', () => {
    for (let i = 0; i < 200; i++) {
      const found = t.findRoad(t.tierById('epic'), { roads: ['reef'] }, Math.random);
      if (found) expect(found).not.toBe('reef');
    }
  });

  /** How often a Great Voyage turns up a road, given what is already known. */
  const findRate = (roads) => {
    const epic = t.tierById('epic');
    let hits = 0;
    for (let i = 0; i < 4000; i++) {
      if (t.findRoad(epic, { roads }, mulberryish(i))) hits++;
    }
    return hits / 4000;
  };

  it('gets rarer with each one already found', () => {
    // Otherwise the whole map arrives in an afternoon and the discovery is a
    // formality rather than something to chase.
    expect(findRate(['reef'])).toBeLessThan(findRate([]));
  });

  it('STOPS GETTING RARER, or the last road on a long map is unreachable', () => {
    /**
     * The chance is divided by how many roads are already known, and that was a
     * fine shape while there were three to find. With eleven it is not: the
     * eleventh would come up on about 3% of Great Voyages, which is one find
     * per month of daily play — and because the grand roads are gated on the
     * ordinary ones being COMPLETE, that last 3% road is also the wall in front
     * of every road behind it.
     *
     * So the divisor stops growing at FIND_TAPER. Asserted as a FLOOR on the
     * rate rather than as "the divisor is capped", because the divisor is an
     * implementation detail and the thing that matters is whether somebody who
     * has found most of the map can still find the rest of it.
     *
     * Sabotage: take the Math.min back out of findRoad and the near-complete
     * rate collapses to a third of the floor.
     */
    const ordinary = t.FINDABLE_TIERS.filter(id => !t.GRAND_TIERS.includes(id));
    expect(ordinary.length, 'the taper only matters on a long map')
      .toBeGreaterThan(t.FIND_TAPER + 1);

    const atTaper = findRate(ordinary.slice(0, t.FIND_TAPER));
    const nearlyDone = findRate(ordinary.slice(0, ordinary.length - 1));
    expect(nearlyDone, 'the rate kept dropping past the taper')
      .toBeGreaterThanOrEqual(atTaper * 0.9);

    // And a floor in absolute terms too, so "it stopped dropping" cannot be
    // satisfied by it having already dropped to nothing: better than one trip
    // in fifteen, on the road that looks hardest for it.
    expect(nearlyDone, 'the last road on the map is effectively unreachable')
      .toBeGreaterThan(1 / 15);
  });

  it('MOVES NO ORDINARY CEILING, which is why they fit between the old roads', () => {
    // The reason the found hauls and lengths are where they are. If one of them
    // ever became the dearest or the longest ORDINARY road, every ceiling in
    // firestore.rules would have to rise with it — and those are the ceilings a
    // forger reaches every eighty minutes.
    const ordinary = t.QUEST_TIERS.filter(q => !q.grand);
    expect(Math.max(...ordinary.map(q => q.haul))).toBe(t.tierById('epic').haul);
    for (const q of ordinary) {
      expect(q.hours, `${q.id} is longer than a Great Voyage`).toBeLessThanOrEqual(24);
      expect(q.hours, `${q.id} is shorter than a Short Trip`).toBeGreaterThanOrEqual(2);
    }
    for (const q of t.QUEST_TIERS) {
      expect(t.ESCAPE_MULT[q.id], `${q.id} has no escape multiple`).toBeGreaterThan(0);
    }
  });

  it('KEEPS THE GRAND ROADS OFF EVERY EXISTING CEILING', () => {
    // The trade the whole feature rests on. A grand haul is worth six times the
    // dearest ordinary one; if any of these four numbers moved to hold it, the
    // increase would be paid by every account in the game on the FAST clocks.
    //
    // They have moved FOUR TIMES, and never for that reason - every time the
    // prestige ladder grew with the levels already climbed left where they
    // were, so the top multiplier rose and every derived ceiling with it:
    // 2.63x to 2.902x at 50 levels (10.3%), then 2.902x to 3.5x at 500
    // (20.6%), then 3.5x to 15x when the top was raised on purpose (4.29x),
    // and now 15x to 262x when the ladder went to 10,000 rungs (17.5x - far
    // the biggest of the four).
    //
    // THE LAST ONE WAS ASKED FOR WITH THE PRICE NAMED FIRST. The choice was
    // between 10,000 levels sharing the old 15x and 10,000 levels each worth
    // what a rung is worth now; the second was chosen knowing that it is
    // these five numbers it is paid out of. The dearest of them is what a
    // FORGED grand rescue could mint, and it is now 235,800,000 against a
    // casino capped at 1,000,000 a day.
    //
    // The literals are restated rather than derived on purpose - deriving
    // them here would make this test agree with any change automatically, and
    // agreeing automatically is precisely what it exists not to do. Anybody
    // moving these should be able to say which ladder change paid for it.
    expect(t.MAX_QUEST_HAUL).toBe(19650000);
    expect(t.MAX_ESCAPE).toBe(117900000);
    expect(t.MAX_STEAL).toBe(19650000);
    expect(t.MAX_COLLECT).toBe(7860000);
    expect(t.MAX_GRAND_ESCAPE).toBe(235800000);
  });

  it('THE QUEST-END LIFETIME CEILING HOLDS A GRAND RESCUE', () => {
    // "Ur turtle game glitched it let me rescue him then said the attempt was
    // used up." The user-document half of a grand rescue was allowed up to
    // MAX_GRAND_ESCAPE, but isTurtleQuestEnd held the TURTLE-document half of
    // the same batch to the ORDINARY escape ceiling (1,305,900 then) - the grand
    // roads were added without raising it. A Fortune-10 Leviathan rescue at
    // prestige 4 (1,440,000) failed the batch, and because the attempt is
    // spent before the locks are picked, the screen fell back to "already
    // spent". Coins lost, attempt gone, nothing in the error log.
    //
    // Pinned from the rule's own text, so the two files cannot drift apart
    // again: the number after isLifetimeStep in isTurtleQuestEnd must be the
    // grand ceiling. Sabotage: put the ordinary escape ceiling back and this
    // fails.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const from = rules.indexOf('function isTurtleQuestEnd()');
    expect(from, 'isTurtleQuestEnd is not in firestore.rules').toBeGreaterThan(-1);
    const body = rules.slice(from, rules.indexOf('\n    }', from));
    const step = /isLifetimeStep\((\d+)\)/.exec(body);
    expect(step, 'no isLifetimeStep in isTurtleQuestEnd').toBeTruthy();
    expect(Number(step[1])).toBe(t.MAX_GRAND_ESCAPE);
    expect(t.MAX_GRAND_ESCAPE).toBeGreaterThan(t.MAX_ESCAPE);
  });

  it('BOUNDS THE GRAND CLAIM BY THE SHORTEST GRAND ROAD', () => {
    // The cooldown IS the security here, so it has to be the shortest a grand
    // road can legitimately take — no less, or an honest maxed turtle is
    // refused; no more, or a forger gets a second helping.
    const shortest = Math.min(...t.QUEST_TIERS.filter(q => q.grand).map(q => q.hours));
    const fastestMs = t.questDuration(
      t.QUEST_TIERS.find(q => q.grand && q.hours === shortest),
      { shell: 10, speed: 10, fortune: 10, satchel: 10 });
    // At or just under, never over: a cooldown longer than the road refuses an
    // honest maxed turtle, and one much shorter hands a forger a free second
    // helping. The floor in GRAND_COOLDOWN_S leaves at most a second of slack,
    // and it leans the safe way.
    expect(t.GRAND_COOLDOWN_S * 1000).toBeLessThanOrEqual(fastestMs);
    expect(t.GRAND_COOLDOWN_S * 1000).toBeGreaterThanOrEqual(fastestMs - 1000);

    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const body = /function isValidTurtleGrandQuest\([\s\S]*?\n {4}\}/.exec(rules)[0];
    expect(body, 'the rules cooldown drifted from the shortest grand road')
      .toContain(`duration.value(${t.GRAND_COOLDOWN_S}, 's')`);
    expect(body, 'the rules ceiling drifted from the grand escape')
      .toContain(`dCoins <= ${t.MAX_GRAND_ESCAPE}`);
  });

  it('CANNOT BE RUSHED BY THE WHEEL — the cooldown depends on it', () => {
    // Twelve hours off a 36-hour road halves the clock the rules lean on, which
    // doubles what a forged claim of the largest ceiling in the game is worth.
    for (const q of t.QUEST_TIERS.filter(x => x.grand)) {
      expect(spin.NO_WHEEL_TIERS, `${q.id} can still be rushed`).toContain(q.id);
      expect(spin.canSpin({ quest: { tier: q.id, startedAt: { toMillis: () => 0 }, ms: 1 } }))
        .toBe(false);
    }
    // The duplicated list cannot rot: turtleSpin cannot import turtle.js
    // without a cycle, so this is what holds the two equal.
    expect([...spin.NO_WHEEL_TIERS].sort()).toEqual([...t.GRAND_TIERS].sort());
  });

  it('SENDS NOBODY OUT TO MEET HIM ON A GRAND ROAD', () => {
    // No battles out there, which is what keeps MAX_STEAL where it is — and
    // avoids a robbery where the loser drops a million and the thief is capped
    // at a fifth of it.
    for (const q of t.QUEST_TIERS.filter(x => x.grand)) {
      expect(t.encounterChance(q), `${q.id} still meets other turtles`).toBe(0);
    }
    for (const q of t.QUEST_TIERS.filter(x => !x.grand)) {
      expect(t.encounterChance(q), `${q.id} stopped meeting anybody`).toBeGreaterThan(0);
    }
  });

  it('IS FOUND LAST, after every ordinary road is already known', () => {
    // A three-day road turning up for a new player is a quest they cannot
    // survive and cannot cancel, and it reads as the game breaking.
    const someOrdinaryLeft = { roads: ['reef'] };
    for (let i = 0; i < 3000; i++) {
      const found = t.findRoad(t.tierById('epic'), someOrdinaryLeft, mulberryish(i));
      if (found) expect(t.GRAND_TIERS, 'a grand road arrived too early').not.toContain(found);
    }
    // And once they are all known, the grand ones do turn up.
    const allOrdinary = { roads: t.FINDABLE_TIERS.filter(id => !t.GRAND_TIERS.includes(id)) };
    let sawGrand = false;
    for (let i = 0; i < 3000; i++) {
      const found = t.findRoad(t.tierById('epic'), allOrdinary, mulberryish(i));
      if (found && t.GRAND_TIERS.includes(found)) sawGrand = true;
    }
    expect(sawGrand, 'the grand roads can never be found at all').toBe(true);
  });

  it('THE RULES KNOW EVERY ROAD, AND KNOW IT IN ONE PLACE', () => {
    /**
     * ── WHAT THIS REPLACED, BECAUSE IT IS THE WHOLE POINT OF THE CASE ───────
     *
     * The old version asserted that firestore.rules CONTAINED the string
     * `'reef'` somewhere. It did — in the quest-start clause. It was missing
     * from the battle-receipt clause, which carried a hand-written list of its
     * own that still read ['short','day','long','epic'] three roads later, so
     * every robbery on the Reef Run, the Trade Winds and the Deep was refused
     * by the server.
     *
     * And a refused receipt MINTS COINS. The spoils land on the winner's own
     * document under their own ceiling; the receipt is the thing that bills the
     * loser (`unsettledFor` is what his "what do I owe" query matches); and
     * recordBattle swallows a refusal on purpose, so that a failed receipt
     * cannot cost a winner a haul they earned. Winner paid, loser never
     * charged, on three of the seven roads a battle can happen on.
     *
     * So "the id appears in the file" is not the assertion. The assertion is
     * that there is ONE list, that it matches the catalogue exactly, and that
     * both clauses go through it — because a second list is how this happened.
     */
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const body = /function turtleRoads\(\)[\s\S]*?\n {4}\}/.exec(rules);
    expect(body, 'firestore.rules has no turtleRoads() list').toBeTruthy();
    const ids = [...body[0].matchAll(/'([a-z]+)'/g)].map(m => m[1]);
    expect(ids, 'the rules list and QUEST_TIERS have drifted apart')
      .toEqual(t.QUEST_TIERS.map(q => q.id));

    // Both clauses call it, and NEITHER carries a list of road ids of its own.
    // The second half is what a `toContain` check can never do: a clause that
    // calls turtleRoads() AND keeps its old literal beside it would read as
    // fixed while still refusing whatever the literal left out.
    for (const fn of ['isTurtleQuestStart', 'battles']) {
      const from = rules.indexOf(fn === 'battles' ? 'match /battles/' : `function ${fn}(`);
      expect(from, `${fn} is not in firestore.rules`).toBeGreaterThan(-1);
      const clause = rules.slice(from, rules.indexOf('\n    }', from));
      expect(clause, `${fn} does not use the shared road list`)
        .toContain("'') in turtleRoads()");
      for (const q of t.QUEST_TIERS) {
        expect(clause, `${fn} still carries '${q.id}' as a literal of its own`)
          .not.toContain(`'${q.id}'`);
      }
    }
  });
});

/** A deterministic-ish stream, so the rarity comparison is stable. */
function mulberryish(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
