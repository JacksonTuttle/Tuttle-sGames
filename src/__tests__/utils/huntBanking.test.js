/**
 * huntBanking.test.js — the hunt's coins actually reach the balance.
 *
 * THE BUG THIS WAS WRITTEN FOR, reported by a player as "every time I hit 10 or
 * more coins on the hunt mode it just disappears… definitely is not going into
 * my account".
 *
 * The rule that guards a hunt claim demands a RUNNING TOTAL that matches:
 *
 *     after.tgEarnedToday == before.tgEarnedToday + (coins paid)
 *
 * on any claim that keeps the same date. The client computes the left-hand side
 * as `earnedToday(user) + pay`, where `user` is the live user document handed
 * down from the screen — so the whole thing rests on that document actually
 * carrying `tgDate` and `tgEarnedToday`.
 *
 * It did not. `listenUserCoins` projected the snapshot down to three fields —
 * coins, lastBonusDate, bonusStreak — and dropped everything else on the floor.
 * So `earnedToday(user)` returned 0 for ever, and:
 *
 *   · THE FIRST claim of the day was allowed, because before.tgDate was
 *     yesterday, so the rule's own prevEarned was 0 too and the two agreed.
 *   · EVERY LATER CLAIM was refused, because the rule saw the total it had just
 *     stored and the client sent `0 + pay` again. The bank swallows failures on
 *     purpose, so nothing said a word.
 *   · AND THE SCREEN read the same dead field, so "Earned today" was only ever
 *     the un-banked pile — which the fifteen-second timer resets to zero. That
 *     is the disappearing the player saw, once every fifteen seconds, at
 *     roughly ten coins a time on a rank-1 tiger.
 *
 * One dropped field, three symptoms, no error anywhere.
 *
 * These tests drive the real chain — a stored document, the listener's
 * projection, the claim — rather than hand-built inputs, because hand-built
 * inputs are exactly what hid this: every existing rules test seeds
 * `tgEarnedToday` itself, so the rule was well covered and the number the
 * client sends it was covered nowhere.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  /** The stored user document, as the server would hold it. */
  user: {},
  /** Every listener the code under test attached, so a write can push. */
  listeners: [],
  writes: [],
}));

const TODAY = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ col, id }),
  getDoc: async (ref) => ({
    exists: () => ref.col === 'users',
    data: () => ({ ...h.user }),
  }),
  setDoc: async () => {},
  updateDoc: async (ref, data) => {
    h.writes.push({ col: ref.col, data });
    if (ref.col !== 'users') return;
    // Apply it the way the server would, so the NEXT claim sees the result —
    // the whole failure was a second claim computed from a document that had
    // not moved.
    for (const [k, v] of Object.entries(data)) {
      h.user[k] = v && v.__inc != null ? (h.user[k] || 0) + v.__inc : v;
    }
    // Latency compensation: a local write reaches the local listener at once.
    h.listeners.forEach(cb => cb({ exists: () => true, data: () => ({ ...h.user }) }));
  },
  increment: (n) => ({ __inc: n }),
  serverTimestamp: () => new Date(),
  onSnapshot: (_ref, next) => {
    h.listeners.push(next);
    next({ exists: () => true, data: () => ({ ...h.user }) });
    return () => {};
  },
}));

const { claimCoins, earnedToday, todayKey, MAX_DAILY } = await import('../../utils/turtle/tiger');
const { listenUserCoins } = await import('../../utils/economy/coins');

const cub = () => ({ huntName: 'Rajah', huntPower: 1, huntSpeed: 1, huntFury: 1 });
const maxed = () => ({ huntName: 'Rajah', huntPower: 10, huntSpeed: 10, huntFury: 10 });

/** The user document exactly as the screen receives it — through the listener,
 *  not read straight out of storage. That indirection IS the bug. */
function asTheScreenSeesIt() {
  let seen = null;
  const stop = listenUserCoins('me', d => { seen = d; });
  stop();
  return seen;
}

const userWrites = () => h.writes.filter(w => w.col === 'users');

beforeEach(() => {
  h.user = { coins: 500 };
  h.listeners = [];
  h.writes = [];
});

describe('what the screen is given to work with', () => {
  it('KNOWS WHAT THE HUNT HAS ALREADY EARNED TODAY', () => {
    // The dropped field, on its own. Everything else in this file is a
    // consequence of this one line coming back undefined.
    h.user = { coins: 500, tgDate: TODAY, tgEarnedToday: 4200 };
    expect(earnedToday(asTheScreenSeesIt())).toBe(4200);
  });

  it('still normalises the coin fields it was written for', () => {
    h.user = { coins: 900, lastBonusDate: '2026-08-16', bonusStreak: 3 };
    const d = asTheScreenSeesIt();
    expect(d.coins).toBe(900);
    expect(d.lastBonusDate).toBe('2026-08-16');
    expect(d.bonusStreak).toBe(3);
  });

  it('gives a missing document sane numbers rather than undefined', () => {
    h.user = {};
    const d = asTheScreenSeesIt();
    expect(typeof d.coins).toBe('number');
    expect(d.bonusStreak).toBe(0);
    expect(earnedToday(d)).toBe(0);
  });
});

describe('banking a pile, twice, the way a session actually does', () => {
  it('CARRIES THE RUNNING TOTAL FORWARD — the rule refuses a claim that does not', async () => {
    // The reported bug, end to end. Two banks fifteen seconds apart, each
    // computed from the document as the screen had it at the time.
    const paid1 = await claimCoins('me', cub(), 10, asTheScreenSeesIt(), 8);
    const paid2 = await claimCoins('me', cub(), 12, asTheScreenSeesIt(), 9);
    expect(paid1).toBe(10);
    expect(paid2).toBe(12);

    const [first, second] = userWrites();
    expect(first.data.tgEarnedToday).toBe(10);
    // Not 12. The rule computes prevEarned from what it stored a moment ago,
    // and a client that sends 12 here is refused and loses the pile.
    expect(second.data.tgEarnedToday).toBe(22);
  });

  it('keeps the total equal to the sum of everything paid, over a long session', async () => {
    // A real session is dozens of these, not two.
    let total = 0;
    for (let i = 0; i < 40; i += 1) {
      total += await claimCoins('me', cub(), 10, asTheScreenSeesIt(), 8);
    }
    expect(total).toBe(400);
    expect(h.user.coins).toBe(500 + 400);
    expect(h.user.tgEarnedToday).toBe(400);
  });

  it('SATISFIES THE RULE’S OWN ARITHMETIC on every single write', async () => {
    // Stated as the rule states it, because this is the clause that was being
    // broken: on a same-date claim the new total must be the old one plus
    // exactly what this write paid.
    const seen = [];
    for (let i = 0; i < 6; i += 1) {
      const before = { date: h.user.tgDate, earned: h.user.tgEarnedToday || 0, coins: h.user.coins };
      const pay = await claimCoins('me', maxed(), 700, asTheScreenSeesIt(), 40);
      const w = userWrites()[i].data;
      seen.push({ before, pay, w });
    }
    for (const { before, pay, w } of seen) {
      const sameDay = before.date === w.tgDate;
      const prevEarned = sameDay ? before.earned : 0;
      expect(w.tgEarnedToday).toBe(prevEarned + pay);
      expect(w.tgEarnedToday).toBeLessThanOrEqual(MAX_DAILY);
    }
  });

  it('starts the count again when the date has rolled over', async () => {
    h.user = { coins: 500, tgDate: '2026-01-01', tgEarnedToday: 29000 };
    const pay = await claimCoins('me', cub(), 10, asTheScreenSeesIt(), 8);
    expect(pay).toBe(10);
    const [w] = userWrites();
    expect(w.data.tgDate).toBe(todayKey());
    expect(w.data.tgEarnedToday).toBe(10);
  });

  it('STOPS AT THE DAY’S BUDGET instead of writing a claim the rule would refuse', async () => {
    // A rank-1 tiger is worth 600 a day. Sixty banks of 20 is more than that,
    // and the overflow has to be refused by the CLIENT — a claim past the
    // ceiling is denied outright, which would cost the player the good coins
    // in the same pile.
    let total = 0;
    for (let i = 0; i < 60; i += 1) {
      total += await claimCoins('me', cub(), 20, asTheScreenSeesIt(), 8);
    }
    expect(total).toBe(600);
    expect(h.user.tgEarnedToday).toBe(600);
    // And once it is spent, nothing is written at all.
    const before = userWrites().length;
    expect(await claimCoins('me', cub(), 20, asTheScreenSeesIt(), 8)).toBe(0);
    expect(userWrites()).toHaveLength(before);
  });
});
