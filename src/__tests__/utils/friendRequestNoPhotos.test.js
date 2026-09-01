/**
 * friendRequestNoPhotos.test.js — a friend request carries names, never faces.
 *
 * ── WHY THIS IS WORTH ITS OWN FILE ──────────────────────────────────────────
 *
 * A friendRequest is written by an ordinary client under ordinary rules, so a
 * picture copied onto one is an UNMODERATED image shown next to a name. That
 * is the same hole CLAUDE.md calls the most player-harmful this app has had —
 * a message posted under somebody else's name and face — and it was closed
 * everywhere by making the screens look photos up from users/{uid}, which
 * another player cannot write.
 *
 * The note on sendFriendRequest records that fromPhotoURL and toPhotoURL were
 * removed. What it could not record is that TWO CALL SITES NEVER STOPPED
 * PASSING THEM. The daily-golf and Word Hunt leaderboards each still sent
 * `fromPhotoURL: me.photoURL || null` and `toPhotoURL: e.photoURL || null` into
 * a function that destructures four fields and ignores the rest.
 *
 * Nothing was broken — they were silently dropped. What made it worth fixing is
 * how it READ: two call sites that look like they denormalise a photo onto a
 * request, sitting next to a field that is "obviously being ignored". The next
 * person to tidy that up wires it in, and the hole is open again with a commit
 * message about consistency.
 *
 * So this file asserts the control at the only place that can enforce it — what
 * is actually WRITTEN — and separately walks the source so a caller cannot
 * start looking wrong again.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';

const added = [];
vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('firebase/firestore', () => ({
  collection: () => ({}),
  doc: (_db, col, id) => ({ col, id }),
  query: (...a) => a,
  where: (...a) => a,
  // Path-aware: the recipient exists and is not a guest, and the two are NOT
  // already friends. A blanket exists:true made the friendship lookup answer
  // "already friends", so sendFriendRequest returned before writing anything —
  // which reads exactly like the write being suppressed.
  getDoc: async (ref) => (ref?.col === 'friendships'
    ? { exists: () => false, data: () => null }
    : { exists: () => true, data: () => ({ displayName: 'Bo' }) }),
  getDocs: async () => ({ empty: true, docs: [] }),
  // setDoc, NOT addDoc: the request uses a deterministic id (fromUid_toUid) so
  // re-sending overwrites rather than duplicating. Watching addDoc caught
  // nothing and read as "the write was suppressed".
  addDoc: async (_c, data) => { added.push(data); return { id: 'req1' }; },
  setDoc: async (ref, data) => { if (ref?.col === 'friendRequests') added.push(data); },
  updateDoc: async () => {},
  deleteDoc: async () => {},
  onSnapshot: () => () => {},
  serverTimestamp: () => 'ts',
  arrayUnion: v => v,
  arrayRemove: v => v,
  documentId: () => 'id',
}));
vi.mock('../../utils/social/guest', () => ({
  isGuest: () => false, isGuestProfile: () => false, isGuestUid: async () => false,
}));

const { sendFriendRequest } = await import('../../utils/social/friends');

beforeEach(() => { added.length = 0; });

describe('what a friend request is allowed to carry', () => {
  it('WRITES NO PICTURE, even when the caller hands it one', () => {
    /**
     * The control itself. Callers are advice; what reaches Firestore is the
     * fact. Passing both photo fields is exactly what the two leaderboards
     * were doing, so this is the real call, not an invented one.
     */
    return sendFriendRequest({
      fromUid: 'ann', fromName: 'Ann', toUid: 'bo', toName: 'Bo',
      fromPhotoURL: 'https://example.com/ann.png',
      toPhotoURL: 'https://example.com/bo.png',
    }).then(() => {
      expect(added.length, 'no request was written at all').toBe(1);
      const keys = Object.keys(added[0]);
      for (const k of keys) {
        expect(k.toLowerCase(), `a friend request is carrying ${k}`)
          .not.toContain('photo');
      }
      expect(JSON.stringify(added[0]), 'a photo URL reached the document')
        .not.toMatch(/example\.com/);
    });
  });

  it('still carries the names it needs to be actionable', () => {
    // The other half. A request with nothing on it is not a fix — FriendsPage
    // has to be able to say who it is from before the profile loads.
    return sendFriendRequest({
      fromUid: 'ann', fromName: 'Ann', toUid: 'bo', toName: 'Bo',
    }).then(() => {
      expect(added[0]).toMatchObject({ fromUid: 'ann', toUid: 'bo' });
    });
  });
});

describe('no caller looks like it denormalises a face', () => {
  it('NO SCREEN PASSES A PHOTO FIELD INTO sendFriendRequest', () => {
    /**
     * The drift guard, and the reason this is a source scan rather than a unit
     * test. The function dropping the field is what makes it safe; a call site
     * passing it is what makes it look like a mistake worth "fixing". Both
     * leaderboards did, for as long as the field had been gone.
     *
     * Walking the source is the same trick gameLabels.test.js uses, for the
     * same reason: the two ends drift apart the moment nothing compares them.
     */
    const offenders = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
          walk(full);
        } else if (/\.jsx?$/.test(entry.name)) {
          const src = fs.readFileSync(full, 'utf8');
          for (const m of src.matchAll(/sendFriendRequest\(\{([\s\S]*?)\}\)/g)) {
            if (/photo/i.test(m[1])) offenders.push(full);
          }
        }
      }
    };
    walk('src');
    expect(offenders,
      'a screen is passing a photo into a friend request — it is dropped today, '
      + 'but it reads as a field somebody should wire up, and wiring it up puts '
      + 'an unmoderated image next to a name')
      .toEqual([]);
  });

  it('finds the call sites at all, so the scan cannot pass by matching nothing', () => {
    // The vacuous shape of the test above is a regex that stopped matching.
    let found = 0;
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
          walk(full);
        } else if (/\.jsx?$/.test(entry.name)) {
          found += [...fs.readFileSync(full, 'utf8')
            .matchAll(/sendFriendRequest\(\{([\s\S]*?)\}\)/g)].length;
        }
      }
    };
    walk('src');
    expect(found, 'the scan is no longer finding any call sites').toBeGreaterThan(4);
  });
});
