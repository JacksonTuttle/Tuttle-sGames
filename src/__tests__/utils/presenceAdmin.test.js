/**
 * presenceAdmin.test.js — the cut between "online", "just left" and gone.
 *
 * The panel's whole meaning is where these lines fall, and it takes the clock
 * as an argument so the lines can be checked exactly rather than by waiting.
 * Pinned to figures, not to the constants: a window of zero or a day would
 * both pass a test that only compared against RECENT_WINDOW_MS.
 */
import { describe, it, expect } from 'vitest';
import { splitByPresence, sortAccounts, sortBySignup, RECENT_WINDOW_MS } from '../../utils/social/presenceAdmin';

const T0 = 1_800_000_000_000;
const at = (secondsAgo) => ({ toMillis: () => T0 - secondsAgo * 1000, toDate: () => new Date(T0 - secondsAgo * 1000) });
const u = (uid, secondsAgo) => ({ uid, lastSeen: at(secondsAgo) });

describe('splitByPresence', () => {
  it('ONLINE IS UNDER TWO MINUTES, the same window the friends list uses', () => {
    const { online, recent } = splitByPresence([u('a', 119), u('b', 121)], T0);
    expect(online.map(x => x.uid)).toEqual(['a']);
    expect(recent.map(x => x.uid)).toEqual(['b']);
  });

  it('RECENT IS UNDER AN HOUR, and after that the account is not listed at all', () => {
    expect(RECENT_WINDOW_MS).toBe(60 * 60 * 1000);
    const { online, recent } = splitByPresence([u('a', 3599), u('b', 3601)], T0);
    expect(online).toEqual([]);
    expect(recent.map(x => x.uid)).toEqual(['a']);
  });

  it('SORTS EACH LIST NEWEST FIRST, whatever order the snapshot came in', () => {
    const { online, recent } = splitByPresence([u('c', 90), u('a', 5), u('b', 30), u('z', 3000), u('y', 200)], T0);
    expect(online.map(x => x.uid)).toEqual(['a', 'b', 'c']);
    expect(recent.map(x => x.uid)).toEqual(['y', 'z']);
  });

  it('SKIPS AN ACCOUNT WITH NO HEARTBEAT, rather than calling it online since 1970', () => {
    const { online, recent } = splitByPresence([{ uid: 'new', lastSeen: null }, u('a', 5)], T0);
    expect(online.map(x => x.uid)).toEqual(['a']);
    expect(recent).toEqual([]);
  });

  it('sortAccounts: MOST RECENTLY SEEN FIRST, never-seen last by name, and the input untouched', () => {
    const input = [
      { uid: 'n2', displayName: 'Zed', lastSeen: null },
      { uid: 'b', displayName: 'B', lastSeen: at(60) },
      { uid: 'n1', displayName: 'Amy', lastSeen: null },
      { uid: 'a', displayName: 'A', lastSeen: at(5) },
    ];
    const copy = [...input];
    expect(sortAccounts(input).map(x => x.uid)).toEqual(['a', 'b', 'n1', 'n2']);
    expect(input, 'sorted the caller\'s array in place').toEqual(copy);
  });

  it('MOVES WITH THE CLOCK: the same snapshot, a minute later', () => {
    const snap = [u('a', 100)];
    expect(splitByPresence(snap, T0).online).toHaveLength(1);
    expect(splitByPresence(snap, T0 + 60_000).online).toHaveLength(0);
    expect(splitByPresence(snap, T0 + 60_000).recent).toHaveLength(1);
  });
});

describe('sortBySignup — who is NEW, which is not who is around', () => {
  /**
   * "Can we also add a thing for an admin only of it shows who has all signed
   * up? And sort it from recent to least recent?"
   *
   * The panel already had an accounts tab, ordered by last seen, and that
   * cannot answer this: somebody who joined in June and plays every night
   * sits at the top of it, while an account made this morning that has not
   * come back sits near the bottom. Different question, different order.
   */
  const joined = (uid, secondsAgo, displayName = uid) => ({
    uid, displayName, joinedAt: at(secondsAgo),
  });

  it('PUTS THE NEWEST SIGNUP FIRST', () => {
    // Sabotage: sort ascending and this fails; sort by lastSeen (which these
    // fixtures deliberately do not carry) and everything collapses to one
    // order, which the undated case below catches.
    const rows = sortBySignup([joined('old', 9000), joined('newest', 10), joined('mid', 500)]);
    expect(rows.map(r => r.uid)).toEqual(['newest', 'mid', 'old']);
  });

  it('IS A DIFFERENT ORDER FROM "most recently seen", which is the whole point', () => {
    // A founder who joined first and was here a second ago, against somebody
    // who signed up today and has not been back. Each list leads with the
    // other one's last row.
    const founder = { uid: 'founder', displayName: 'Jackson', joinedAt: at(9_000_000), lastSeen: at(5) };
    const newcomer = { uid: 'newcomer', displayName: 'Zoe', joinedAt: at(600), lastSeen: at(80_000) };
    expect(sortBySignup([founder, newcomer]).map(r => r.uid)).toEqual(['newcomer', 'founder']);
    expect(sortAccounts([founder, newcomer]).map(r => r.uid)).toEqual(['founder', 'newcomer']);
  });

  it('SENDS AN UNDATED ACCOUNT TO THE END, never to the top and never to 1970', () => {
    /**
     * An account that has not opened the app since `joinedAt` shipped has no
     * stamp. lastSeenMillis reports 0 for that, so a plain descending sort
     * would be fine but an ascending one — or any sort that treated 0 as a
     * real date — would lead the list with the accounts it knows least about.
     * They go last, by name, and the screen says the date is not recorded.
     */
    const rows = sortBySignup([
      { uid: 'z', displayName: 'Zoe', joinedAt: null },
      joined('new', 10),
      { uid: 'b', displayName: 'Ben', joinedAt: null },
    ]);
    expect(rows.map(r => r.uid)).toEqual(['new', 'b', 'z']);
  });

  it('does not mutate what it was handed', () => {
    // The same array backs the All-accounts tab, which is sorted the other
    // way; sorting in place would reorder the tab beside it.
    const input = [joined('a', 9000), joined('b', 10)];
    sortBySignup(input);
    expect(input.map(r => r.uid)).toEqual(['a', 'b']);
  });
});
