/**
 * adminReset.test.js — an admin clearing one player's Word Hunt day.
 *
 * The counterpart to Reset Golf Score, and the interesting part of it is what
 * it does NOT touch. The score document is progress; the fun-mode running
 * total on the user document is a payout ceiling, and the two live one field
 * apart. A reset that helpfully cleared both would turn "let them play the
 * daily board again" into "hand them a second day's worth of coins", which is
 * the same mistake adminResetTurtle was written to avoid with `ttAt`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';

const h = vi.hoisted(() => ({ deleted: [], wrote: [] }));

vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ col, id }),
  collection: (_db, name) => ({ name }),
  query: () => ({}), where: () => ({}), orderBy: () => ({}), limit: () => ({}),
  getDoc: async () => ({ exists: () => false, data: () => ({}) }),
  getDocs: async () => ({ docs: [] }),
  onSnapshot: () => () => {},
  setDoc: async () => {},
  deleteDoc: async (ref) => { h.deleted.push(`${ref.col}/${ref.id}`); },
  writeBatch: () => ({ delete: () => {}, commit: async () => {} }),
  updateDoc: async (ref, payload) => { h.wrote.push([`${ref.col}/${ref.id}`, payload]); },
  increment: (n) => ({ inc: n }),
  serverTimestamp: () => ({ ts: true }),
}));
vi.mock('../../../firebase', () => ({ db: {} }));
vi.mock('../../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../../utils/economy/coinLog', () => ({ logCoins: () => {} }));

const W = await import('../../../utils/daily/dailyWordHunt');

beforeEach(() => { h.deleted = []; h.wrote = []; });

describe('resetDailyWordHuntScore', () => {
  it('DELETES TODAY\'S SCORE, keyed the same way submitting one keys it', async () => {
    // The key is `${date}_${uid}`, and if this and submitDailyWordHuntScore
    // ever disagree the button silently deletes nothing and reports success —
    // which is a reset that does not reset.
    expect(await W.resetDailyWordHuntScore('someone')).toBe(true);
    expect(h.deleted).toEqual([`dailyWordHuntScores/${W.todayDateStr()}_someone`]);
  });

  it('TOUCHES NOTHING ON THE USER DOCUMENT', async () => {
    // whFunDate / whFunEarnedToday are the fun-mode daily allowance — a
    // ceiling, not progress. Clearing them would make being reset worth coins.
    await W.resetDailyWordHuntScore('someone');
    expect(h.wrote, 'it wrote to the user doc').toEqual([]);
    expect(h.deleted.some(d => d.startsWith('users/'))).toBe(false);

    const src = fs.readFileSync('src/utils/daily/dailyWordHunt.js', 'utf8');
    const fn = src.slice(src.indexOf('export async function resetDailyWordHuntScore'));
    expect(fn.slice(0, 300)).not.toMatch(/whFun|users|coins/);
  });

  it('clears only that one player, not the whole day', async () => {
    // resetAllDailyWordHuntScores is the other button and it is deliberately
    // separate — this one must never grow into it.
    await W.resetDailyWordHuntScore('someone');
    expect(h.deleted).toHaveLength(1);
  });

  it('is admin-allowed in the rules, not just in the button', () => {
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const from = rules.indexOf('match /dailyWordHuntScores/{docId}');
    const block = rules.slice(from, rules.indexOf('\n    }', from));
    expect(block).toMatch(/allow delete:[\s\S]*isAdminEmail\(\)/);
  });
});
