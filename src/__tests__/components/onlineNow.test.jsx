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
import { render, act, within, screen, fireEvent } from '@testing-library/react';

const h = vi.hoisted(() => ({ users: [], cb: null, err: null, accounts: [], fetches: 0, allErr: null }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'admin' } } }));
vi.mock('../../components/PlayerAvatar', () => ({ default: ({ name }) => <span className="pa">{name}</span> }));
vi.mock('../../utils/social/presenceAdmin', async (io) => {
  const real = await io();
  return {
    ...real,
    listenRecentlySeen: (cb) => { h.cb = cb; if (h.err) cb(null, h.err); else cb(h.users); return () => {}; },
    fetchAllAccounts: async () => {
      h.fetches += 1;
      if (h.allErr) throw h.allErr;
      return { accounts: real.sortAccounts(h.accounts), truncated: false };
    },
  };
});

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

/**
 * "Also give an option as an admin, they are able to see all of the accounts
 * that have been created." A second tab, read once when opened.
 */
describe('all accounts', () => {
  const tabAll = () => screen.getByRole('tab', { name: /^All accounts/ });

  beforeEach(() => {
    h.fetches = 0; h.allErr = null;
    h.accounts = [
      { uid: 'stranger', displayName: 'Stranger', lastSeen: seen(5), coins: 1200, guest: false },
      { uid: 'guest1', displayName: 'Guest', lastSeen: seen(20), coins: 0, guest: true },
      { uid: 'old', displayName: 'Morning', lastSeen: seen(4 * 60 * 60), coins: 55000, guest: false },
      { uid: 'never', displayName: 'Newcomer', lastSeen: null, coins: 100, guest: false },
      { uid: 'ancient', displayName: 'Ancient', lastSeen: seen(30 * 24 * 3600), coins: 7, guest: false },
    ];
  });

  it('IS NOT READ UNTIL THE TAB IS OPENED - the online tab is what the panel is for', async () => {
    render(<OnlineNow />);
    expect(h.fetches).toBe(0);
    await act(async () => { fireEvent.click(tabAll()); });
    expect(h.fetches).toBe(1);
    // Switching away and back does not read again; Refresh does.
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: /^Online/ })); });
    await act(async () => { fireEvent.click(tabAll()); });
    expect(h.fetches).toBe(1);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Refresh' })); });
    expect(h.fetches).toBe(2);
  });

  it('LISTS EVERY ACCOUNT, most recently seen first, the never-opened ones last', async () => {
    render(<OnlineNow />);
    await act(async () => { fireEvent.click(tabAll()); });
    expect(names('All accounts')).toEqual(['Stranger', 'Guestguest', 'Morning', 'Ancient', 'Newcomer']);
    expect(tabAll().textContent).toMatch(/All accounts5/);
    const list = within(document.querySelector('ul[aria-label="All accounts"]'));
    expect(list.getByText('Never opened the app')).toBeTruthy();
    expect(list.getByText('A while ago')).toBeTruthy();
    expect(list.getByText('55,000')).toBeTruthy();
    // The online dot carries over: whoever is on the online list is lit here too.
    const dots = [...document.querySelectorAll('ul[aria-label="All accounts"] .on-dot')].map(d => d.classList.contains('off'));
    expect(dots).toEqual([false, false, true, true, true]);
  });

  it('FILTERS BY NAME, for when the list outgrows a thumb', async () => {
    render(<OnlineNow />);
    await act(async () => { fireEvent.click(tabAll()); });
    fireEvent.change(screen.getByLabelText('Find an account by name'), { target: { value: 'morn' } });
    expect(names('All accounts')).toEqual(['Morning']);
    fireEvent.change(screen.getByLabelText('Find an account by name'), { target: { value: 'zzz' } });
    expect(document.body.textContent).toMatch(/No account matches that/);
  });

  it('SAYS WHEN THE READ WAS REFUSED', async () => {
    h.allErr = { code: 'permission-denied' };
    render(<OnlineNow />);
    await act(async () => { fireEvent.click(tabAll()); });
    expect(document.body.textContent).toMatch(/Couldn't read the accounts \(permission-denied\)/);
  });
});
