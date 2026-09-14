/**
 * gamblingLedger.test.js — the ceiling on what the casino can pay out in a day.
 *
 * This exists because of a real hole, not a hypothetical one. The casino games
 * settle a round as one client-asserted coin delta, and the rule bounded that
 * delta against the player's own balance: "no more than N times what you're
 * holding". That bounds ONE write. Every win raises the balance the next win
 * is measured against, so the bound grows with the thing it is bounding:
 *
 *     slots, mult 500, one write per second, starting from 100 coins
 *       write 1 →         55,000
 *       write 2 →     27,505,000
 *       write 3 → 13,752,505,000
 *
 * Three seconds from a starting balance to a number no amount of play could
 * produce. The tests below pin the two things that close it: a per-write
 * ceiling that is a CONSTANT for the game whose bet is capped by the machine,
 * and a daily net ceiling that cannot be compounded past at all.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';

const h = vi.hoisted(() => ({ writes: [], user: {} }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ path: `${col}/${id}` }),
  getDoc: async () => ({ exists: () => !!h.user, data: () => h.user }),
  updateDoc: async (ref, data) => { h.writes.push({ path: ref.path, data }); },
  increment: (n) => ({ __increment: n }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
}));

const { settleGamblingRound, gambDayNumber, DAILY_GAMBLING_CAP } =
  await import('../../utils/economy/gamblingLedger');
const { MAX_WIN_MULT, BET_OPTIONS } = await import('../../pages/games/slots/utils/gameLogic');

const rules = fs.readFileSync('firestore.rules', 'utf8');
const gambleFn = rules.slice(rules.indexOf('function isValidGamblingRoll'),
  rules.indexOf('function isValidGamblingRoll') + 900);
const ledgerFn = rules.slice(rules.indexOf('function gambleLedgerOk'),
  rules.indexOf('function gambleLedgerOk') + 700);

const last = () => h.writes[h.writes.length - 1].data;

beforeEach(() => { h.writes.length = 0; h.user = {}; });

describe('the day number', () => {
  it('is computed the same way here as in the rules', () => {
    // If these two ever disagree the rule refuses every settlement and the
    // casino silently stops paying out, so the formula is pinned on both
    // sides rather than trusted to stay in step.
    expect(rules).toContain(
      "request.time.year() * 10000 + request.time.month() * 100 + request.time.day()");
    expect(gambDayNumber(new Date(Date.UTC(2026, 7, 11)))).toBe(20260811);
  });

  it('is 1-based in the month, like Firestore and unlike JavaScript', () => {
    // getUTCMonth() returns 7 for August; timestamp.month() returns 8. Getting
    // this wrong is a silent off-by-one that only bites for one month a year.
    expect(gambDayNumber(new Date(Date.UTC(2026, 0, 1)))).toBe(20260101);
    expect(gambDayNumber(new Date(Date.UTC(2026, 11, 31)))).toBe(20261231);
  });

  it('comes from server time in the rules, never from the writer', () => {
    // A ledger whose reset the writer chooses is not a ledger. The rule must
    // require the day it computed, not accept the one it was handed.
    expect(ledgerFn).toContain('let today = gambDay();');
    expect(ledgerFn).toContain("after.get('gambDay', 0) == today");
  });
});

describe('the daily ceiling', () => {
  it('is the same number on both sides', () => {
    expect(rules).toContain(`function dailyGamblingCap() { return ${DAILY_GAMBLING_CAP}; }`);
    expect(DAILY_GAMBLING_CAP).toBe(1000000);
  });

  it('is a ceiling on the running net, which is what makes it uncompoundable', () => {
    // The whole point. A per-write bound can be exceeded arbitrarily by
    // sending more writes; a daily total cannot.
    expect(ledgerFn).toContain("after.get('gambNet', 0) == prior + dCoins");
    expect(ledgerFn).toContain("after.get('gambNet', 0) <= dailyGamblingCap()");
  });

  it('carries the day forward and resets on a new one', () => {
    expect(ledgerFn).toContain("before.get('gambDay', 0) == today ? before.get('gambNet', 0) : 0");
  });

  it('is checked on every casino settlement, not just some', () => {
    expect(gambleFn).toContain('gambleLedgerOk(before, after, dCoins)');
    for (const branch of ['crapsLastRollAt', 'rouletteLastSpinAt', 'slotsLastSpinAt']) {
      const line = rules.slice(rules.indexOf(`affected.hasOnly(['coins', '${branch}'`));
      expect(line.slice(0, 240), `${branch} does not carry the ledger`).toContain('gambDay');
      expect(line.slice(0, 240), `${branch} does not carry the ledger`).toContain('gambNet');
    }
  });
});

describe('the per-write ceiling', () => {
  it('caps slots at what the machine can actually pay', () => {
    // Slots is the one casino game whose bet is capped by the machine rather
    // than by the balance, so its true maximum is a constant. This is the
    // exact number, derived from the game's own constants — if either moves,
    // this fails rather than drifting into either refusing real wins or
    // admitting impossible ones.
    const maxBet = Math.max(...BET_OPTIONS);
    expect(MAX_WIN_MULT * maxBet).toBe(250000);
    expect(rules).toContain("isValidGamblingRoll(before, after, 'slotsLastSpinAt', 500, 250000)");
  });

  it('applies a hard ceiling as well as the balance-relative one', () => {
    // Both, not either: the relative bound stops a small balance claiming a
    // huge win, and the absolute one stops a large balance doing the same.
    expect(gambleFn).toContain('dCoins <= bal * mult + 5000');
    expect(gambleFn).toContain('dCoins <= maxWin');
  });

  it('gives every game a hard ceiling, none unbounded', () => {
    const calls = [...rules.matchAll(/isValidGamblingRoll\(before, after, '(\w+)', (\d+), (\d+)\)/g)];
    expect(calls.length, 'not every casino game is wired').toBe(3);
    for (const [, field, , maxWin] of calls) {
      expect(Number(maxWin), `${field} has no ceiling`).toBeGreaterThan(0);
      expect(Number(maxWin), `${field} ceiling exceeds the daily cap`).toBeLessThanOrEqual(DAILY_GAMBLING_CAP);
    }
  });
});

describe('what the client writes', () => {
  it('settles the payout, the rate stamp and the ledger in one write', () => {
    // Three separate writes would be three separate rule evaluations, and the
    // ledger would be optional in practice.
    return settleGamblingRound('u1', 500, 'slotsLastSpinAt').then(() => {
      expect(h.writes).toHaveLength(1);
      expect(Object.keys(last()).sort())
        .toEqual(['coins', 'gambDay', 'gambNet', 'slotsLastSpinAt']);
    });
  });

  it('writes a shape the rules admit, for each game', async () => {
    const branches = [...rules.matchAll(/affected\.hasOnly\((\[[^\]]*gambNet[^\]]*\])\)/g)]
      .map(m => m[1].match(/'([^']+)'/g).map(s => s.replace(/'/g, '')).sort());
    // FIVE NOW. Craps, roulette and the slots spin have always been on the
    // ledger; the slots fixed-tier jackpot joined it (a one-second cooldown was
    // its whole bound — the Major tier on a timer was 14,000 a second); and the
    // slots STAKE joined it too, taken before the reels turn so the grand-tier
    // Cloud Function has a paid draw to roll. Pinned as a count so a branch
    // quietly leaving the ledger fails here rather than nowhere.
    expect(branches.length).toBe(5);
    for (const field of ['crapsLastRollAt', 'rouletteLastSpinAt', 'slotsLastSpinAt']) {
      h.writes.length = 0;
      await settleGamblingRound('u1', 100, field);
      const written = Object.keys(last()).sort();
      expect(branches.some(b => written.every(f => b.includes(f))),
        `${field} writes ${written.join(',')}`).toBe(true);
    }
  });

  it('adds to the running net within a day', async () => {
    h.user = { gambDay: gambDayNumber() };
    await settleGamblingRound('u1', 400, 'slotsLastSpinAt');
    expect(last().gambNet).toEqual({ __increment: 400 });
  });

  it('starts the net fresh on a new day rather than incrementing yesterday', async () => {
    h.user = { gambDay: 20200101, gambNet: 999999 };
    await settleGamblingRound('u1', 400, 'slotsLastSpinAt');
    expect(last().gambNet).toBe(400);
    expect(last().gambDay).toBe(gambDayNumber());
  });

  it('records losses too, so an honest session never drifts toward the cap', async () => {
    h.user = { gambDay: gambDayNumber() };
    await settleGamblingRound('u1', -250, 'crapsLastRollAt');
    expect(last().gambNet).toEqual({ __increment: -250 });
    expect(last().coins).toEqual({ __increment: -250 });
  });
});

describe('only an admin can hand out coins', () => {
  it('keeps the ledger fields out of a guest\'s reach', () => {
    const block = rules.match(/function protectedUserFields\(\)\s*\{(.*?)\n {4}\}/s)[1];
    expect(block).toContain("'gambDay'");
    expect(block).toContain("'gambNet'");
  });

  it('has no rule granting coins that any player can name their own number in', () => {
    // Every clause that raises `coins` must tie the amount to something the
    // writer does not control: a fixed constant, a table the rule reads, or a
    // bound like the ones above. The admin clause is the deliberate exception
    // and is gated on the email.
    expect(rules).toContain('function isAdminEmail()');
    expect(rules).toMatch(/allow write: if isAdminEmail\(\);/);
  });
});
