/**
 * newProfile.test.js — the very first write to a new player's document.
 *
 * syncDisplayName runs on every app start and is, for a brand-new account, the
 * FIRST thing ever written to `users/{uid}` — nothing else creates one. That
 * makes it the shape a new profile is born in, and it was born without a
 * balance.
 *
 * WHY A MISSING FIELD IS NOT THE SAME AS A HUNDRED COINS. Every payout clause
 * in firestore.rules is written against `before.get('coins', 100)` — a missing
 * balance reads as a hundred to the RULE. But `increment` treats a missing
 * field as ZERO, so the client commits the payout alone and the rule refuses a
 * write that is short by exactly a hundred.
 *
 * It reached a player as a new Google account that could not claim its daily
 * bonus, on the first screen it ever saw, told to check a connection that was
 * fine. Whether it happened at all came down to which of two writes landed
 * first — syncDisplayName's, or the bonus claim's own recovery path, which
 * creates the document WITH a balance and would have been fine.
 *
 * So a profile now arrives with a balance, and this file is what says so.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ doc: null, writes: [] }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false, isGuestProfile: () => false }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ _col: col, _id: id }),
  getDoc: async () => ({ exists: () => h.doc !== null, data: () => h.doc || {} }),
  setDoc: async (ref, data, opts) => { h.writes.push({ ref, data, opts }); },
  updateDoc: vi.fn(), deleteDoc: vi.fn(), onSnapshot: vi.fn(),
  collection: vi.fn(), query: vi.fn(), where: vi.fn(), limit: vi.fn(),
  orderBy: vi.fn(), getDocs: async () => ({ docs: [] }), addDoc: vi.fn(),
  serverTimestamp: () => 'TS', increment: (n) => ({ _inc: n }),
  arrayUnion: (...v) => ({ _union: v }), arrayRemove: (...v) => ({ _rm: v }),
  writeBatch: () => ({ set: vi.fn(), update: vi.fn(), delete: vi.fn(), commit: vi.fn() }),
  runTransaction: vi.fn(),
  documentId: vi.fn(),
}));

const { syncDisplayName } = await import('../../utils/social/friends');
const { STARTING_COINS } = await import('../../utils/economy/coins');

const user = { uid: 'u1', displayName: 'New Player', email: 'new@example.com' };

beforeEach(() => { h.doc = null; h.writes = []; });

describe('the first write to a new profile', () => {
  it('GIVES IT A BALANCE', () => {
    // Without this the document exists with a name and nothing else, and every
    // payout clause in the rules refuses the first write that tries to pay it.
    h.doc = null;
    return syncDisplayName(user).then(() => {
      expect(h.writes, 'nothing was written for a brand-new account').toHaveLength(1);
      expect(h.writes[0].data.coins, 'a new profile is born with no balance')
        .toBe(STARTING_COINS);
      expect(h.writes[0].data.displayName).toBe('New Player');
    });
  });

  it('STARTS AT EXACTLY WHAT THE RULES ALLOW', () => {
    // The create clause is `coins == 100`. A different number here is a new
    // account that cannot write its own profile at all.
    h.doc = null;
    return syncDisplayName(user).then(() => {
      expect(h.writes[0].data.coins).toBe(100);
    });
  });

  it('NEVER TOUCHES THE BALANCE OF AN ACCOUNT THAT ALREADY EXISTS', () => {
    // The dangerous half. Seeding on every sync would hand a returning player
    // a hundred coins and delete whatever they had — on every app start.
    h.doc = { displayName: 'Old Name', coins: 48000 };
    return syncDisplayName(user).then(() => {
      expect(h.writes).toHaveLength(1);
      expect(h.writes[0].data, 'it rewrote the balance of an existing player')
        .not.toHaveProperty('coins');
      expect(h.writes[0].data.displayName).toBe('New Player');
    });
  });

  it('does not touch a profile whose name already matches', () => {
    h.doc = { displayName: 'New Player', coins: 300 };
    return syncDisplayName(user).then(() => expect(h.writes).toHaveLength(0));
  });

  it('leaves an admin rename alone', () => {
    h.doc = { displayName: 'Renamed By Admin', adminRenamed: true, coins: 300 };
    return syncDisplayName(user).then(() => expect(h.writes).toHaveLength(0));
  });

  it('falls back to the email prefix when a provider sends no name', () => {
    // Google always sends one; Apple sends one only on the first authorisation
    // and email signups set it themselves. Something has to be written either
    // way, because this is also what creates the balance.
    h.doc = null;
    return syncDisplayName({ uid: 'u2', email: 'someone@example.com' }).then(() => {
      expect(h.writes[0].data.displayName).toBe('someone');
      expect(h.writes[0].data.coins).toBe(STARTING_COINS);
    });
  });
});
