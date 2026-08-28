/**
 * compassRedeals.test.js — "the map is not working in turtle tycoon."
 *
 * ── REPORTED BY A PLAYER, AND EXACTLY RIGHT ─────────────────────────────────
 *
 * The Old Compass is sold as "Deals a fresh hand of quests" and carries a
 * twelve-hour cooldown. spendArtifact writes its stamp and nothing else,
 * resting on a comment in questBoard saying the board is dealt on every read so
 * a re-render IS a re-deal.
 *
 * Dealt on every read, it was. From this seed:
 *
 *     (collectedAt) + (name.length)
 *
 * The stamp is not in it. So the compass spent a twelve-hour cooldown,
 * re-rendered, and handed back the same three roads — every time, for
 * everybody, since it shipped. Nothing threw, nothing was logged, and the only
 * way to find out was for somebody to use it twice and notice.
 *
 * ── WHY THESE TESTS COUNT DISTINCT BOARDS RATHER THAN COMPARING TWO ─────────
 *
 * A board is three roads picked from a shuffle. Two different seeds can easily
 * deal the same hand by chance, so `expect(boardA).not.toEqual(boardB)` would
 * be flaky in one direction and — worse — could PASS with the seed reverted if
 * the two turtles happened to differ some other way. These run many stamps and
 * read the number of distinct hands off the result, which is a property the
 * broken version cannot satisfy at any sample size: with the stamp out of the
 * seed, every hand is identical and the count is exactly 1.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

const { questBoard } = await import('../../utils/turtle/turtle');
const { stampField } = await import('../../utils/turtle/turtleArtifacts');

const COMPASS_AT = stampField('compass');

/** A turtle fresh out of the egg: no roads found, so the board picks 2 of 6. */
const turtleWith = (over = {}) => ({
  name: 'Shelly',
  collectedAt: 1_700_000_000_000,
  roads: [],
  ...over,
});

/** A comparable fingerprint for one hand. */
const sig = (board) => board.map(t => t.id).join(',');

afterEach(() => { vi.useRealTimers(); });

describe('the board is stable when nothing has happened', () => {
  it('deals the same hand for the same turtle, ACROSS TIME', () => {
    // The other half of the property, and the reason the seed exists at all: a
    // board that re-rolled on every render would shuffle under somebody's
    // thumb while they were reading it.
    //
    // ── THE CLOCK HAS TO MOVE, OR THIS TEST IS DECORATION ───────────────────
    //
    // Calling questBoard twice in a row was the first version, and a sabotage
    // walked straight through it: adding Date.now() to the seed — which would
    // reshuffle the board on every single render, the exact bug this test
    // exists to prevent — passed, because both calls landed in the same
    // millisecond. Two identical answers a microsecond apart prove nothing
    // about stability.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-28T12:00:00Z'));
    const t = turtleWith({ [COMPASS_AT]: 1_700_000_500_000 });
    const first = sig(questBoard(t));
    vi.setSystemTime(new Date('2026-08-28T18:00:00Z'));
    expect(sig(questBoard(t)), 'the board re-rolled with nothing but the clock')
      .toBe(first);
  });

  it('and there is something to shuffle — the hand is a subset, not everything', () => {
    // If the board ever showed every road a turtle knows, re-dealing could not
    // change it and every test below would be hollow. This is what makes the
    // compass meaningful in the first place.
    const t = turtleWith();
    const board = questBoard(t);
    expect(board.length, 'the board should not be the whole catalogue').toBeLessThan(7);
    expect(board.length).toBeGreaterThan(1);
  });
});

describe('using the compass deals a fresh hand', () => {
  it('CHANGES THE BOARD — with the stamp out of the seed this is exactly 1', () => {
    const hands = new Set();
    for (let i = 0; i < 60; i++) {
      // Twelve hours apart, which is the real cooldown, so these are stamps a
      // player could actually produce.
      hands.add(sig(questBoard(turtleWith({ [COMPASS_AT]: 1_700_000_000_000 + i * 43_200_000 }))));
    }
    expect(hands.size, 'every compass use dealt the identical hand').toBeGreaterThan(1);
  });

  it('deals a different hand than the one before it, most of the time', () => {
    // Stated as a rate rather than a certainty, because two shuffles CAN agree
    // and a test that demanded they never do would flake.
    let changed = 0;
    let prev = sig(questBoard(turtleWith({ [COMPASS_AT]: 1_700_000_000_000 })));
    for (let i = 1; i < 60; i++) {
      const next = sig(questBoard(turtleWith({ [COMPASS_AT]: 1_700_000_000_000 + i * 43_200_000 })));
      if (next !== prev) changed++;
      prev = next;
    }
    expect(changed, `only ${changed} of 59 compass uses changed anything`).toBeGreaterThan(20);
  });
});

describe('coming home still deals a fresh hand', () => {
  it('collectedAt moving changes the board, with no compass involved', () => {
    // The behaviour that already worked. A fix that swapped one seed input for
    // the other rather than adding to it would break this and nothing else.
    const hands = new Set();
    for (let i = 0; i < 60; i++) {
      hands.add(sig(questBoard(turtleWith({ collectedAt: 1_700_000_000_000 + i * 3_600_000 }))));
    }
    expect(hands.size, 'the board stopped re-dealing when he comes home').toBeGreaterThan(1);
  });
});
