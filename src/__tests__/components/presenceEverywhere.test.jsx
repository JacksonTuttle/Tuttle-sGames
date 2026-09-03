/**
 * presenceEverywhere.test.jsx — you are online while you are PLAYING.
 *
 * ── THE BUG ─────────────────────────────────────────────────────────────────
 *
 * Reported as: "the status for people, like online or stuff, is kinda broken.
 * Like the play for fun / play with friends on word hunt."
 *
 * The `lastSeen` heartbeat lived in HomePage, and HomePage is a ROUTE. Every
 * game is a different route, so opening one unmounted it, React ran the
 * cleanup, the interval stopped, and `lastSeen` was never written again. Two
 * minutes later — the window isOnline() uses — the player went OFFLINE to their
 * friends while sitting in a game.
 *
 * It showed up on Word Hunt first because Play for Fun and Play with Friends
 * are where somebody sits for a quarter of an hour. It never showed on Shop,
 * Friends or Settings: those are TABS on /home, so HomePage stayed mounted.
 *
 * The second half is why the report says "status" and not "the green dot".
 * formatUserStatus checks `isOnline(lastSeen)` BEFORE it looks at `activeGame`,
 * so Word Hunt correctly writing `activeGame = { game: 'wordHunt' }` was never
 * reached, and the row read "6m ago" for somebody mid-round. That ordering is
 * deliberate and stays — clearActiveGame runs in a React cleanup, so a
 * force-quit never clears it and a status trusted without a live heartbeat
 * would say "Playing Word Hunt" for ever. The heartbeat is what makes the check
 * mean anything.
 *
 * ── WHY THIS DRIVES THE ROUTER RATHER THAN CALLING THE HOOK ─────────────────
 *
 * The bug is not in usePresence — that hook is correct and always was. It is in
 * WHERE it was mounted, which is a fact about the route tree and nothing else.
 * A test that called usePresence directly would have passed on the broken build
 * and every day before it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const h = vi.hoisted(() => ({ writes: [], authCb: null }));

vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', email: 'me@example.com' } },
}));
vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_a, cb) => { h.authCb = cb; return () => {}; },
}));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ path: `${col}/${id}` }),
  updateDoc: async (ref, data) => { h.writes.push({ path: ref.path, ...data }); },
  serverTimestamp: () => '<server>',
}));
vi.mock('../../utils/social/admin', async (io) => ({
  ...(await io()), syncFounderFlag: () => {},
}));
vi.mock('../../utils/auth/emailVerification', () => ({
  needsEmailVerification: () => false,
}));

const { default: ProtectedRoute } = await import('../../pages/auth/ProtectedRoute');

/** Mount the real route tree at `path` and let auth resolve. */
async function openAt(path) {
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<ProtectedRoute />}>
          <Route path="/home" element={<div>home</div>} />
          <Route path="/word-hunt" element={<div>play for fun</div>} />
          <Route path="/word-hunt/friends" element={<div>play with friends</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  await act(async () => { h.authCb?.({ uid: 'me', email: 'me@example.com' }); });
  return view;
}

const beats = () => h.writes.filter(w => w.path === 'users/me' && w.lastSeen);

beforeEach(() => { h.writes = []; h.authCb = null; });
afterEach(() => { vi.useRealTimers(); });

describe('the heartbeat is not tied to the home screen', () => {
  it('BEATS ON WORD HUNT — PLAY FOR FUN', async () => {
    // The screen in the report. Before the fix this wrote nothing at all,
    // because the only thing that ever called usePresence was HomePage.
    await openAt('/word-hunt');
    expect(beats().length,
      'no presence write on the Play for Fun route — a player sitting here goes '
      + 'offline to their friends two minutes in')
      .toBeGreaterThan(0);
  });

  it('beats on Play with Friends too', async () => {
    await openAt('/word-hunt/friends');
    expect(beats().length).toBeGreaterThan(0);
  });

  it('still beats on the home screen, which is where it used to live', async () => {
    await openAt('/home');
    expect(beats().length).toBeGreaterThan(0);
  });

  it('writes the SERVER stamp to the right document', async () => {
    // A client clock would let a phone that is wrong by an hour read as online
    // all day, or never. And `users/me` rather than a room document: this is the
    // global heartbeat the friends list reads, not a per-table one.
    await openAt('/word-hunt');
    expect(beats()[0]).toEqual({ path: 'users/me', lastSeen: '<server>' });
  });

  it('KEEPS BEATING while the game stays open', async () => {
    // One write on mount would tick the dot green and let it lapse two minutes
    // later — the same bug with extra steps. The interval is the fix.
    vi.useFakeTimers();
    await openAt('/word-hunt');
    const first = beats().length;
    await act(async () => { vi.advanceTimersByTime(46_000); });
    expect(beats().length,
      'the heartbeat fired once and stopped, so the player still goes offline '
      + 'while playing — just more slowly')
      .toBeGreaterThan(first);
  });

  it('writes nothing until there is a user to write for', async () => {
    // ProtectedRoute renders before auth resolves. A heartbeat for `undefined`
    // would be a write to users/undefined, which the rules refuse and the error
    // log then fills up with.
    render(
      <MemoryRouter initialEntries={['/word-hunt']}>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/word-hunt" element={<div>play for fun</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(h.writes).toEqual([]);
  });
});

describe('the wiring, so it cannot quietly move back', () => {
  it('HOME PAGE NO LONGER OWNS THE HEARTBEAT', async () => {
    // The whole bug in one line. HomePage calling usePresence is not wrong on
    // its own — it is wrong as the ONLY caller, and that is invisible to every
    // test above if a second copy is added here.
    const fs = await import('node:fs');
    const home = fs.readFileSync('src/pages/HomePage.jsx', 'utf8');
    expect(home, 'the presence heartbeat is back in a route, so it stops the '
      + 'moment a game opens').not.toMatch(/usePresence\(/);
  });

  it('the layout route owns it instead', async () => {
    const fs = await import('node:fs');
    const guard = fs.readFileSync('src/pages/auth/ProtectedRoute.jsx', 'utf8');
    expect(guard).toMatch(/usePresence\(/);
  });
});
