/**
 * economy.test.js — every coin faucet, and the rule that has to agree with it.
 *
 * WHY THIS FILE EXISTS
 *
 * Coin payouts live in the client, but the amount is pinned server-side: most
 * of these rules check `dCoins ==` or `dCoins <=` an exact number. Raise a
 * payout in JavaScript alone and nothing throws, nothing logs, no test fails —
 * the write is simply denied, and the player finishes the round, sees the
 * celebration, and isn't paid. That is the single worst failure mode in the
 * app, because it looks like nothing happened at all.
 *
 * So each faucet is checked twice: the client number is what we meant, and
 * firestore.rules carries the same number.
 *
 * WHAT THE SHAPE OF THE ECONOMY IS
 *
 * Two kinds of faucet, and they are bounded in completely different ways:
 *
 *   ONCE-PER-PERIOD — placements and the daily bonus. A watermark or a date
 *     means the period can be paid exactly once, ever, so the amount can be
 *     as large as the design wants. This is where the real money is, and
 *     deliberately: beating everyone should be the best earning in the game.
 *
 *   RATE-LIMITED — hole coins, round coins, win coins. Repeatable, so the
 *     bound is an amount per unit of unforgeable server time. Raising one of
 *     these raises what a script could pull per hour by the same multiple,
 *     which is why they're scaled far less aggressively than placements.
 *
 * The tests below assert that split holds, so a future "just bump the numbers"
 * can't quietly turn a rate-limited faucet into an open tap.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { PLACEMENT_COINS, WEEKLY_PLACEMENT_COINS } from '../../utils/golf/dailyGolf';
import { AI_WIN_COINS, HUMAN_WIN_COINS } from '../../utils/winStreak';
import { DAILY_BONUS_CAP, bonusForStreak } from '../../utils/economy/coins';
import { coinsForDiff, MAX_HOLE_COINS } from '../../pages/games/dailyGolf/utils/scoring';
import { ROUND_COIN_CAP, FUN_DAILY_COIN_CAP } from '../../pages/games/wordHunt/utils/gameLogic';

const rules = fs.readFileSync('firestore.rules', 'utf8');

/** The `[win, second, third]` payout array a placement clause is wired with. */
function rulePayouts(throughField) {
  const m = rules.match(new RegExp(`'${throughField}', \\[(\\d+), (\\d+), (\\d+)\\]`));
  expect(m, `no placement clause for ${throughField}`).toBeTruthy();
  return m.slice(1, 4).map(Number);
}

describe('placement payouts match the rules', () => {
  // Unfarmable by construction — the watermark must strictly advance, so a
  // period pays once and only once however many times the write is retried.
  const daily = ['golfPlacementsThrough', 'racerPlacementsThrough', 'wordHuntPlacementsThrough'];

  it('pays the same for every daily leaderboard', () => {
    // Four games, one prize table. A game quietly paying less than the others
    // would push everyone onto whichever one paid most.
    for (const field of daily) {
      expect(rulePayouts(field), field)
        .toEqual([PLACEMENT_COINS[1], PLACEMENT_COINS[2], PLACEMENT_COINS[3]]);
    }
  });

  it('pays the week more than a day, since it is a longer competition', () => {
    expect(rulePayouts('weeklyGolfPlacementsThrough'))
      .toEqual([WEEKLY_PLACEMENT_COINS[1], WEEKLY_PLACEMENT_COINS[2], WEEKLY_PLACEMENT_COINS[3]]);
    expect(WEEKLY_PLACEMENT_COINS[1]).toBeGreaterThan(PLACEMENT_COINS[1]);
    expect(WEEKLY_PLACEMENT_COINS[3]).toBeGreaterThan(PLACEMENT_COINS[3]);
  });

  it('ranks first over second over third, on both boards', () => {
    for (const table of [PLACEMENT_COINS, WEEKLY_PLACEMENT_COINS]) {
      expect(table[1]).toBeGreaterThan(table[2]);
      expect(table[2]).toBeGreaterThan(table[3]);
      expect(table[3]).toBeGreaterThan(0);
    }
  });
});

describe('win payouts match the rules', () => {
  it('credits exactly the two amounts the rule allows', () => {
    const fn = rules.slice(rules.indexOf('function isValidStreakUpdate'));
    const m = fn.match(/dCoins == (\d+) \|\| dCoins == (\d+)/);
    expect(m, 'isValidStreakUpdate no longer pins the win payouts').toBeTruthy();
    expect(m.slice(1, 3).map(Number).sort((a, b) => a - b))
      .toEqual([AI_WIN_COINS, HUMAN_WIN_COINS].sort((a, b) => a - b));
  });

  it('is worth more to beat a person than a bot', () => {
    expect(HUMAN_WIN_COINS).toBeGreaterThan(AI_WIN_COINS);
  });
});

describe('the rate-limited faucets stay rate-limited', () => {
  // Each of these can be called again and again, so its real bound is
  // payout-per-cooldown. These assertions are about the ceiling on someone
  // calling the write in a loop, not about what a player earns.
  const perHour = (payout, cooldownSeconds) => (payout * 3600) / cooldownSeconds;

  const faucet = (name, endMarker) => {
    const fn = rules.slice(rules.indexOf(`function ${name}`), rules.indexOf(endMarker));
    expect(fn, `${name} missing from firestore.rules`).toBeTruthy();
    const cap = Number(fn.match(/dCoins <= (\d+)/)[1]);
    const cooldown = Number(fn.match(/duration\.value\((\d+), 's'\)/)[1]);
    return { cap, cooldown };
  };

  it('bounds golf hole coins by both an amount and a cooldown', () => {
    // The rate half of the award: the daily total sits beside it now.
    const { cap, cooldown } = faucet('isValidGolfHoleRate', '// Loot boxes');
    expect(cap).toBe(MAX_HOLE_COINS);
    expect(cap).toBe(coinsForDiff(-3));
    expect(cooldown).toBeGreaterThanOrEqual(4);
    expect(perHour(cap, cooldown)).toBeLessThan(200_000);
  });

  it('bounds Word Hunt round coins by an amount, and each board by what it can be', () => {
    // The two boards share a validator but not a cooldown, because they are
    // not equally protected, and this is the test that keeps that honest.
    const fn = rules.slice(rules.indexOf('function isValidWordHuntRoundAward'),
      rules.indexOf('// Play for Fun'));
    expect(Number(fn.match(/dCoins <= (\d+)/)[1])).toBe(ROUND_COIN_CAP);
    // The gap is a parameter now, so it is read from the call sites.
    const gapAt = (marker) => {
      const line = rules.slice(rules.indexOf(marker));
      return Number(line.match(/isValidWordHuntRoundAward\(before, after, (\d+)\)/)[1]);
    };

    // THE DAILY BOARD keeps the slow gap AND, since the sweep, a total of one
    // round's worth a day (isValidWordHuntDailyAward).
    const dailyGap = gapAt('function isValidWordHuntDailyAward');
    expect(perHour(ROUND_COIN_CAP, dailyGap)).toBeLessThan(200_000);

    // PLAY FOR FUN is bounded by a running daily total instead, so its rate
    // doesn't have to carry the weight — which is exactly why it can afford
    // a short gap, and why quitting and replaying now pays.
    const funGap = gapAt('function isValidWordHuntFunAward');
    expect(funGap).toBeGreaterThan(0);
    expect(funGap).toBeLessThan(dailyGap);
    const funDailyCap = Number(rules.slice(rules.indexOf('function isValidWordHuntFunAward'))
      .match(/dailyTotalOk\(before, after, 'whFunLastAwardAt', 'whFunEarnedToday', (\d+)\)/)[1]);
    expect(funDailyCap).toBe(5000);
    // And the daily board's own total is exactly one round's worth.
    const dailyCap = Number(rules.slice(rules.indexOf('function isValidWordHuntDailyAward'))
      .match(/dailyTotalOk\(before, after, 'whFunLastAwardAt', 'whEarnedToday', (\d+)\)/)[1]);
    expect(dailyCap).toBe(ROUND_COIN_CAP);
  });

  it('stamps every one of them with server time, never a client clock', () => {
    // A client-chosen timestamp makes the cooldown decorative — it can just
    // be set to whatever gets the write through.
    // isValidLootBoxShape rather than isValidLootBoxOpen: the open clause was
    // split in two when the paid and free boxes were given opposite coin
    // bounds, and the cooldown went with the SHAPE half — which is the half
    // both kinds of open still go through.
    for (const name of ['isValidGolfHoleRate', 'isValidWordHuntRoundAward',
      'isValidStreakUpdate', 'isValidLootBoxShape']) {
      const fn = rules.slice(rules.indexOf(`function ${name}`));
      expect(fn.slice(0, 900), `${name} is not pinned to request.time`)
        .toContain('request.time ==');
    }
  });
});

describe('the daily bonus is the biggest single faucet, and it is capped', () => {
  it('cannot be climbed faster than one rung per day', () => {
    // The whole safety of a 25,000/day payout is that the streak can only
    // move by one per claim, and a claim needs the date to advance — TO THE
    // SERVER'S OWN DAY. This used to pin `before != after`, which is the
    // hole the security sweep walked through: the client chooses the string,
    // so "different" was six claims a second. The pin is now the rule's
    // Central day, later than the last one. The behaviour itself is proved
    // against the emulator by the [sweep] cases in firestoreRules.test.js.
    const fn = rules.slice(rules.indexOf('function isValidBonusClaim'));
    expect(fn.slice(0, 900)).toContain('newStreak == 1 || newStreak == prevStreak + 1');
    expect(fn.slice(0, 900)).toContain('day == centralDayStr(request.time)');
    expect(fn.slice(0, 900)).toContain('day > prevDay');
    expect(fn.slice(0, 900), 'the "merely different" check is back')
      .not.toContain("before.get('lastBonusDate', '') != after.get('lastBonusDate', '')");
  });

  it('tops out where the client says it does', () => {
    const table = rules
      .match(/function dailyBonusFor\(streak\)\s*\{\s*return \[([^\]]+)\]/)[1]
      .split(',').map(n => Number(n.trim()));
    expect(Math.max(...table)).toBe(DAILY_BONUS_CAP);
    expect(bonusForStreak(1000)).toBe(DAILY_BONUS_CAP);
  });
});

describe('the shape of a day', () => {
  // Not a balance assertion so much as a tripwire: these are the numbers the
  // economy was tuned around, and a change that quietly breaks the ordering
  // between them is worth stopping to look at.
  const bestRound = coinsForDiff(-1) * 6;          // six birdies, a great golf round

  it('makes placing worth more than turning up', () => {
    expect(PLACEMENT_COINS[3]).toBeGreaterThan(bestRound);
    expect(PLACEMENT_COINS[1]).toBeGreaterThan(FUN_DAILY_COIN_CAP / 2);
  });

  it('makes a day of playing worth roughly a day of showing up', () => {
    // If logging in dwarfs playing, nobody plays; if playing dwarfs logging
    // in, the streak stops being a reason to come back. Both are within a
    // small multiple of each other by design.
    const playedWell = PLACEMENT_COINS[1] * 3 + FUN_DAILY_COIN_CAP + bestRound;
    expect(playedWell).toBeGreaterThan(DAILY_BONUS_CAP / 2);
    expect(playedWell).toBeLessThan(DAILY_BONUS_CAP * 4);
  });
});
