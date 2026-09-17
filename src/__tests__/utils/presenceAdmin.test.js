/**
 * presenceAdmin.test.js — the cut between "online", "just left" and gone.
 *
 * The panel's whole meaning is where these lines fall, and it takes the clock
 * as an argument so the lines can be checked exactly rather than by waiting.
 * Pinned to figures, not to the constants: a window of zero or a day would
 * both pass a test that only compared against RECENT_WINDOW_MS.
 */
import { describe, it, expect } from 'vitest';
import { splitByPresence, sortAccounts, RECENT_WINDOW_MS } from '../../utils/social/presenceAdmin';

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
