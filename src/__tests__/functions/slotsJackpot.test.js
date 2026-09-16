/**
 * slotsJackpot.test.js — the server's grand-jackpot draw, tested to the digit.
 *
 * The whole point of moving the grand tier off the phone is that a rule could
 * not tell a forged five-diamond claim from a real one. So the logic that
 * REPLACES the rule has to be at least as well pinned as the rule was: what a
 * roll costs, when it is refused, and that the odds it draws at are the exact
 * odds the reels would have shown. planRoll has no Firestore in it precisely so
 * this can check all of that without an emulator.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { randomInt } from 'node:crypto';
import {
  planRoll, isAdminEmail, appDayStr, toMillis, asCallableError, cryptoUniform, UNIFORM_RANGE,
  JACKPOT_BASE, ADMIN_EMAILS,
} from '../../../functions/lib/slotsJackpotRoll.js';

describe('the cryptographic uniform the draw is made with', () => {
  it('WORKS WITH THE REAL randomInt - the first version threw on every draw', () => {
    // "The draw could not be made (The value of 'max - min' is out of range.
    // It must be <= 281474976710655. Received 281_474_976_710_656)" - under
    // slots-roll, from a phone, on a build that had been live for a day. The
    // inline closure in index.js asked randomInt for a range of 2^48, one
    // past its limit, so no grand draw was ever made. Only the real
    // node:crypto function can catch that, so it is what this case uses.
    for (let i = 0; i < 1000; i++) {
      const u = cryptoUniform(randomInt);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
    }
  });

  it('asks for a range randomInt accepts, and never reaches 1', () => {
    expect(UNIFORM_RANGE).toBeLessThanOrEqual(281474976710655);
    // The largest value randomInt(0, RANGE) can return is RANGE - 1, so the
    // uniform stays strictly below 1 - a chance of 1 must be a certain hit.
    expect(cryptoUniform(() => UNIFORM_RANGE - 1)).toBeLessThan(1);
    expect(cryptoUniform(() => 0)).toBe(0);
  });

  it('is what index.js hands planRoll', () => {
    const src = fs.readFileSync('functions/index.js', 'utf8');
    expect(src).toMatch(/const rand = \(\) => cryptoUniform\(randomInt\);/);
    expect(src, 'an inline range is back in index.js, where no test can reach it').not.toMatch(/randomInt\(0, 2 \*\* 48\)/);
  });
});
import {
  grandJackpotChance, jackpotCellChance, binomialTail,
  JACKPOT_CELL_CHANCE, JACKPOT_FULL_ODDS_BET, JACKPOT_MIN_ODDS_SHARE,
  JACKPOT_CELLS, GRAND_DIAMONDS,
} from '../../../functions/lib/slotsJackpotOdds.js';

const NOW = Date.parse('2026-09-14T18:00:00Z');
const staked = (over = {}) => ({
  slotsBetAt: NOW - 500, slotsRollAt: NOW - 60000, slotsLastBet: 500, ...over,
});

describe('what a roll costs — the stake gate', () => {
  it('refuses when there is no player document', () => {
    const r = planRoll({ user: null, pot: null, nowMs: NOW, rand: () => 0 });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('no-user');
  });

  it('REFUSES A DRAW WITH NO FRESH STAKE — the free-lottery-ticket case', () => {
    // A script calling the function in a loop with no spin behind it gets
    // max-bet odds at the pot for nothing. The stamp is what stops it.
    const r = planRoll({ user: { slotsBetAt: 0 }, pot: null, nowMs: NOW, rand: () => 0 });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('no-stake');
  });

  it('REFUSES A STAKE ALREADY ROLLED — one draw per paid spin', () => {
    // The bet stamp is older than the last roll, so this spin was drawn for
    // already. Without this the same paid spin is a draw every call.
    const r = planRoll({
      user: staked({ slotsBetAt: NOW - 60000, slotsRollAt: NOW - 500 }),
      pot: null, nowMs: NOW, rand: () => 0,
    });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('no-stake');
  });

  it('draws for a stake newer than the last roll', () => {
    const r = planRoll({ user: staked(), pot: { amount: JACKPOT_BASE }, nowMs: NOW, rand: () => 0 });
    expect(r.ok).toBe(true);
  });

  it('refuses a bet outside the machine’s range', () => {
    for (const bet of [0, -5, 501, 1.5]) {
      const r = planRoll({ user: staked({ slotsLastBet: bet }), pot: null, nowMs: NOW, rand: () => 0 });
      expect(r.ok, `bet ${bet} was accepted`).toBe(false);
      expect(r.reason).toBe('bad-bet');
    }
  });
});

describe('the draw itself', () => {
  it('HITS when the uniform falls under the chance, MISSES when it does not', () => {
    const user = staked();
    const chance = grandJackpotChance(500);
    expect(planRoll({ user, pot: { amount: 5e6 }, nowMs: NOW, rand: () => chance * 0.5 }).grand).toBe(true);
    expect(planRoll({ user, pot: { amount: 5e6 }, nowMs: NOW, rand: () => Math.min(1, chance * 2) }).grand).toBe(false);
  });

  it('draws at the ODDS OF THE BET THAT WAS PAID, not the max', () => {
    // A one-coin stake must draw at one-coin odds. If the function used the max
    // bet's chance regardless, a min-stake spammer would get the best odds.
    const small = grandJackpotChance(1);
    const r1 = planRoll({ user: staked({ slotsLastBet: 1 }), pot: { amount: 5e6 }, nowMs: NOW, rand: () => small * 0.5 });
    const r2 = planRoll({ user: staked({ slotsLastBet: 1 }), pot: { amount: 5e6 }, nowMs: NOW, rand: () => small * 2 });
    expect(r1.grand).toBe(true);
    expect(r2.grand).toBe(false);
    // And a one-coin bet really is far longer odds than the max.
    expect(small).toBeLessThan(grandJackpotChance(500) / 10);
  });

  it('pays a hit the live pot, and a miss nothing', () => {
    const user = staked();
    expect(planRoll({ user, pot: { amount: 7_250_000 }, nowMs: NOW, rand: () => 0 }).amount).toBe(7_250_000);
    expect(planRoll({ user, pot: { amount: 7_250_000 }, nowMs: NOW, rand: () => 1 }).amount).toBe(0);
  });

  it('NEVER PAYS BELOW THE BASE, even if the pot doc reads low or is missing', () => {
    // growSlotsJackpotIfNeeded lifts a below-base pot the moment somebody opens
    // Slots; a winner caught before that lift must still get the advertised floor.
    expect(planRoll({ user: staked(), pot: { amount: 10 }, nowMs: NOW, rand: () => 0 }).amount).toBe(JACKPOT_BASE);
    expect(planRoll({ user: staked(), pot: null, nowMs: NOW, rand: () => 0 }).amount).toBe(JACKPOT_BASE);
  });

  it('stamps the reset with the server’s app-day', () => {
    const r = planRoll({ user: staked(), pot: { amount: 5e6 }, nowMs: NOW, rand: () => 0 });
    expect(r.potDate).toBe(appDayStr(NOW));
    expect(r.potDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('the admin force path', () => {
  it('SKIPS THE STAKE GATE and always hits, paying the live pot', () => {
    const r = planRoll({ user: {}, pot: { amount: 3e6 }, nowMs: NOW, rand: () => 0.999999, force: true });
    expect(r.ok).toBe(true);
    expect(r.grand).toBe(true);
    expect(r.amount).toBe(3e6);
  });

  it('recognises the admin email only when it is verified', () => {
    expect(isAdminEmail({ email: ADMIN_EMAILS[0], email_verified: true })).toBe(true);
    expect(isAdminEmail({ email: ADMIN_EMAILS[0], email_verified: false })).toBe(false);
    expect(isAdminEmail({ email: 'someone@else.com', email_verified: true })).toBe(false);
    expect(isAdminEmail(null)).toBe(false);
  });
});

describe('toMillis handles every stamp shape Firestore hands back', () => {
  it('reads a Timestamp, a Date, a number, and nothing', () => {
    expect(toMillis({ toMillis: () => 42 })).toBe(42);
    expect(toMillis(new Date(42))).toBe(42);
    expect(toMillis(42)).toBe(42);
    expect(toMillis(null)).toBe(0);
    expect(toMillis(undefined)).toBe(0);
  });
});

describe('the odds are the exact binomial of the reels', () => {
  it('grandJackpotChance is P(>=5 diamonds) over 15 cells at the cell chance', () => {
    for (const bet of [1, 25, 100, 500]) {
      const p = jackpotCellChance(bet);
      expect(grandJackpotChance(bet)).toBeCloseTo(binomialTail(JACKPOT_CELLS, GRAND_DIAMONDS, p), 12);
    }
  });

  it('binomialTail agrees with a brute-force count on a small case', () => {
    // P(>=2 heads in 3 flips of a fair coin) = 4/8.
    expect(binomialTail(3, 2, 0.5)).toBeCloseTo(0.5, 12);
  });

  it('the grand tier really is astronomically rare at max bet', () => {
    // A sanity floor and ceiling: rarer than one in a million, commoner than
    // one in a trillion. If a tuning change blew past either, this notices.
    const p = grandJackpotChance(500);
    expect(p).toBeLessThan(1e-6);
    expect(p).toBeGreaterThan(1e-12);
  });
});

describe('the shared constants do not drift from the client', () => {
  const clientJackpot = fs.readFileSync('src/utils/casino/slotsJackpot.js', 'utf8');
  const clientAdmin = fs.readFileSync('src/utils/social/admin.js', 'utf8');
  const rules = fs.readFileSync('firestore.rules', 'utf8');

  it('the base matches the client and the rules', () => {
    expect(clientJackpot).toContain(`export const JACKPOT_BASE = ${JACKPOT_BASE}`);
    expect(rules, 'the pot seed base drifted from the function').toContain(
      `request.resource.data.get('amount', 0) == ${JACKPOT_BASE}`,
    );
  });

  it('the admin email matches the client list and the rule', () => {
    for (const email of ADMIN_EMAILS) {
      expect(clientAdmin, 'admin email drifted from the client').toContain(email);
      expect(rules, 'admin email drifted from the rules').toContain(email);
    }
  });

  it('the full-odds bet and cell chance match what the machine uses', () => {
    const gameLogic = fs.readFileSync('src/pages/games/slots/utils/gameLogic.js', 'utf8');
    // The client re-exports these from this very file, so the pin is that the
    // re-export line is still there rather than a copy that could drift.
    expect(gameLogic).toContain('functions/lib/slotsJackpotOdds.js');
    expect(JACKPOT_FULL_ODDS_BET).toBe(500);
    expect(JACKPOT_CELL_CHANCE).toBe(0.008);
    expect(JACKPOT_MIN_ODDS_SHARE).toBe(0.05);
  });
});

describe('what a failed draw tells the phone', () => {
  // The log had "INTERNAL · slots-roll" three times in a day and nothing
  // else, because a transaction that throws anything but an HttpsError
  // answers with a bare `internal`. See asCallableError.
  class FakeHttpsError extends Error {
    constructor(code, message, details) { super(message); this.code = code; this.details = details; }
  }

  it('TURNS A TRANSACTION FAILURE INTO `aborted` WITH THE CAUSE ATTACHED', () => {
    const e = asCallableError({ code: 10, message: '10 ABORTED: too much contention on these documents' }, FakeHttpsError);
    expect(e).toBeInstanceOf(FakeHttpsError);
    expect(e.code).toBe('aborted');
    expect(e.details.reason).toBe('transaction');
    expect(e.details.cause, 'the cause is what the log needs').toMatch(/contention/);
  });

  it('passes a refusal through untouched - a precondition is not a failure', () => {
    const refusal = new FakeHttpsError('failed-precondition', 'No unrolled spin', { reason: 'no-stake' });
    expect(asCallableError(refusal, FakeHttpsError)).toBe(refusal);
  });

  it('is wired into the function around the transaction', () => {
    const src = fs.readFileSync('functions/index.js', 'utf8');
    const fn = src.slice(src.indexOf('export const rollSlotsJackpot'));
    expect(fn).toMatch(/\.catch\(\(err\) => \{ throw asCallableError\(err, HttpsError\); \}\)/);
  });
});

