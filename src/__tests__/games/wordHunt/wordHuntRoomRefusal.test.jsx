/**
 * wordHuntRoomRefusal.test.jsx — a refused room write reaches the SCREEN.
 *
 * ── THE FAULT THIS IS HERE FOR ──────────────────────────────────────────────
 *
 * Two "Missing or insufficient permissions." reports the app filed about
 * itself, from /word-hunt/friends and its lobby, on 2.92.2.0 and 2.92.5.0
 * (issues #21 and #22). Both were logged with `where: promise` — an UNHANDLED
 * rejection — which is the tell for the shape of the bug rather than its cause.
 *
 * The cause was a rule: beginRound clears the previous round's entries, and
 * the host is the one who begins a round, so the host has to delete other
 * people's entry documents. `allow write: if request.auth.uid == playerId`
 * refused every one of them. That half is fixed in firestore.rules and is
 * covered by the emulator tests in src/__tests__/rules/firestoreRules.test.js.
 *
 * THIS covers the other half, which shipped with no test at all. beginRound,
 * nextRound and leaveRoom were called straight out of an onClick with nothing
 * catching them, so the refusal had literally nowhere to go but
 * window.onunhandledrejection. The host tapped "Start the round", the round did
 * not start, and the app said nothing whatsoever — the only evidence anything
 * had happened was a crash report on somebody else's phone hours later.
 *
 * The rules fix stops THAT refusal. It does not stop the next one: a flat
 * battery, a dead tunnel or a rule nobody has written yet produces exactly the
 * same rejection, and always will. So the assertion here is not about
 * permissions at all — it is that a room action which loses fails LOUDLY.
 *
 * ── WHY IT MOUNTS THE SCREEN INSTEAD OF READING THE SOURCE ──────────────────
 *
 * Its sibling wordHuntReady.test.js reads WordHuntFriendsGame.jsx as text,
 * which is right for the questions it asks. It would be wrong here: the whole
 * bug was a promise nobody awaited, and "the file contains the word catch" is
 * true of a catch attached to the wrong call, of one that swallows silently,
 * and of one on a branch that never renders. The error line only ever existed
 * on the entry screen, so a caught failure in the LOBBY still had nowhere to
 * appear. Only rendering the lobby and clicking the button can tell those
 * apart.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const h = vi.hoisted(() => ({
  room: null,
  beginRound: vi.fn(),
  leaveRoom: vi.fn(),
  navigated: [],
}));

vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'host', displayName: 'Host' } },
}));
// Both of these read a profile out of Firestore for a face and a name. Neither
// has anything to say about a refused write.
vi.mock('../../../components/PlayerAvatar', () => ({
  default: ({ name }) => <span>{name}</span>,
}));
vi.mock('../../../components/InviteFriendButton', () => ({ default: () => null }));
// The lobby mounts the room chat now; it opens a live listener on a fake db.
vi.mock('../../../components/RoomChat', () => ({ default: () => null }));
vi.mock('../../../utils/social/friends', () => ({
  setActiveGame: vi.fn(), clearActiveGame: vi.fn(),
}));
vi.mock('../../../utils/economy/shop', async (io) => ({
  ...(await io()), fetchEquipped: async () => ({}),
}));
vi.mock('../../../utils/daily/dailyWordHunt', async (io) => ({
  ...(await io()), loadDictionary: async () => new Set(['RATES']),
}));
vi.mock('../../../utils/sound', async (io) => ({
  ...(await io()),
  playCardPlaceSound: vi.fn(), playBJWinSound: vi.fn(),
  playCountdownTick: vi.fn(), playRoundEndSound: vi.fn(),
}));

vi.mock('../../../pages/games/wordHunt/utils/wordHuntRoomStore', async (io) => ({
  ...(await io()),
  listenRoom: (code, cb) => { cb(h.room); return () => {}; },
  listenEntries: (code, cb) => { cb([]); return () => {}; },
  markLoaded: vi.fn(), markRevealSeen: vi.fn(), fireGo: vi.fn(), setReady: vi.fn(),
  markRoundEnded: vi.fn(), revealRoom: vi.fn(), closeRoom: vi.fn(),
  beginRound: (...a) => h.beginRound(...a),
  leaveRoom: (...a) => h.leaveRoom(...a),
}));

vi.mock('react-router-dom', async (io) => ({
  ...(await io()),
  useNavigate: () => (to) => h.navigated.push(to),
}));

const { default: Friends } =
  await import('../../../pages/games/wordHunt/WordHuntFriendsGame');

/** A lobby with two people in it, both ready — so Start is enabled. */
const LOBBY = {
  code: 'ABCD',
  hostUid: 'host',
  phase: 'lobby',
  round: 1,
  players: [{ uid: 'host', name: 'Host' }, { uid: 'pal', name: 'Pal' }],
  ready: { host: true, pal: true },
  loaded: {},
};

/**
 * What Firestore actually throws when a rule says no. Named `FirebaseError`
 * with `code: 'permission-denied'` and this exact message — which is the
 * string that reached the crash log, twice.
 */
const refused = () => Object.assign(
  new Error('Missing or insufficient permissions.'),
  { name: 'FirebaseError', code: 'permission-denied' },
);

const mount = async () => {
  const out = render(
    <MemoryRouter initialEntries={['/word-hunt/friends/lobby/ABCD']}>
      <Routes>
        <Route path="/word-hunt/friends/lobby/:code" element={<Friends />} />
      </Routes>
    </MemoryRouter>,
  );
  await act(async () => {});
  return out;
};

const button = (container, re) =>
  [...container.querySelectorAll('button')].find(b => re.test(b.textContent));

beforeEach(() => {
  h.room = { ...LOBBY };
  h.navigated = [];
  h.beginRound = vi.fn().mockResolvedValue(undefined);
  h.leaveRoom = vi.fn().mockResolvedValue(undefined);
});

describe('a room write the database refuses', () => {
  it('SAYS SO ON THE LOBBY when the host cannot start the round', async () => {
    /**
     * The reported fault, end to end. Under the old rule this is exactly what
     * the host got: beginRound rejected on the first entry it tried to delete,
     * the rejection escaped to the unhandled handler, and the lobby carried on
     * showing "Start the round" as though nothing had been tapped.
     *
     * The assertion is that the player is TOLD. Attaching the catch without
     * rendering the message somewhere the lobby can show it is the same silence
     * with more code, and that is the version this test is shaped to fail.
     */
    h.beginRound = vi.fn().mockRejectedValue(refused());
    const { container } = await mount();

    const start = button(container, /Start the round/);
    expect(start, 'the lobby never offered a Start button').toBeTruthy();

    await act(async () => { fireEvent.click(start); });
    await act(async () => {});

    expect(h.beginRound).toHaveBeenCalledWith('ABCD');
    expect(container.textContent,
      'the round was refused and the lobby said nothing — which is the bug')
      .toMatch(/Couldn't start the round/);
  });

  it('LEAVES THE ROOM ALONE, and the player where they are, when leaving fails',
    async () => {
      /**
       * The other unawaited call on this screen, and the one that costs more
       * than noise: the tap is `await leaveRoom(…); navigate('/home')`, so a
       * rejection means the navigate never runs. The player taps Leave, stays
       * exactly where they were, and nothing on screen accounts for it.
       *
       * Asserting BOTH halves on purpose. A catch that shows the message but
       * lets the navigate run anyway would send somebody home out of a room
       * they are still a player in, and the sentence would flash past on a
       * screen being unmounted.
       */
      h.leaveRoom = vi.fn().mockRejectedValue(refused());
      const { container } = await mount();

      await act(async () => {
        fireEvent.click(container.querySelector('.dg-back-btn'));
      });
      const leave = [...document.querySelectorAll('button')]
        .find(b => /Close it|Leave/.test(b.textContent));
      await act(async () => { fireEvent.click(leave); });
      await act(async () => {});

      expect(h.leaveRoom).toHaveBeenCalled();
      expect(container.textContent,
        'leaving was refused and the room said nothing')
        .toMatch(/Couldn't leave the room/);
      expect(h.navigated,
        'sent home out of a room the database still has them in')
        .toEqual([]);
    });

  it('does not cry wolf when the write succeeds', async () => {
    /**
     * The bound on the two above. A screen that shows "Couldn't start the
     * round" unconditionally would pass both of them, and this repository has
     * shipped that shape of test before.
     */
    const { container } = await mount();
    await act(async () => { fireEvent.click(button(container, /Start the round/)); });
    await act(async () => {});

    expect(container.textContent).not.toMatch(/Couldn't start the round/);
    expect(container.textContent).not.toMatch(/Couldn't leave the room/);
  });
});
