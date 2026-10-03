/**
 * signupDate.test.js — every account learns the day it was made.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "Can we also add a thing for an admin only of it shows who has all signed
 * up? And sort it from recent to least recent?"
 *
 * Nothing in `users/{uid}` knew. The documents carried a last-seen heartbeat
 * and nothing about the day they began, so the nearest answer the admin panel
 * could give was "most recently seen" — which puts a cousin who joined in
 * June above somebody who signed up this morning and has not come back.
 *
 * ── THE PART THAT IS EASY TO GET WRONG ──────────────────────────────────────
 *
 * The stamp is `user.metadata.creationTime`, which Firebase Auth keeps for
 * every account and hands to that account's own client. NOT `serverTimestamp`
 * at the moment of first noticing — that would have claimed the entire family
 * signed up on the day this shipped, a lie that gets more convincing with
 * age. These cases are mostly about that distinction and about the write
 * happening exactly once.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ writes: [], doc: null }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('firebase/firestore', async (io) => ({
  ...(await io()),
  doc: (_db, ...segs) => segs.join('/'),
  getDoc: async () => ({ exists: () => h.doc !== null, data: () => h.doc }),
  setDoc: async (ref, data, opts) => { h.writes.push({ ref, data, opts }); },
  serverTimestamp: () => 'SERVER_NOW',
  arrayUnion: vi.fn(), arrayRemove: vi.fn(), increment: vi.fn(),
}));

const { syncDisplayName } = await import('../../utils/social/friends');

/** 2026-06-01T12:00:00Z, the shape Firebase Auth actually hands back. */
const CREATED = 'Mon, 01 Jun 2026 12:00:00 GMT';
const CREATED_MS = Date.parse(CREATED);
const user = (over = {}) => ({
  uid: 'u1', displayName: 'Jackson', metadata: { creationTime: CREATED }, ...over,
});

beforeEach(() => { h.writes = []; h.doc = null; });

describe('the signup stamp', () => {
  it('IS THE ACCOUNT\'S REAL CREATION TIME, not the moment we noticed it', async () => {
    /**
     * The whole value of the list. Sabotage: write serverTimestamp() here and
     * this fails — and the admin panel would have shown every long-standing
     * account as having signed up today.
     */
    h.doc = null;                                  // a brand new document
    await syncDisplayName(user());
    const written = h.writes.at(-1).data;
    expect(written.joinedAt, 'no signup date was written at all').toBeTruthy();
    expect(written.joinedAt.getTime?.(), 'the stamp is not the account\'s own creation time')
      .toBe(CREATED_MS);
    expect(written.joinedAt, 'a server stamp was used instead of the real date')
      .not.toBe('SERVER_NOW');
  });

  it('BACKFILLS AN ACCOUNT THAT EXISTED BEFORE THE FIELD DID', async () => {
    /**
     * The case that decides whether the list covers the family or only the
     * people who happen to change their name afterwards. On every app start
     * after the first the display name already matches, so the branch that
     * writes it never runs — and for an old account that is the ONLY branch
     * there was.
     *
     * Sabotage: put the stamp only in the rename branch and this fails while
     * the case above still passes.
     */
    h.doc = { displayName: 'Jackson' };            // name already correct, no joinedAt
    await syncDisplayName(user());
    expect(h.writes, 'an existing account was never given a signup date').toHaveLength(1);
    expect(h.writes[0].data.joinedAt.getTime()).toBe(CREATED_MS);
    expect(Object.keys(h.writes[0].data), 'the backfill wrote more than the stamp')
      .toEqual(['joinedAt']);
  });

  it('IS WRITTEN ONCE, not on every app start', async () => {
    // One write per account ever, rather than one per launch. An account that
    // has the field is left alone entirely.
    h.doc = { displayName: 'Jackson', joinedAt: { toMillis: () => CREATED_MS } };
    await syncDisplayName(user());
    expect(h.writes, 'the stamp was rewritten on an ordinary app start').toEqual([]);
  });

  it('NEVER OVERWRITES ONE THAT IS ALREADY THERE, even a wrong-looking one', async () => {
    // `in`, not a truthiness check. A document whose joinedAt is null has
    // been answered once and must not be re-answered every launch.
    h.doc = { displayName: 'Jackson', joinedAt: null };
    await syncDisplayName(user());
    expect(h.writes).toEqual([]);
  });

  it('SURVIVES AN ACCOUNT WITH NO CREATION TIME, rather than writing a bad date', async () => {
    /**
     * `Date.parse('')` is NaN, and `new Date(NaN)` is an Invalid Date, which
     * Firestore would take and the panel would render as nonsense. Better to
     * have no stamp — the screen says "not recorded yet" and the next launch
     * on a client that does know will fill it.
     */
    h.doc = { displayName: 'Jackson' };
    await syncDisplayName(user({ metadata: {} }));
    expect(h.writes, 'an unparseable creation time still produced a write').toEqual([]);

    h.doc = null;
    await syncDisplayName(user({ metadata: { creationTime: 'not a date' } }));
    expect('joinedAt' in h.writes.at(-1).data, 'an Invalid Date was written').toBe(false);
    // and the account is still created with its starting balance
    expect(h.writes.at(-1).data.coins).toBeGreaterThan(0);
  });

  it('does not disturb the balance seeding it shares a write with', async () => {
    // A profile is born with a balance, and only on creation — the note in
    // syncDisplayName explains what a missing `coins` field costs a new
    // account's first daily bonus.
    h.doc = null;
    await syncDisplayName(user());
    expect(h.writes.at(-1).data.coins, 'a new account lost its starting coins').toBeGreaterThan(0);

    h.writes = [];
    h.doc = { displayName: 'Old Name', coins: 99999 };
    await syncDisplayName(user());
    expect('coins' in h.writes.at(-1).data, 'a returning player was reseeded to 100').toBe(false);
  });
});
