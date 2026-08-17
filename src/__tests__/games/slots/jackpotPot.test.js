/**
 * jackpotPot.test.js — the shared pot grows, and catches up when the base moves.
 *
 * There is no Cloud Function: whoever opens Slots first catches the pot up, so
 * every one of these paths runs on a player's phone and a refused write is
 * silent. The two ways that bites:
 *
 *   A GROWTH STEP THE RULE REFUSES freezes the pot for ever, invisibly. Every
 *   step has to be a whole multiple of 25,000, and nothing about a wrong number
 *   would look wrong — the pot simply never moves again.
 *
 *   A POT BELOW THE BASE stays below it. Raising JACKPOT_BASE does nothing to a
 *   pot that is already live, because growth only ever adds to what is stored:
 *   a live pot at 450,000 when the base became a million would have crept up
 *   over several days, and the advertised floor would have been a fiction until
 *   it got there.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ doc: null, writes: [] }));

vi.mock('../../../firebase', () => ({ db: {} }));
vi.mock('../../../utils/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));
vi.mock('../../../utils/dailyGolf', () => ({ todayDateStr: () => '2026-06-10' }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  getDoc: async () => ({
    exists: () => h.doc !== null,
    data: () => h.doc,
  }),
  setDoc: async (_ref, data) => { h.writes.push({ kind: 'set', data }); },
  updateDoc: async (_ref, data) => { h.writes.push({ kind: 'update', data }); },
  writeBatch: () => ({ update() {}, set() {}, commit: async () => {} }),
  increment: (n) => n,
  serverTimestamp: () => new Date(),
  onSnapshot: () => () => {},
}));

const {
  growSlotsJackpotIfNeeded, JACKPOT_BASE, JACKPOT_CAP, JACKPOT_GROWTH_PER_DAY,
} = await import('../../../utils/slotsJackpot');

const TODAY = '2026-06-10';
beforeEach(() => { h.doc = null; h.writes = []; });
const lastWrite = () => h.writes[h.writes.length - 1];

describe('the growth rate the rule will actually accept', () => {
  it('IS A WHOLE MULTIPLE OF THE RULE’S STEP, or the pot freezes silently', () => {
    expect(JACKPOT_GROWTH_PER_DAY % 25000).toBe(0);
    expect(JACKPOT_GROWTH_PER_DAY).toBeGreaterThan(0);
  });

  it('reaches the ceiling in a length of time somebody could live through', () => {
    const days = (JACKPOT_CAP - JACKPOT_BASE) / JACKPOT_GROWTH_PER_DAY;
    expect(days).toBeGreaterThan(30);
    expect(days).toBeLessThan(400);
  });
});

describe('catching the pot up', () => {
  it('seeds a missing pot at the base', async () => {
    await growSlotsJackpotIfNeeded();
    expect(lastWrite()).toEqual({ kind: 'set', data: { amount: JACKPOT_BASE, lastGrowthDate: TODAY } });
  });

  it('adds one day’s growth for one missed day', async () => {
    h.doc = { amount: 2000000, lastGrowthDate: '2026-06-09' };
    await growSlotsJackpotIfNeeded();
    expect(lastWrite().data.amount).toBe(2000000 + JACKPOT_GROWTH_PER_DAY);
  });

  it('catches up several missed days in one write', async () => {
    h.doc = { amount: 2000000, lastGrowthDate: '2026-06-05' };
    await growSlotsJackpotIfNeeded();
    expect(lastWrite().data.amount).toBe(2000000 + JACKPOT_GROWTH_PER_DAY * 5);
  });

  it('never grows past the ceiling', async () => {
    h.doc = { amount: JACKPOT_CAP - 50000, lastGrowthDate: '2026-01-01' };
    await growSlotsJackpotIfNeeded();
    expect(lastWrite().data.amount).toBe(JACKPOT_CAP);
  });

  it('writes nothing once it is caught up', async () => {
    h.doc = { amount: 2000000, lastGrowthDate: TODAY };
    await growSlotsJackpotIfNeeded();
    expect(h.writes).toHaveLength(0);
  });

  it('writes nothing when it is already sitting at the ceiling', async () => {
    h.doc = { amount: JACKPOT_CAP, lastGrowthDate: '2026-01-01' };
    await growSlotsJackpotIfNeeded();
    expect(h.writes).toHaveLength(0);
  });
});

describe('a pot left below the base', () => {
  it('IS LIFTED STRAIGHT TO THE BASE', async () => {
    // The live case: the pot was at 450,000 when the base became a million.
    h.doc = { amount: 450000, lastGrowthDate: '2026-06-09' };
    await growSlotsJackpotIfNeeded();
    expect(lastWrite().data.amount).toBe(JACKPOT_BASE);
  });

  it('LIFTS IT EVEN WHEN THE DAY HAS ALREADY BEEN COUNTED', async () => {
    // The half that matters. Ordinary growth is gated on the date, so a pot
    // already grown today would have stayed under the base until tomorrow —
    // and the number on screen would have been below its advertised floor all
    // day. This is the one case that ignores the date, and the rule allows it:
    // setting the pot to exactly the base is permitted at any time.
    h.doc = { amount: 450000, lastGrowthDate: TODAY };
    await growSlotsJackpotIfNeeded();
    expect(lastWrite(), 'a below-base pot was left alone').toBeTruthy();
    expect(lastWrite().data.amount).toBe(JACKPOT_BASE);
  });

  it('writes EXACTLY the base, which is the only amount the rule takes', async () => {
    // Not base-plus-a-day's-growth, however tempting: the growth branch needs
    // the date to advance, and the reset branch needs the number to be exact.
    h.doc = { amount: 10, lastGrowthDate: TODAY };
    await growSlotsJackpotIfNeeded();
    expect(lastWrite().data.amount).toBe(JACKPOT_BASE);
  });

  it('leaves a pot that is already above the base to grow normally', async () => {
    h.doc = { amount: JACKPOT_BASE + 1, lastGrowthDate: '2026-06-09' };
    await growSlotsJackpotIfNeeded();
    expect(lastWrite().data.amount).toBe(JACKPOT_BASE + 1 + JACKPOT_GROWTH_PER_DAY);
  });

  it('does not fight itself once the lift has happened', async () => {
    h.doc = { amount: JACKPOT_BASE, lastGrowthDate: TODAY };
    await growSlotsJackpotIfNeeded();
    expect(h.writes).toHaveLength(0);
  });
});
