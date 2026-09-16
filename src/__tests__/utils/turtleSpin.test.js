/**
 * turtleSpin.test.js — the daily wheel, and the clamp that stops it breaking
 * every clock in the game.
 *
 * The wheel is safe by construction: it shortens one quest already in
 * progress, once a day, off a server stamp, and it never touches what the
 * quest pays. So most of what is checked here is not security — it is the
 * arithmetic that has to hold for the rest of the game to keep working.
 *
 * The one that matters is the CLAMP. A twelve-hour prize on a two-hour trip
 * drives the quest's length negative if nothing stops it, and every timer,
 * progress bar and pro-rata satchel value in the game reads off that number.
 * A negative quest length is a quest that finished before it started.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import * as s from '../../utils/turtle/turtleSpin';

// ONE CLOCK FOR THE WHOLE FILE. `at` freezes each fixture at construction,
// but rushMs and rushedQuestMs read Date.now() at the CALL, and a
// millisecond between building the fixture and asking about it failed
// "LEAVES THE TRIP DUE" on CI at 86040001 against 86040000 - the same
// timing failure the note on `at` describes, one step further along. Fake
// timers hold Date.now() still until something advances them, and nothing
// here does.
beforeAll(() => vi.useFakeTimers());
afterAll(() => vi.useRealTimers());

const HOUR = 3600000;
/**
 * A Firestore-ish timestamp `ago` milliseconds in the past.
 *
 * THE INSTANT IS FROZEN WHEN THE FIXTURE IS BUILT, not re-read on every call.
 * This used to be `toMillis: () => Date.now() - ago`, so a fixture describing
 * "two hours left" meant two hours before WHENEVER IT WAS ASKED — and a test
 * that calls rushMs twice (once for the message, once for the value) reads the
 * clock twice. If a millisecond ticked between them the second answer was
 * 7200001 against an expected 7200000, at random, on whichever machine was
 * slow that second.
 */
const at = (ago) => {
  const ms = Date.now() - ago;
  return { toMillis: () => ms };
};

const out = (over = {}) => ({
  name: 'Shelly', fortune: 1, speed: 1, shell: 1, satchel: 1,
  quest: { tier: 'epic', ms: 24 * HOUR, startedAt: at(2 * HOUR) }, ...over,
});

describe('the wheel itself', () => {
  it('always lands on a real prize', () => {
    for (let i = 0; i <= 100; i++) {
      const got = s.spinWheel(() => i / 100);
      expect(s.SPIN_PRIZES.map(p => p.hours)).toContain(got.hours);
      expect(got.index).toBeGreaterThanOrEqual(0);
      expect(got.index).toBeLessThan(s.SPIN_PRIZES.length);
    }
  });

  it('lands on the segment it says it landed on', () => {
    // The index is what the animation spins to. If it disagreed with the
    // prize, the wheel would stop on 12 and the game would hand over 1.
    for (let i = 0; i <= 100; i++) {
      const got = s.spinWheel(() => i / 100);
      expect(s.SPIN_PRIZES[got.index].hours).toBe(got.hours);
    }
  });

  it('favours the small prizes, so the big one is worth telling somebody about', () => {
    const counts = {};
    for (let i = 0; i < 20000; i++) {
      const h = s.spinWheel().hours;
      counts[h] = (counts[h] || 0) + 1;
    }
    expect(counts[1]).toBeGreaterThan(counts[12] * 5);
    expect(counts[12] / 20000).toBeLessThan(0.06);
    expect(counts[12] / 20000).toBeGreaterThan(0.01);
  });

  it('HOLDS ITS AVERAGE, which is what decides the feature is balanced', () => {
    // About three hours a day. For a maxed prestiged turtle that is roughly
    // 17,000 coins of value against 100,000+ a day of income — a daily hook,
    // not a second income. Easy to move by accident while tuning weights.
    expect(s.SPIN_EXPECTED_HOURS).toBeGreaterThan(2.5);
    expect(s.SPIN_EXPECTED_HOURS).toBeLessThan(4);

    let total = 0;
    for (let i = 0; i < 20000; i++) total += s.spinWheel().hours;
    expect(total / 20000).toBeCloseTo(s.SPIN_EXPECTED_HOURS, 0);
  });

  it('agrees with the ceiling firestore.rules enforces', () => {
    // The rules allow ms to drop by at most 43,200,000. If the top prize grew
    // past that, the best result on the wheel would be the one the server
    // refuses — the jackpot would be the broken one.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    expect(rules).toContain(`- ${s.MAX_SPIN_MS}`);
    expect(s.MAX_SPIN_MS).toBe(12 * HOUR);
  });
});

describe('when it can be spun', () => {
  it('can be spun on a trip in progress', () => {
    expect(s.canSpin(out())).toBe(true);
    expect(s.spinBlockedReason(out())).toBeNull();
  });

  it('SAYS WHY, every time it cannot', () => {
    // Greyed out with no explanation is the most annoying thing a daily
    // reward can do, and there are four separate ways to be ineligible.
    expect(s.spinBlockedReason(null)).toMatch(/turtle/i);
    expect(s.spinBlockedReason(out({ quest: null }))).toMatch(/send him out/i);
    expect(s.spinBlockedReason(out({
      quest: { tier: 'epic', ms: 24 * HOUR, startedAt: at(2 * HOUR), captured: true },
    }))).toMatch(/net/i);
    expect(s.spinBlockedReason(out({ rushedAt: at(HOUR) }))).toMatch(/already spun/i);
    expect(s.spinBlockedReason(out({
      quest: { tier: 'short', ms: 2 * HOUR, startedAt: at(5 * HOUR) },
    }))).toMatch(/already home/i);
  });

  it('comes back a day later, not a moment sooner', () => {
    expect(s.canSpin(out({ rushedAt: at(23.9 * HOUR) }))).toBe(false);
    expect(s.canSpin(out({ rushedAt: at(24.1 * HOUR) }))).toBe(true);
  });

  it('counts down to the next one', () => {
    const left = s.msUntilSpin(out({ rushedAt: at(20 * HOUR) }));
    expect(left).toBeGreaterThan(3.9 * HOUR);
    expect(left).toBeLessThan(4.1 * HOUR);
    expect(s.msUntilSpin(out())).toBe(0);
  });
});

describe('what a prize is worth on a given trip', () => {
  it('takes the hours off', () => {
    const him = out();                                  // 24h quest, 2h in
    expect(s.rushedQuestMs(him, 6)).toBe(24 * HOUR - 6 * HOUR);
  });

  it('CLAMPS TO THE TIME ACTUALLY LEFT, and never goes negative', () => {
    // The one that matters. Twelve hours off a two-hour trip with one hour to
    // run must finish it, not drive the quest length below zero — every timer
    // and progress bar in the game reads off that number.
    const nearlyHome = out({ quest: { tier: 'short', ms: 2 * HOUR, startedAt: at(1.5 * HOUR) } });
    expect(s.rushedQuestMs(nearlyHome, 12)).toBeGreaterThanOrEqual(0);
    // Half an hour left, so the quest becomes 1.5h long and is due now.
    expect(s.rushedQuestMs(nearlyHome, 12)).toBeCloseTo(1.5 * HOUR, -3);
  });

  it('never lengthens a quest, whatever it is handed', () => {
    for (const prize of [0, 1, 12, 999]) {
      expect(s.rushedQuestMs(out(), prize)).toBeLessThanOrEqual(24 * HOUR);
    }
  });

  it('does nothing at all before the server stamp lands', () => {
    // The one-second window after starting a quest. Reading the missing stamp
    // as zero would make the prize appear to skip the whole quest.
    const inFlight = out({ quest: { tier: 'epic', ms: 24 * HOUR, startedAt: null } });
    expect(s.rushedQuestMs(inFlight, 12)).toBe(24 * HOUR);
  });

  it('never asks for a step the rules would refuse', () => {
    // The rules cap the drop at MAX_SPIN_MS. If the client ever computed a
    // bigger one, the spin would fail for the player who won the jackpot.
    for (const p of s.SPIN_PRIZES) {
      const before = 24 * HOUR;
      const after = s.rushedQuestMs(out(), p.hours);
      expect(before - after).toBeLessThanOrEqual(s.MAX_SPIN_MS);
    }
  });
});

/**
 * WHAT THE WHEEL TAKES OFF, versus what it says it took off.
 *
 * REPORTED: "6 hours off the trip but it didn't take any time off." The guess
 * that came with it was that the prize was ignored for being larger than the
 * time left. It is not — rushMs clamps to whatever remains and takes ALL of it,
 * which is the right thing and is tested below.
 *
 * What was actually wrong is quieter and is the reason the report reads the way
 * it does: the panel announced the WHEEL's number and nothing else. A six-hour
 * prize on a trip with two hours left correctly takes two hours and finishes
 * the trip — and a player who reads "6 hours off his trip" and then looks at
 * the clock has been told something that did not happen.
 *
 * So the pair that matters is (prize announced, time actually removed), and the
 * screen has to be able to tell them apart. See the reward line in DailyWheel.
 */
describe('a prize larger than the trip has left', () => {
  const HOURS = (h) => h * HOUR;
  /** A turtle `left` from home on a 24-hour road. */
  const nearlyHome = (left) => out({
    quest: { tier: 'epic', startedAt: at(24 * HOUR - left), ms: 24 * HOUR },
  });

  it('TAKES EVERYTHING THAT IS LEFT, rather than ignoring the prize', () => {
    // The guess in the report, refuted. If this ever became true the wheel
    // would silently do nothing on exactly the trips a player most wants it on.
    const t = nearlyHome(HOURS(2));
    // CALLED ONCE. rushMs reads the clock, so two calls are two different
    // instants: this asserted 7200000 against a second reading taken a
    // millisecond later and failed at 7199999, on nothing but timing. The
    // fixture is already frozen at construction (see `at`) — this was the other
    // half of the same lesson.
    const rushed = s.rushMs(t, 6);
    expect(rushed, 'the prize was ignored for being too big').toBeGreaterThan(0);
    expect(rushed).toBe(HOURS(2));
  });

  it('LEAVES THE TRIP DUE, never negative', () => {
    // A negative length is a quest that ended before it started, and every
    // clock in the game reads off that number.
    for (const left of [HOURS(0.1), HOURS(2), HOURS(5.9)]) {
      const t = nearlyHome(left);
      const next = s.rushedQuestMs(t, 6);
      expect(next).toBeGreaterThanOrEqual(0);
      expect(next, 'the trip is not actually finished').toBe(24 * HOUR - left);
    }
  });

  it('NEVER TAKES MORE THAN THE PRIZE on a long trip', () => {
    // The other side. A twelve-hour prize must not finish a twenty-four hour
    // road just because the clamp exists.
    const t = nearlyHome(HOURS(20));
    expect(s.rushMs(t, 6)).toBe(HOURS(6));
    expect(s.rushedQuestMs(t, 6)).toBe(24 * HOUR - HOURS(6));
  });

  it('IS DISTINGUISHABLE FROM A FULL PRIZE, which is what the screen needs', () => {
    // The screen decides its wording by comparing what came off against the
    // prize. If those were ever equal in the clamped case there would be no way
    // to tell a player the truth.
    const clamped = nearlyHome(HOURS(2));
    expect(s.rushMs(clamped, 6)).toBeLessThan(HOURS(6));
    const full = nearlyHome(HOURS(20));
    expect(s.rushMs(full, 6)).toBe(HOURS(6));
  });

  it('never asks for a drop the rules would refuse, at any remaining time', () => {
    // The clamp interacts with the rules' twelve-hour ceiling, and the case
    // that matters is the biggest prize on the longest road.
    for (const left of [HOURS(0.5), HOURS(6), HOURS(13), HOURS(23)]) {
      for (const p of s.SPIN_PRIZES) {
        const t = nearlyHome(left);
        const drop = (t.quest.ms) - s.rushedQuestMs(t, p.hours);
        expect(drop, `${p.hours}h with ${left / HOUR}h left`).toBeLessThanOrEqual(s.MAX_SPIN_MS);
        expect(drop).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

/**
 * WHEN THE PANEL IS ON SCREEN AT ALL.
 *
 * The rule is now the simple one — it is there exactly when the wheel can be
 * spun — and the interesting tests are the ones that hold it to that, because
 * the previous version kept the panel up for three blocked states on the
 * argument that the player was about to unblock them. They were not: in all
 * three the spin could not be spent on that quest whatever the player did next,
 * so the panel was a wheel that would never turn, taking up most of a phone
 * screen. See spinPanelVisible for the case-by-case.
 */
describe('whether the wheel is worth showing', () => {
  it('SHOWS IT ON A TRIP THAT HAS NOT BEEN SPUN', () => {
    expect(s.spinPanelVisible(out())).toBe(true);
  });

  it('HIDES IT WITH NO TRIP RUNNING — there is nothing to take hours off', () => {
    expect(s.spinPanelVisible(out({ quest: null }))).toBe(false);
    expect(s.spinPanelVisible({ name: 'Shelly' })).toBe(false);
    expect(s.spinPanelVisible(null)).toBe(false);
  });

  it('HIDES IT ONCE IT HAS BEEN SPUN TODAY', () => {
    expect(s.spinPanelVisible(out({ rushedAt: at(HOUR) }))).toBe(false);
    expect(s.spinPanelVisible(out({ rushedAt: at(23 * HOUR) }))).toBe(false);
  });

  it('brings it back when the day is up', () => {
    // The other side of the boundary. Without it, a cooldown read the wrong way
    // round would hide the wheel for ever and this file would not notice.
    expect(s.spinPanelVisible(out({ rushedAt: at(s.SPIN_COOLDOWN_MS + 1000) }))).toBe(true);
  });

  it('HIDES IT ON A GRAND ROAD, where it never applied at all', () => {
    // The worst of the three, and the one nothing tested. A grand road runs for
    // up to three days, and the wheel does not reach any of them — so this was
    // a wheel that could not be turned sitting on the screen for the whole trip.
    for (const tier of s.NO_WHEEL_TIERS) {
      const t = out({ quest: { tier, ms: 36 * HOUR, startedAt: at(HOUR) } });
      expect(s.spinPanelVisible(t), `${tier} still shows the wheel`).toBe(false);
    }
  });

  it('HIDES IT WHILE HE IS IN THE NET — getting him out ends the trip', () => {
    // This one kept the panel on the argument that the player was about to act.
    // They are: they play the lockpick. But resolveEscape clears the quest
    // whichever way it goes, so there is no trip left to take hours off, and
    // the spin was never spendable here.
    const captured = out({ quest: { tier: 'epic', ms: 24 * HOUR, startedAt: at(2 * HOUR), captured: true } });
    expect(s.spinPanelVisible(captured)).toBe(false);
  });

  it('HIDES IT ONCE HE IS HOME — collecting ends the trip too', () => {
    const home = out({ quest: { tier: 'short', ms: HOUR, startedAt: at(5 * HOUR) } });
    expect(s.spinPanelVisible(home)).toBe(false);
  });

  it('IS NEVER ON SCREEN IN ANY STATE THAT BLOCKS THE SPIN', () => {
    // The property, rather than the five cases one at a time — a sixth reason
    // added to spinBlockedReason later has to be hidden too, and whoever adds
    // it should not have to remember to come back here.
    const blocked = [
      null,
      { name: 'Shelly' },
      out({ quest: null }),
      out({ rushedAt: at(HOUR) }),
      out({ quest: { tier: 'leviathan', ms: 72 * HOUR, startedAt: at(HOUR) } }),
      out({ quest: { tier: 'epic', ms: 24 * HOUR, startedAt: at(2 * HOUR), captured: true } }),
      out({ quest: { tier: 'short', ms: HOUR, startedAt: at(5 * HOUR) } }),
    ];
    for (const t of blocked) {
      expect(s.spinBlockedReason(t), 'this fixture is not actually blocked').not.toBeNull();
      expect(s.spinPanelVisible(t), `shown while blocked: ${s.spinBlockedReason(t)}`).toBe(false);
    }
  });
});
