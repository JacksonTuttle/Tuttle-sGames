/**
 * onlineNow.test.jsx — the admin's "who is on right now", every account.
 *
 * Four things make the panel true rather than decorative, and each is a case:
 * it lists people who are NOT the admin's friends (the whole point); it draws
 * the line at the same two-minute window the friends list uses and files the
 * rest under the last hour; it drops a name when the heartbeat stops, without
 * waiting for another snapshot; and it says when the read was refused rather
 * than sitting on a spinner. Sabotage: cut on snapshot only and the clock case
 * fails; widen the window and the two-minute case fails.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, within } from '@testing-library/react';

const h = vi.hoisted(() => ({ users: [], cb: null, err: null }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'admin' } } }));
vi.mock('../../components/PlayerAvatar', () => ({ default: ({ name }) => <span className="pa">{name}</span> }));
vi.mock('../../utils/social/presenceAdmin', async (io) => ({
  ...(await io()),
  listenRecentlySeen: (cb) => { h.cb = cb; if (h.err) cb(null, h.err); else cb(h.users); return () => {}; },
}));

const { default: OnlineNow } = await import('../../components/OnlineNow');

const T0 = new Date('2026-09-17T03:00:00Z').getTime();
const seen = (secondsAgo) => ({ toDate: () => new Date(T0 - secondsAgo * 1000) });
const user = (uid, displayName, secondsAgo, extra = {}) => ({ uid, displayName, lastSeen: seen(secondsAgo), activeGame: null, guest: false, ...extra });

const names = (label) => {
  const list = document.querySelector(`ul[aria-label="${label}"]`);
  return list ? [...list.querySelectorAll('.on-name')].map(n => n.textContent) : [];
};

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  h.err = null;
  h.users = [
    user('stranger', 'Stranger', 5, { activeGame: { game: 'dailyGolf', status: 'playing' } }),
    user('cousin', 'Brayden', 60, { activeGame: { game: 'wordHunt', status: 'lobby' } }),
    user('guest1', 'Guest', 20, { guest: true }),
    user('gone', 'Departed', 3 * 60),
    user('older', 'Morning', 4 * 60 * 60),
  ];
});
afterEach(() => vi.useRealTimers());

describe('who is online', () => {
  it('LISTS EVERY ACCOUNT ONLINE, friend or not, with what they are doing', () => {
    render(<OnlineNow />);
    expect(names('Online now')).toEqual(['Stranger', 'Guestguest', 'Brayden']);
    const list = within(document.querySelector('ul[aria-label="Online now"]'));
    expect(list.getByText('Playing Golf')).toBeTruthy();
    expect(list.getByText('In Word Hunt lobby')).toBeTruthy();
    expect(document.querySelector('.on-count').textContent).toBe('3');
  });

  it('MARKS A GUEST, so a nameless row is not a mystery', () => {
    render(<OnlineNow />);
    const pills = [...document.querySelectorAll('ul[aria-label="Online now"] .on-pill')].map(p => p.textContent);
    expect(pills).toEqual(['guest']);
  });

  it('DRAWS THE LINE AT TWO MINUTES and files the last hour underneath', () => {
    render(<OnlineNow />);
    expect(names('Online now')).not.toContain('Departed');
    expect(names('Seen in the last hour')).toEqual(['Departed']);
    // Four hours ago is neither.
    expect(document.body.textContent).not.toMatch(/Morning/);
  });

  it('DROPS A NAME WHEN THE HEARTBEAT STOPS, without waiting for another snapshot', async () => {
    render(<OnlineNow />);
    expect(names('Online now')).toContain('Brayden');          // seen 60s ago
    await act(async () => { vi.advanceTimersByTime(31_000); });  // now 91s ago: still online
    expect(names('Online now')).toContain('Brayden');
    await act(async () => { vi.advanceTimersByTime(30_000); });  // 121s: over the window
    expect(names('Online now'), 'a closed app stayed "online"').not.toContain('Brayden');
    expect(names('Seen in the last hour')).toContain('Brayden');
    expect(document.querySelector('.on-count').textContent).toBe('2');
  });

  it('SAYS NOBODY IS ON rather than showing an empty frame', () => {
    h.users = [user('older', 'Morning', 4 * 60 * 60)];
    render(<OnlineNow />);
    expect(document.body.textContent).toMatch(/Nobody is on right now/);
    expect(document.querySelector('.on-count')).toBeNull();
  });

  it('SAYS WHEN THE READ WAS REFUSED, rather than spinning', () => {
    h.err = { code: 'permission-denied' };
    render(<OnlineNow />);
    expect(document.body.textContent).toMatch(/Couldn't read who is online \(permission-denied\)/);
  });
});
