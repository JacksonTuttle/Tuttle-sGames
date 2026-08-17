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
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import * as s from '../../utils/turtleSpin';

const HOUR = 3600000;
const at = (ago) => ({ toMillis: () => Date.now() - ago });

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
 * WHEN THE PANEL IS ON SCREEN AT ALL.
 *
 * A separate question from whether the wheel can be SPUN, and the two must not
 * be collapsed into one. Of the four ways to be blocked, two are things the
 * player is about to fix with a live spin still waiting — those keep the panel
 * and say why. The other two are a reward with nothing to apply to and a
 * reward already taken; neither is worth a panel.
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

  it('KEEPS IT FOR THE TWO STATES THE PLAYER CAN ACT ON', () => {
    // A captured turtle wants getting out of the net and a finished quest wants
    // collecting. Both still hold an unspent wheel, so hiding it would take
    // away a reward rather than tidy the screen — these are exactly the cases
    // the "always say why" argument was written for.
    const captured = out({ quest: { tier: 'epic', ms: 24 * HOUR, startedAt: at(2 * HOUR), captured: true } });
    expect(s.spinPanelVisible(captured)).toBe(true);
    expect(s.spinBlockedReason(captured)).toMatch(/net/);

    const home = out({ quest: { tier: 'short', ms: HOUR, startedAt: at(5 * HOUR) } });
    expect(s.spinPanelVisible(home)).toBe(true);
    expect(s.spinBlockedReason(home)).toMatch(/already home/);
  });

  it('IS NEVER SHOWN WHERE THE COOLDOWN IS THE REASON', () => {
    // The button used to say "Not today" for every blocked state. That sentence
    // means the cooldown — and the cooldown is now the one state this panel is
    // never seen in, so any copy leaning on it would be wrong every time it
    // could be read.
    for (const t of [
      out({ rushedAt: at(HOUR) }),
      out({ rushedAt: at(HOUR), quest: null }),
    ]) {
      expect(s.spinPanelVisible(t)).toBe(false);
    }
    // And every state that IS visible has a reason that is not the cooldown.
    for (const t of [out(), out({ quest: { tier: 'short', ms: HOUR, startedAt: at(5 * HOUR) } })]) {
      expect(s.msUntilSpin(t)).toBe(0);
    }
  });
});
