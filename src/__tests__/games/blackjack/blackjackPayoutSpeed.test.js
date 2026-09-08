/**
 * blackjackPayoutSpeed.test.js — the coins do not wait for the display window.
 *
 * ── WHAT WAS SLOW ───────────────────────────────────────────────────────────
 *
 * "Make the payout on blackjack faster." It was slow in two separate ways and
 * only one of them was the number.
 *
 * tick()'s payout branch opened with `if (time < t.payoutEndsAt) return;`, so
 * for the whole eight-second hold the tick did nothing at all — and only once
 * it expired did the settlements go out. The wait for coins was therefore the
 * display window PLUS the round trip, and the balance changed on the same frame
 * as the next deal, by which point the hand it belonged to was off the felt.
 *
 * Now the round is settled from the FIRST payout tick and only the advance
 * waits on the clock, and the hold itself is 4s rather than 8s.
 *
 * ── WHY THE SUITE COULD NOT SEE ANY OF THIS ─────────────────────────────────
 *
 * settle.test.js seeds a table already parked in 'payout' and settles against
 * it, which is the state the branch reaches AFTER its early return — so it was
 * green throughout, and would stay green if the hold were an hour. Nothing
 * anywhere related the two timings that have to agree: the phase length and how
 * long the result stays on screen.
 *
 * So the tests below are about (a) `hold` letting a settlement through while
 * holding the advance back, (b) the branch no longer gating on the clock, and
 * (c) the hold being long enough to read the result and shorter than it was.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { finishPayoutRound } from '../../../pages/games/blackjack/utils/settle';
import {
  PAYOUT_DURATION_MS, BETTING_DURATION_MS,
} from '../../../pages/games/blackjack/utils/gameLogic';

const TABLE_SRC = fs.readFileSync('src/pages/games/blackjack/BlackjackTable.jsx', 'utf8');

/** The body of `if (t.phase === 'payout') { ... }` inside tick()'s transaction. */
const payoutBranch = () => {
  const start = TABLE_SRC.indexOf("if (t.phase === 'payout')");
  expect(start, 'the payout branch has been renamed — this guard is now blind')
    .toBeGreaterThan(-1);
  const end = TABLE_SRC.indexOf('\n      });', start);
  expect(end).toBeGreaterThan(start);
  return TABLE_SRC.slice(start, end);
};

describe('a round that is paid while it is still on screen', () => {
  const table = { roundNumber: 12, seats: [{ uid: 'a', lastNetChange: 500 }] };

  const run = async (hold) => {
    const order = [];
    await finishPayoutRound({
      table,
      myUid: 'a',
      settle: async () => { order.push('settle'); },
      advance: async () => { order.push('advance'); },
      hold,
    });
    return order;
  };

  it('SETTLES DURING THE HOLD AND DOES NOT ADVANCE', async () => {
    expect(await run(true),
      'the hold either skipped the settlement — which puts the wait for coins '
      + 'back where it was — or advanced the table early, which refuses every '
      + 'payout in the round because the rule re-reads the phase')
      .toEqual(['settle']);
  });

  it('advances once the hold is over', async () => {
    // The other side of the flag. One that never advanced would pass the test
    // above and leave the table in 'payout' for ever.
    expect(await run(false)).toEqual(['settle', 'advance']);
  });

  it('holds nothing back by default, because the old callers do not pass it', async () => {
    const order = [];
    await finishPayoutRound({
      table, myUid: 'a',
      settle: async () => { order.push('settle'); },
      advance: async () => { order.push('advance'); },
    });
    expect(order).toEqual(['settle', 'advance']);
  });
});

describe('the tick that closes the round', () => {
  it('DOES NOT RETURN BEFORE payoutEndsAt ANY MORE', () => {
    // The exact line that made the whole hold dead time.
    expect(payoutBranch(),
      'the payout branch returns until the hold expires again — the coins will '
      + 'not start moving until the result is already being cleared away')
      .not.toMatch(/time\s*<\s*t\.payoutEndsAt\s*\)\s*return/);
  });

  it('still reads the clock, and reads it to decide the ADVANCE', () => {
    // Without this the test above passes on a branch that deleted the deadline
    // entirely and advanced the table the instant the round ended.
    expect(payoutBranch()).toMatch(/advanceDue\s*=\s*time\s*>=\s*t\.payoutEndsAt/);
    expect(payoutBranch()).toContain('toSettle = t;');
  });

  it('passes that decision through as the hold, not as the settle', () => {
    expect(TABLE_SRC, 'the advance is no longer gated on the display window')
      .toContain('hold: !advanceDue');
  });

  it('only pays a round once per client, however many ticks the hold is', () => {
    // The hold is several ticks now and every one of them enters the settle
    // path. settleRoundPayouts re-reads every seat before declining a round it
    // has already paid, so leaving that unguarded multiplies the reads on the
    // busiest path in the game by the length of the hold.
    expect(TABLE_SRC).toMatch(/settledRoundRef\.current\s*===\s*round/);
    expect(TABLE_SRC).toMatch(/settledRoundRef\.current\s*=\s*round/);
  });
});

describe('how long the finished hand stays up', () => {
  /**
   * The result overlay's own timer, read out of the component rather than
   * copied here — a hold shorter than the flash cuts the result off mid-air,
   * and a flash longer than the hold outlives the hand it describes. The two
   * numbers live in different files and nothing else makes them agree.
   */
  const flashMs = (() => {
    const m = TABLE_SRC.match(/flash\.kind === 'twentyone' \? \d+ : (\d+)/);
    expect(m, 'the result flash no longer sets its own duration — this test is '
      + 'comparing the hold against nothing').not.toBeNull();
    return Number(m[1]);
  })();

  it('is long enough to actually read the result', () => {
    expect(PAYOUT_DURATION_MS,
      `the payout hold is ${PAYOUT_DURATION_MS}ms and the WIN/LOSE flash runs `
      + `for ${flashMs}ms — the next round deals over the top of it`)
      .toBeGreaterThanOrEqual(flashMs);
  });

  it('IS SHORTER THAN IT WAS, which is the whole request', () => {
    // 8,000 was the old value. Stated as a hard ceiling rather than an equality
    // so tuning it down further is not a test failure.
    expect(PAYOUT_DURATION_MS).toBeLessThan(8000);
  });

  it('is not the longest thing between two hands', () => {
    // Betting is the phase the player is being asked to do something in.
    // A pause with nothing asked of anybody that outlasts it is the wrong
    // shape whatever the numbers are.
    expect(PAYOUT_DURATION_MS).toBeLessThan(BETTING_DURATION_MS);
  });
});
