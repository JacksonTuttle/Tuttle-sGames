/**
 * settingsGuest.test.jsx — a guest has no profile to edit and no account to
 * delete, and Settings says so instead of offering either.
 *
 * "Make sure that a guest can not delete a guest account. Same with like edit
 * profile, etc." A guest session is anonymous: the rules let it write nothing
 * on its own document but the guest flag, so Edit Profile could only refuse,
 * and Delete Account would run twenty stages of refusals and then delete an
 * anonymous user that signing out already discards. So for a guest the
 * Account section carries the account pitch, the danger section is not
 * rendered at all, and /edit-profile sits behind the account gate. A member
 * still sees both buttons - the section must not vanish for everyone.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import fs from 'fs';

const h = vi.hoisted(() => ({ anonymous: false, nav: [] }));

vi.mock('react-router-dom', () => ({ useNavigate: () => (to) => h.nav.push(to) }));
vi.mock('../../firebase', () => ({
  db: {},
  auth: { get currentUser() { return { uid: 'me', displayName: 'Guest 4821', isAnonymous: h.anonymous }; } },
}));
vi.mock('firebase/auth', () => ({ signOut: async () => {} }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), collection: () => ({}), query: () => ({}), where: () => ({}),
  orderBy: () => ({}), limit: () => ({}),
  getDoc: async () => ({ exists: () => false, data: () => ({}) }),
  getDocs: async () => ({ docs: [], empty: true, forEach: () => {} }),
  onSnapshot: (_r, next) => {
    if (typeof next === 'function') next({ exists: () => false, data: () => ({}), docs: [], forEach: () => {} });
    return () => {};
  },
  setDoc: async () => {}, updateDoc: async () => {}, deleteDoc: async () => {},
  addDoc: async () => ({}), writeBatch: () => ({ set: () => {}, update: () => {}, commit: async () => {} }),
  runTransaction: async () => {}, increment: (n) => n, serverTimestamp: () => 'TS',
  arrayUnion: (...a) => a, arrayRemove: (...a) => a, deleteField: () => null,
  Timestamp: { now: () => ({ toMillis: () => Date.now() }) },
}));
vi.mock('../../utils/social/admin', async (io) => ({
  ...(await io()),
  isAdmin: () => false, isRealAdmin: () => false, isViewingAsPlayer: () => false,
  listenGameStatus: (cb) => { cb({}); return () => {}; },
  listenBetaEmails: (cb) => { cb([]); return () => {}; },
}));
vi.mock('../../utils/economy/coins', async (io) => ({ ...(await io()), adminListUsers: async () => [] }));
vi.mock('../../utils/economy/customTag', async (io) => ({
  ...(await io()), listenPendingCustomTags: (cb) => { cb([]); return () => {}; },
}));

const { default: SettingsPage } = await import('../../pages/SettingsPage');

const draw = async () => {
  const out = render(<SettingsPage />);
  await act(async () => {});
  return out;
};

beforeEach(() => { h.anonymous = false; h.nav = []; });

describe('Settings for a guest', () => {
  it('OFFERS NO DELETE ACCOUNT AND NO EDIT PROFILE', async () => {
    h.anonymous = true;
    const { container } = await draw();
    expect(screen.queryByText('Delete Account'), 'a guest can reach Delete Account').toBeNull();
    expect(container.querySelector('.settings-danger'), 'the danger section is drawn for a guest').toBeNull();
    expect(screen.queryByText('Edit Profile'), 'a guest can reach Edit Profile').toBeNull();
  });

  it('PITCHES THE ACCOUNT INSTEAD, and tapping it opens the account copy', async () => {
    h.anonymous = true;
    await draw();
    const pitch = screen.getByText(/Playing as a guest/);
    await act(async () => { fireEvent.click(pitch); });
    expect(screen.getByText('Create an account to have a profile')).toBeTruthy();
    expect(h.nav, 'the pitch navigated somewhere').toEqual([]);
  });

  it('a member still sees both buttons - the section did not vanish for everyone', async () => {
    const { container } = await draw();
    expect(screen.getByText('Edit Profile')).toBeTruthy();
    expect(screen.getByText('Delete Account')).toBeTruthy();
    expect(container.querySelector('.settings-danger')).toBeTruthy();
    expect(screen.queryByText(/Playing as a guest/)).toBeNull();
    fireEvent.click(screen.getByText('Edit Profile'));
    expect(h.nav).toEqual(['/edit-profile']);
  });

  it('THE ROUTE IS GATED TOO - typing /edit-profile into the bar is not a way in', () => {
    // The Settings button is advice; a guest who knows the hash can still
    // load the route. The gate is what stands in front of it.
    const app = fs.readFileSync('src/App.jsx', 'utf8');
    const m = /<Route element=\{<GuestGate need="account" \/>\}>([\s\S]*?)<\/Route>/.exec(app);
    expect(m, 'there is no account gate in App.jsx').toBeTruthy();
    expect(m[1]).toContain('path="/edit-profile"');
    expect(app.split('path="/edit-profile"').length, 'edit-profile is routed twice').toBe(2);
  });
});
