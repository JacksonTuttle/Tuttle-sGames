/**
 * challengePin.test.js — the day's three, once chosen, do not move.
 *
 * dailyChallenges() is a pure function of (date, catalogue, admin edits). That
 * reads like a virtue and was in fact the bug: change any input and TODAY
 * changes with it, immediately, for everyone. Shipping the Daily Racer ladders
 * grew each difficulty's pool from 100 to 108 and reshuffled the rotation
 * mid-afternoon; retiering one challenge from the admin panel does the same.
 *
 * Progress is stored against a challenge ID, so a swap doesn't merely change
 * the goal — it strands whatever you had already done.
 *
 * The day is therefore PINNED: the first client to open the app on a date
 * writes the three ids down, and everyone reads them back after that. These
 * tests are about that promise and nothing else.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';

const h = vi.hoisted(() => ({ days: {}, writes: [], failWrite: false }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ col, id }),
  getDoc: async (ref) => {
    const data = ref.col === 'challengeDays' ? h.days[ref.id] : undefined;
    return { exists: () => !!data, data: () => data };
  },
  setDoc: async (ref, data) => {
    if (h.failWrite) throw new Error('denied');
    h.writes.push({ id: ref.id, data });
    if (ref.col === 'challengeDays') h.days[ref.id] = data;
  },
  getDocs: async () => ({ docs: [] }),
  deleteDoc: async () => {},
  collection: (_db, name) => ({ name }),
  serverTimestamp: () => ({ __ts: true }),
}));

const { resolveDayChallenges } = await import('../../utils/daily/challengeAdmin');
const { dailyChallenges, BASE_CHALLENGES, CHALLENGE_TIER_IDS } =
  await import('../../utils/daily/challenges');

const DATE = '2026-08-12';

beforeEach(() => { h.days = {}; h.writes = []; h.failWrite = false; });

describe('pinning the day', () => {
  it('pins the computed three the first time anyone looks', async () => {
    const day = await resolveDayChallenges(DATE, {});
    const expected = dailyChallenges(DATE, {});
    for (const tier of CHALLENGE_TIER_IDS) {
      expect(day[tier].id).toBe(expected[tier].id);
    }
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0].id).toBe(DATE);
  });

  it('reads the pin back instead of recomputing', async () => {
    await resolveDayChallenges(DATE, {});
    h.writes = [];
    await resolveDayChallenges(DATE, {});
    expect(h.writes, 'pinned twice — the second look recomputed').toHaveLength(0);
  });

  it('HOLDS THE DAY when the catalogue grows underneath it', async () => {
    // The actual reported bug. Pin the day, then hand the resolver a much
    // bigger pool — the same shape as shipping a new batch of challenges at
    // lunchtime — and the day must not budge.
    const before = await resolveDayChallenges(DATE, {});

    const extra = Array.from({ length: 60 }, (_, i) => ({
      id: `extra_${i}`, tier: CHALLENGE_TIER_IDS[i % 3],
      metric: 'golfHoles', target: 1 + i, text: `Play ${1 + i} holes of golf`,
    }));
    // Sanity: that pool really would have produced a different day.
    const recomputed = dailyChallenges(DATE, { extra });
    const moved = CHALLENGE_TIER_IDS.filter(t => recomputed[t].id !== before[t].id);
    expect(moved.length, 'the bigger pool computes the same day — test proves nothing')
      .toBeGreaterThan(0);

    const after = await resolveDayChallenges(DATE, { extra });
    for (const tier of CHALLENGE_TIER_IDS) {
      expect(after[tier].id, `${tier} moved mid-day`).toBe(before[tier].id);
    }
  });

  it('holds the day when an admin retiers a challenge', async () => {
    const before = await resolveDayChallenges(DATE, {});
    // Move the day's own Easy challenge to Hard — the most disruptive edit
    // available, and one an admin can make with two taps.
    const retier = { [before.uncommon.id]: 'legendary' };
    const after = await resolveDayChallenges(DATE, { retier });
    expect(after.uncommon.id).toBe(before.uncommon.id);
    expect(after.legendary.id).toBe(before.legendary.id);
  });

  it('gives every day its own pin', async () => {
    const a = await resolveDayChallenges('2026-08-12', {});
    const b = await resolveDayChallenges('2026-08-13', {});
    expect(Object.keys(h.days).sort()).toEqual(['2026-08-12', '2026-08-13']);
    // Different days should not be identical sets — that would mean the pin
    // was keyed on something other than the date.
    expect(CHALLENGE_TIER_IDS.some(t => a[t].id !== b[t].id)).toBe(true);
  });
});

describe('when the pin cannot be used', () => {
  it('falls back to the computed day rather than showing nothing', async () => {
    h.days[DATE] = { uncommon: 'no_such_challenge', rare: 'x', legendary: 'y' };
    const day = await resolveDayChallenges(DATE, {});
    const expected = dailyChallenges(DATE, {});
    for (const tier of CHALLENGE_TIER_IDS) expect(day[tier].id).toBe(expected[tier].id);
  });

  it('falls back when only PART of the pin resolves', async () => {
    // Two challenges and a gap reads as a bug; the stock rotation does not.
    const real = dailyChallenges(DATE, {});
    h.days[DATE] = {
      uncommon: real.uncommon.id, rare: 'gone_from_the_catalogue', legendary: real.legendary.id,
    };
    const day = await resolveDayChallenges(DATE, {});
    for (const tier of CHALLENGE_TIER_IDS) expect(day[tier]).toBeTruthy();
  });

  it('still shows a day when the pin cannot be written at all', async () => {
    h.failWrite = true;
    const day = await resolveDayChallenges(DATE, {});
    for (const tier of CHALLENGE_TIER_IDS) expect(day[tier]).toBeTruthy();
  });
});

describe('what the rules allow', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  const block = rules.slice(rules.indexOf('match /challengeDays/{date}'));

  it('lets a player pin a day only once, and never rewrite one', () => {
    expect(block.slice(0, 1200)).toContain('allow create:');
    expect(block.slice(0, 1200)).toMatch(/allow update, delete: if isAdminEmail\(\);/);
  });

  it('stamps the pin with server time, so it cannot be backdated', () => {
    expect(block.slice(0, 1200)).toContain("request.resource.data.get('pinnedAt', timestamp.date(1970, 1, 1)) == request.time");
  });

  it('accepts nothing but the three ids and the stamp', () => {
    expect(block.slice(0, 1200)).toContain(
      "keys().hasOnly(['uncommon', 'rare', 'legendary', 'pinnedAt'])");
  });
});

describe('the catalogue itself is unchanged by any of this', () => {
  it('still holds every built-in challenge', () => {
    expect(BASE_CHALLENGES.length).toBeGreaterThan(300);
  });
});
