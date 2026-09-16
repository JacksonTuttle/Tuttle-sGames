/**
 * accountDeletion.test.js — deleting an account really deletes it.
 *
 * ── WHY THIS IS NOT AN ORDINARY FEATURE TEST ────────────────────────────────
 *
 * A deletion that half-works and reports success is worse than one that fails
 * loudly: the person walks away believing they are gone, and the thing they
 * asked to have removed is still there. So what is checked here is less "does
 * it delete" than "can it ever claim to have deleted something it did not".
 *
 * The rules half — that these deletes are permitted for their owner and refused
 * for everybody else — is in src/__tests__/rules/firestoreRules.test.js against
 * the real emulator. This half is about the order, the reporting, and the
 * privacy policy still describing what the code actually does.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';

const h = vi.hoisted(() => ({
  deleted: [],          // every doc path a delete was attempted on
  authDeletedAt: -1,    // how many deletes had happened when the user went
  authThrows: null,
  failNextGetDocs: false,
  docsByCollection: {},
}));

vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me' } },
}));

vi.mock('firebase/auth', () => ({
  deleteUser: vi.fn(async () => {
    // The FIRST call is the one that matters. Recording the last one hid a
    // sabotage that deleted the auth user up front and again at the end: the
    // second call overwrote the evidence and the order test passed.
    if (h.authDeletedAt < 0) h.authDeletedAt = h.deleted.length;
    if (h.authThrows) throw h.authThrows;
  }),
}));

vi.mock('firebase/firestore', () => {
  const ref = (path) => ({ path });
  return {
    collection: (_db, ...parts) => ref(parts.join('/')),
    doc: (_db, ...parts) => ref(parts.join('/')),
    query: (r) => r,
    where: (field, op, value) => ({ field, op, value }),
    getDocs: async (r) => {
      // Driven by a flag rather than mockImplementationOnce: the functions in
      // this factory are plain functions, not vi.fn()s, so there is nothing for
      // vi.mocked() to reach into. The first version of this test tried and
      // silently did not simulate a failure at all.
      if (h.failNextGetDocs) { h.failNextGetDocs = false; throw new Error('offline'); }
      const ids = h.docsByCollection[r.path] || [];
      return { docs: ids.map(id => ({ id, ref: ref(`${r.path}/${id}`) })) };
    },
    deleteDoc: async (r) => { h.deleted.push(r.path); },
    writeBatch: () => {
      const pending = [];
      return {
        delete: (r) => pending.push(r.path),
        commit: async () => { h.deleted.push(...pending); },
      };
    },
  };
});

const { deleteAccount, OWNED_BY_UID, KEYED_BY_UID, SHARED_WITH_ONE_OTHER, TWO_SIDED } =
  await import('../../utils/account/deleteAccount');

beforeEach(() => {
  h.deleted = [];
  h.authDeletedAt = -1;
  h.authThrows = null;
  h.failNextGetDocs = false;
  // One row of the player's in every collection that can hold one.
  h.docsByCollection = {};
  for (const [name] of OWNED_BY_UID) h.docsByCollection[name] = ['row1'];
  for (const [name] of SHARED_WITH_ONE_OTHER) h.docsByCollection[name] = ['pair1'];
  for (const [name] of TWO_SIDED) h.docsByCollection[name] = ['req1'];
  h.docsByCollection['dmThreads/pair1/messages'] = ['m1', 'm2'];
});

describe('deleting an account', () => {
  it('CLEARS EVERY COLLECTION THAT CAN HOLD SOMETHING OF YOURS', async () => {
    await deleteAccount();
    const missed = [];
    for (const [name] of [...OWNED_BY_UID, ...SHARED_WITH_ONE_OTHER, ...TWO_SIDED]) {
      if (!h.deleted.some(p => p.startsWith(`${name}/`))) missed.push(name);
    }
    for (const name of KEYED_BY_UID) {
      if (!h.deleted.includes(`${name}/me`)) missed.push(name);
    }
    expect(missed, `nothing was deleted from: ${missed.join(', ')}`).toEqual([]);
  });

  it('TAKES THE MESSAGES INSIDE A DM THREAD, not just the thread', async () => {
    // Messages are a subcollection. Deleting the thread document alone leaves
    // them in the database with no parent anybody can reach — invisible, and
    // permanent, which is the worst of both.
    await deleteAccount();
    expect(h.deleted).toContain('dmThreads/pair1/messages/m1');
    expect(h.deleted).toContain('dmThreads/pair1/messages/m2');
  });

  it('DELETES THE SIGN-IN LAST — every rule above needs that identity', async () => {
    // Delete the auth user first and the client instantly loses permission to
    // delete anything else: the account becomes unreachable AND its data
    // becomes permanent, which is the exact opposite of what was asked.
    await deleteAccount();
    expect(h.authDeletedAt, 'the auth user was deleted before the data')
      .toBe(h.deleted.length);
    expect(h.deleted.length).toBeGreaterThan(10);
  });

  it('reports success only when the sign-in is actually gone', async () => {
    const { ok, failed } = await deleteAccount();
    expect(ok).toBe(true);
    expect(failed).toEqual([]);
  });

  it('DOES NOT CLAIM SUCCESS WHEN THE SIGN-IN SURVIVES', async () => {
    h.authThrows = Object.assign(new Error('nope'), { code: 'auth/requires-recent-login' });
    const { ok, failed } = await deleteAccount();
    expect(ok).toBe(false);
    expect(failed.join(' '), 'the one failure a person can act on is not explained')
      .toMatch(/sign in|sign-in|Sign out/i);
  });

  it('KEEPS GOING WHEN ONE COLLECTION FAILS, and says which', async () => {
    // A single unreachable collection must not leave the other twenty behind:
    // partial deletion is bad, but partial deletion that also stopped early is
    // worse, and the person can do nothing about either if it is not reported.
    h.failNextGetDocs = true;
    const { ok, failed } = await deleteAccount();
    expect(failed.length, 'a collection blew up and nothing was reported')
      .toBeGreaterThan(0);
    // AND IT MUST NOT REPORT SUCCESS. This is the case the other tests missed:
    // the sign-in went fine, so the early failure return is never reached, and
    // hard-coding `ok: true` at the end passed everything until this line.
    expect(ok, 'it claimed success while a collection had failed').toBe(false);
    expect(failed.join(' ')).toMatch(/offline/);
    // and the rest still went
    expect(h.deleted).toContain('users/me');
    expect(h.deleted.length).toBeGreaterThan(10);
  });

  it('does nothing at all when nobody is signed in', async () => {
    const { auth } = await import('../../firebase');
    const was = auth.currentUser;
    auth.currentUser = null;
    const { ok, failed } = await deleteAccount();
    auth.currentUser = was;
    expect(ok).toBe(false);
    expect(failed[0]).toMatch(/signed in/);
    expect(h.deleted).toEqual([]);
  });

  it('REFUSES A GUEST - there is no account to delete, and no stage runs', async () => {
    // "Make sure that a guest can not delete a guest account." A guest session
    // is anonymous; the rules let it write nothing but its own flag, so the
    // stages would only collect refusals and then delete the anonymous user,
    // which is what signing out already does. Settings hides the button; this
    // is the backstop under it.
    const { auth } = await import('../../firebase');
    const was = auth.currentUser;
    auth.currentUser = { uid: 'me', isAnonymous: true };
    const { ok, failed } = await deleteAccount();
    auth.currentUser = was;
    expect(ok).toBe(false);
    expect(failed[0]).toMatch(/guest/);
    expect(h.deleted, 'a stage ran for a guest').toEqual([]);
    expect(h.authDeletedAt, 'the anonymous auth user was deleted').toBe(-1);
  });
});

describe('the privacy policy still describes what the code does', () => {
  // The policy makes a promise about what deletion removes. Code changes and
  // prose does not, so this pins them together: a collection added to the
  // deletion list with nothing said about it in the policy fails here.
  // Whitespace collapsed, because JSX wraps prose across lines and a phrase
  // like "game invites" can arrive as "game\n          invites". The first run
  // of this reported the policy had not mentioned game invites, when it had.
  const policy = fs.readFileSync('src/pages/legal/PrivacyPolicy.jsx', 'utf8')
    .toLowerCase().replace(/\s+/g, ' ');

  /** What the policy calls each collection, in words a player would use. */
  const DESCRIBED_AS = {
    dailyGolfScores: 'golf',
    weeklyGolfScores: 'weekly',
    golfTournamentScores: 'tournament',
    dailyRacerTimes: 'time trial',
    dailyRacerBests: 'personal best',
    dailyRacerGhosts: 'ghost lap',
    dailyWordHuntScores: 'word hunt',
    friendCodes: 'friend code',
    clientErrors: 'error',
    coinLog: 'coin history',
    listings: 'listing',
    blocks: 'block list',
    friendships: 'friendship',
    dmThreads: 'message',
    friendRequests: 'friend request',
    gameInvites: 'game invite',
    turtles: 'turtle',
    bases: 'base',
    users: 'profile',
  };

  it('names every collection deletion clears', () => {
    const all = [
      ...OWNED_BY_UID.map(([n]) => n),
      ...SHARED_WITH_ONE_OTHER.map(([n]) => n),
      ...TWO_SIDED.map(([n]) => n),
      ...KEYED_BY_UID,
    ];
    const unexplained = all.filter((name) => {
      const phrase = DESCRIBED_AS[name];
      return !phrase || !policy.includes(phrase);
    });
    expect(unexplained,
      `the privacy policy does not mention what happens to: ${unexplained.join(', ')}.`
      + ' Either say so in the policy, or add the phrase to DESCRIBED_AS here.')
      .toEqual([]);
  });

  it('AND ADMITS WHAT SURVIVES, which is the part a policy is tempted to skip', () => {
    // A message you sent also exists in the other person's copy of the thread.
    // Saying "everything is deleted" would be simpler and untrue.
    expect(policy).toMatch(/friend&rsquo;s copy|friend's copy/);
    expect(policy).toContain('cannot be undone');
  });
});
