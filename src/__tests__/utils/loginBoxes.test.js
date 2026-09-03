/**
 * loginBoxes.test.js — the thank-you box ladders.
 *
 * "It doesn't have to be 7 days in a row, just when you have logged on 7 times
 * (7 different days) then you get a mythic box. Then it resets and goes again."
 * Plus, later, an eternal box at 21 days on the same terms.
 *
 * The ways this can be quietly wrong are all about ARITHMETIC ON A WATERMARK,
 * and every one of them is a thank-you that turns into a disappointment:
 * a missed day costing a player their progress, a claim eating a box they had
 * already earned, or the two ladders sharing a counter so the mythic box
 * silently resets the eternal one.
 */
import { describe, it, expect } from 'vitest';
import {
  LOGIN_LADDERS, LOGIN_BOX_FIELDS, DAY_GAP_HOURS,
  dayIsDue, dayAlreadyCounted, loginBoxProgress, nextLoginBoxClaim, claimWrite,
} from '../../utils/economy/loginBoxes';
import { LOOT_TIERS } from '../../utils/economy/lootBox';

const user = (over = {}) => ({ lifeDays: 0, mythicDaysThrough: 0, eternalDaysThrough: 0, ...over });
const mythic = () => LOGIN_LADDERS.find(l => l.boxId === 'loot_mythic');
const eternal = () => LOGIN_LADDERS.find(l => l.boxId === 'loot_eternal');

describe('the ladders themselves', () => {
  it('are seven days for a mythic box and twenty-one for an eternal one', () => {
    expect(mythic().every).toBe(7);
    expect(eternal().every).toBe(21);
  });

  it('NAME BOXES THAT ACTUALLY EXIST', () => {
    // A ladder pointing at a tier id nothing else knows produces a box the
    // opener cannot open and the shop cannot price — the player is handed a
    // reward that does nothing, which is worse than no reward.
    const ids = LOOT_TIERS.map(t => t.id);
    for (const l of LOGIN_LADDERS) {
      expect(ids, `${l.boxId} is not a real loot tier`).toContain(l.boxId);
    }
  });

  it('keeps a separate watermark per ladder', () => {
    // One shared counter is the bug that makes claiming the mythic box reset
    // progress toward the eternal one.
    const through = LOGIN_LADDERS.map(l => l.through);
    expect(new Set(through).size).toBe(LOGIN_LADDERS.length);
    for (const t of through) expect(LOGIN_BOX_FIELDS).toContain(t);
  });
});

describe('crediting a day', () => {
  it('gives the very first day for free', () => {
    expect(dayIsDue(null, Date.now())).toBe(true);
    expect(dayIsDue(0, Date.now())).toBe(true);
  });

  it('will not credit two days inside the gap', () => {
    const now = Date.now();
    expect(dayIsDue(now - 1000, now)).toBe(false);
    expect(dayIsDue(now - 19 * 3600 * 1000, now)).toBe(false);
  });

  it('DOES NOT CREDIT AGAIN WHILE THE STAMP IS STILL IN FLIGHT', () => {
    /**
     * THE REPORTED BUG: "you can just keep logging on and off the app over and
     * over and that will change the mythic box and eternal box."
     *
     * lifeDayAt is a serverTimestamp(), and a server timestamp reads back as
     * NULL on the writing client until the server confirms it. A document
     * credited moments ago therefore looked identical to one never credited,
     * so the app sent another credit on every app open.
     *
     * The server refused all of them — the 20-hour rule held and no day was
     * ever really added — but the SDK applies a write locally first, so the bar
     * moved and the box came closer before quietly going back.
     *
     * A missing stamp means "first day free" only when there are no days yet.
     */
    expect(dayIsDue(null, Date.now(), 5),
      'a credited player with a pending stamp was credited again').toBe(false);
    expect(dayIsDue(undefined, Date.now(), 1)).toBe(false);
  });

  it('still gives the very first day to somebody with no days at all', () => {
    // The other half — without this the fix would mean nobody ever starts.
    expect(dayIsDue(null, Date.now(), 0)).toBe(true);
    expect(dayIsDue(null, Date.now(), undefined)).toBe(true);
  });

  it('credits one once the gap has passed', () => {
    const now = Date.now();
    expect(dayIsDue(now - DAY_GAP_HOURS * 3600 * 1000, now)).toBe(true);
    expect(dayIsDue(now - 48 * 3600 * 1000, now)).toBe(true);
  });

  it('uses a gap that lets somebody play a little earlier each day', () => {
    // 24 would deny a player who opened the app at 8pm on Monday and 7pm on
    // Tuesday — a real day of playing, refused. Being told "not yet" for
    // turning up is the opposite of a thank-you.
    expect(DAY_GAP_HOURS).toBeLessThan(24);
    expect(DAY_GAP_HOURS).toBeGreaterThan(12);
  });
});

describe('one calendar day, however many times you open the app', () => {
  /**
   * "If you log on 100+ times a day in one day; it should only count as 1."
   *
   * The 20-hour cooldown in the rules is the server's approximation of this and
   * for an ordinary player it is exact enough. It used to do nothing for the
   * OWNER — `allow write: if isAdminEmail()` answered the write before any
   * validator ran, so seven opens were seven days and paid out a Mythic box,
   * while an ordinary player sat on 1 day after three opens. The bypass now
   * carves out any write touching `lifeDayAt`, so the cooldown binds everybody.
   *
   * The calendar day is still pinned here, and not only as belt and braces: the
   * rule can measure a GAP but not a date, so "the same calendar day" is a
   * promise only this code can keep exactly.
   */
  it('REFUSES A SECOND CREDIT ON A DAY ALREADY COUNTED', () => {
    expect(dayAlreadyCounted({ lifeDayKey: '2026-09-02' }, '2026-09-02')).toBe(true);
  });

  it('allows the first credit of a new day', () => {
    expect(dayAlreadyCounted({ lifeDayKey: '2026-09-01' }, '2026-09-02')).toBe(false);
  });

  it('does not block a player who has never been credited', () => {
    // Everybody is in this state on the day this ships.
    expect(dayAlreadyCounted({}, '2026-09-02')).toBe(false);
    expect(dayAlreadyCounted(undefined, '2026-09-02')).toBe(false);
    expect(dayAlreadyCounted({ lifeDays: 12 }, '2026-09-02')).toBe(false);
  });

  it('NEVER BLOCKS ON A MISSING TODAY, which would freeze the ladder for ever', () => {
    // A blank key on both sides must not compare equal — that would read as
    // "already counted today" on every single day, and nobody would ever be
    // credited again.
    expect(dayAlreadyCounted({ lifeDayKey: '' }, '')).toBe(false);
    expect(dayAlreadyCounted({ lifeDayKey: '2026-09-02' }, '')).toBe(false);
  });

  it('names the field so the rules can pin the same one', () => {
    expect(LOGIN_BOX_FIELDS).toContain('lifeDayKey');
  });
});

describe('progress toward a box', () => {
  it('is nothing on day zero', () => {
    const [m] = loginBoxProgress(user());
    expect(m.ready).toBe(false);
    expect(m.into).toBe(0);
    expect(m.toGo).toBe(7);
  });

  it('counts up to the box', () => {
    const [m] = loginBoxProgress(user({ lifeDays: 5 }));
    expect(m.into).toBe(5);
    expect(m.toGo).toBe(2);
    expect(m.ready).toBe(false);
  });

  it('is ready on the seventh day', () => {
    const [m] = loginBoxProgress(user({ lifeDays: 7 }));
    expect(m.ready).toBe(true);
    expect(m.owed).toBe(1);
    expect(m.toGo).toBe(0);
  });

  it('DOES NOT LOSE A DAY TO A MISSED ONE', () => {
    // The whole reason this counts days rather than a streak. Seven days spread
    // over three weeks is still seven days.
    expect(loginBoxProgress(user({ lifeDays: 7 }))[0].ready).toBe(true);
  });

  it('OWES TWO BOXES TO SOMEBODY WHO BANKED FOURTEEN DAYS', () => {
    // A player who does not open the app for a fortnight has still earned
    // them. Owing one and quietly dropping the other is the failure the
    // watermark-advances-by-seven rule exists to prevent.
    const [m] = loginBoxProgress(user({ lifeDays: 15 }));
    expect(m.owed).toBe(2);
  });

  it('runs the two ladders independently', () => {
    const p = loginBoxProgress(user({ lifeDays: 21, mythicDaysThrough: 21 }));
    const m = p.find(x => x.boxId === 'loot_mythic');
    const e = p.find(x => x.boxId === 'loot_eternal');
    expect(m.ready, 'the mythic ladder is owed something it already paid').toBe(false);
    expect(e.ready, 'claiming mythic boxes ate the eternal one').toBe(true);
  });

  it('survives a document with none of the fields yet', () => {
    // Every existing player is in exactly this state on the day this ships.
    const p = loginBoxProgress({});
    expect(p).toHaveLength(LOGIN_LADDERS.length);
    for (const x of p) { expect(x.ready).toBe(false); expect(x.days).toBe(0); }
    expect(loginBoxProgress(undefined)[0].toGo).toBe(7);
  });

  it('never runs backwards on a watermark ahead of the count', () => {
    // Unreachable through the rules, but a panel that renders "-2 to go" is a
    // worse outcome than a clamp.
    const [m] = loginBoxProgress(user({ lifeDays: 3, mythicDaysThrough: 10 }));
    expect(m.owed).toBe(0);
    expect(m.into).toBeGreaterThanOrEqual(0);
    expect(m.toGo).toBeLessThanOrEqual(7);
  });
});

describe('claiming', () => {
  it('offers nothing before the seventh day', () => {
    expect(nextLoginBoxClaim(user({ lifeDays: 6 }))).toBeNull();
  });

  it('offers the mythic box first, then the eternal', () => {
    expect(nextLoginBoxClaim(user({ lifeDays: 7 })).boxId).toBe('loot_mythic');
    expect(nextLoginBoxClaim(user({ lifeDays: 21, mythicDaysThrough: 21 })).boxId)
      .toBe('loot_eternal');
  });

  it('ADVANCES THE WATERMARK BY THE LADDER, NOT TO TODAY', () => {
    /**
     * The arithmetic that decides whether a returning player is thanked or
     * short-changed. At 15 days they have earned two mythic boxes. Advancing to
     * 15 would hand over one and swallow the other; advancing by 7 leaves 8
     * banked, so the second claim still comes.
     */
    const u = user({ lifeDays: 15 });
    const w = claimWrite(mythic(), u);
    expect(w.mythicDaysThrough).toBe(7);
    const after = { ...u, ...w };
    expect(loginBoxProgress(after)[0].owed, 'the second earned box was eaten').toBe(1);
  });

  it('leaves the other ladder alone', () => {
    const w = claimWrite(mythic(), user({ lifeDays: 21 }));
    expect(w).not.toHaveProperty('eternalDaysThrough');
    expect(w).not.toHaveProperty('lifeDays');
  });

  it('names the box it is paying, so the caller cannot guess', () => {
    expect(claimWrite(mythic(), user({ lifeDays: 7 })).boxId).toBe('loot_mythic');
    expect(claimWrite(eternal(), user({ lifeDays: 21 })).boxId).toBe('loot_eternal');
  });

  it('runs the ladder dry rather than paying for ever', () => {
    // Claim until nothing is owed and check it actually stops.
    let u = user({ lifeDays: 22 });
    let claims = 0;
    for (let i = 0; i < 20; i++) {
      const next = nextLoginBoxClaim(u);
      if (!next) break;
      u = { ...u, ...claimWrite(next, u) };
      claims++;
    }
    // 22 days: three mythic (21 of them) and one eternal.
    expect(claims).toBe(4);
    expect(nextLoginBoxClaim(u)).toBeNull();
  });
});
