/**
 * gamblingDayEdge.test.js — a phone whose clock is minutes off does not stop
 * getting paid.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "slots stake refused: Missing or insufficient permissions", one player, one
 * line, at 2026-09-20 00:03 UTC — three minutes past a UTC midnight. The
 * gambling ledger's day is a NUMBER THE PHONE COMPUTES (gambDayNumber, from
 * `new Date()`) and the rule checks it against `request.time`, the server's
 * clock. The two functions agree to the digit; the two CLOCKS need not. While
 * a device sits on the far side of midnight from the server, every casino
 * write — every stake, every payout — is refused, and the error log's
 * ten-minutes-per-message throttle turns a several-minute outage into the
 * single line it did.
 *
 * The client cannot know the server's day, but there are only ever two
 * candidates and only near midnight, so a refused write is retried on the
 * other one. Sabotage: drop the third attempt and the two "carries on" cases
 * fail; widen the window to always-on and the away-from-midnight case fails.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ writes: [], user: {}, errors: [], failNext: 0 }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } } }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ path: `${col}/${id}` }),
  getDoc: async () => ({ exists: () => !!h.user, data: () => h.user }),
  updateDoc: async (ref, data) => {
    if (h.failNext > 0) { h.failNext -= 1; throw new Error('Missing or insufficient permissions.'); }
    h.writes.push({ path: ref.path, data });
  },
  increment: (n) => ({ __increment: n }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
}));
vi.mock('../../utils/errorLog', () => ({
  logClientError: (arg) => { h.errors.push(arg); return Promise.resolve(true); },
}));

const { settleGamblingRound, gambDayNumber, adjacentGambDay, DAY_EDGE_MS } =
  await import('../../utils/economy/gamblingLedger');

const at = (iso) => vi.setSystemTime(new Date(iso));
const lastWrite = () => h.writes[h.writes.length - 1];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  h.writes.length = 0; h.errors.length = 0; h.user = {}; h.failNext = 0;
});
afterEach(() => vi.useRealTimers());

describe('adjacentGambDay', () => {
  it('OFFERS YESTERDAY JUST AFTER MIDNIGHT - the server may not have rolled over yet', () => {
    at('2026-09-20T00:03:00Z');
    expect(adjacentGambDay()).toBe(20260919);
    at('2026-09-20T00:00:00Z');
    expect(adjacentGambDay()).toBe(20260919);
  });

  it('OFFERS TOMORROW JUST BEFORE IT - the server may have rolled over already', () => {
    at('2026-09-19T23:57:00Z');
    expect(adjacentGambDay()).toBe(20260920);
  });

  it('OFFERS NOTHING AWAY FROM MIDNIGHT, so an ordinary write never takes the extra attempt', () => {
    expect(DAY_EDGE_MS).toBe(30 * 60 * 1000);
    at('2026-09-20T12:00:00Z');
    expect(adjacentGambDay()).toBeNull();
    at('2026-09-20T00:31:00Z');
    expect(adjacentGambDay()).toBeNull();
    at('2026-09-19T23:29:00Z');
    expect(adjacentGambDay()).toBeNull();
  });

  it('crosses a month and a year end, not just a date', () => {
    at('2026-10-01T00:05:00Z');
    expect(adjacentGambDay()).toBe(20260930);
    at('2027-01-01T00:05:00Z');
    expect(adjacentGambDay()).toBe(20261231);
  });
});

describe('a casino write refused because the clocks disagree', () => {
  it('CARRIES ON, ON THE DAY THE SERVER IS ON - a slow phone just after midnight', () => {
    // This phone says 00:03 on the 20th; the server refuses that day twice.
    at('2026-09-20T00:03:00Z');
    h.failNext = 2;
    return settleGamblingRound('u1', -50, 'slotsBetAt', { slotsLastBet: 50 }).then((ok) => {
      expect(ok, 'the stake was given up on while the clocks disagreed').toBe(true);
      expect(lastWrite().data.gambDay, 'retried on the same day it was refused on').toBe(20260919);
      expect(lastWrite().data.slotsLastBet, 'the stake lost what it was for').toBe(50);
      expect(h.errors, 'a recovered write was still reported as a fault').toHaveLength(0);
    });
  });

  it('CARRIES ON THE OTHER WAY TOO - a fast phone just before midnight', async () => {
    at('2026-09-19T23:58:00Z');
    h.failNext = 2;
    expect(await settleGamblingRound('u1', 400, 'slotsLastSpinAt')).toBe(true);
    expect(lastWrite().data.gambDay).toBe(20260920);
  });

  it('COUNTS THE DAY IT LANDS ON FROM SCRATCH, not from the other day\'s net', async () => {
    // The document is on the 19th with a net; the write lands on the 20th, so
    // it opens that day rather than adding to yesterday's total.
    at('2026-09-20T00:03:00Z');
    h.user = { gambDay: 20260919, gambNet: 7000 };
    h.failNext = 2;
    await settleGamblingRound('u1', 400, 'slotsLastSpinAt');
    // Refused on the 20th (a fresh day, absolute), retried on the 19th, where
    // the stored net is the same day and so the write increments it.
    expect(lastWrite().data.gambDay).toBe(20260919);
    expect(lastWrite().data.gambNet).toEqual({ __increment: 400 });
  });

  it('STILL GIVES UP AND REPORTS when the other day is refused as well', async () => {
    at('2026-09-20T00:03:00Z');
    h.failNext = 3;
    expect(await settleGamblingRound('u1', 400, 'slotsLastSpinAt')).toBe(false);
    expect(h.errors, 'a payout refused on both days vanished silently').toHaveLength(1);
    expect(String(h.errors[0]?.error?.message || '')).toContain('slots');
  });

  it('DOES NOT TRY A THIRD TIME AWAY FROM MIDNIGHT - two refusals is the answer', async () => {
    at('2026-09-20T12:00:00Z');
    h.failNext = 2;
    expect(await settleGamblingRound('u1', 400, 'slotsLastSpinAt')).toBe(false);
    expect(h.writes).toHaveLength(0);
    expect(h.errors).toHaveLength(1);
  });

  it('leaves the ordinary path alone: one write, today, no extra attempts', async () => {
    at('2026-09-20T00:03:00Z');
    expect(await settleGamblingRound('u1', 400, 'slotsLastSpinAt')).toBe(true);
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0].data.gambDay).toBe(gambDayNumber());
  });
});
