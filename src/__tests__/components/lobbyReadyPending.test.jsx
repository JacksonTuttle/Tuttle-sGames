/**
 * lobbyReadyPending.test.jsx — a ready press that never reached the room does
 * not look like one that did.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "At times, when someone readies up in a lobby, it doesn't actually make them
 * ready. It shows it on their screen but on everyone else's it doesn't show
 * that they are ready."
 *
 * ── WHAT IT IS NOT ──────────────────────────────────────────────────────────
 *
 * Not the rules. Every shape the lobbies send was put in front of the emulator
 * — member and host, readying and un-readying, with and without a presence
 * map, with and without an existing `ready` map, in all three room collections
 * — and every one is allowed. Those cases live in firestoreRules.test.js.
 *
 * Not a clobber either: the write is `ready.<uid>`, a field path, so two
 * players readying at the same moment cannot overwrite each other.
 *
 * ── WHAT IT IS ──────────────────────────────────────────────────────────────
 *
 * Firestore applies a write to the local cache IMMEDIATELY. The writer's own
 * listener fires with the new value before the request has left the phone, so
 * their screen says ready while the server has never heard of it. If the write
 * then never lands — an offline queue, or a refusal — the writer goes on
 * looking at a lobby that exists only on their device, and every other screen
 * is right.
 *
 * The app already had the answer and threw it away twice over: the snapshot
 * carries `metadata.hasPendingWrites`, and all seven write sites were
 * `.catch(() => {})`. These cases pin both halves.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import fs from 'node:fs';

const h = vi.hoisted(() => ({
  fail: 0, writes: [], errors: [],
  // Whether the room document is still there when the refusal is checked, and
  // whether that check can be made at all. Both default to the ordinary case:
  // the room exists, so a refusal is a real one.
  roomExists: true, lookupThrows: false, lookups: 0,
}));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ path: `${col}/${id}` }),
  updateDoc: async (ref, data) => {
    if (h.fail > 0) { h.fail -= 1; throw new Error('Missing or insufficient permissions.'); }
    h.writes.push({ path: ref.path, data });
  },
  getDoc: async () => {
    h.lookups += 1;
    if (h.lookupThrows) throw new Error('Missing or insufficient permissions.');
    return { exists: () => h.roomExists };
  },
}));
vi.mock('../../utils/errorLog', () => ({
  logClientError: (arg) => { h.errors.push(arg); return Promise.resolve(true); },
}));

const { setLobbyReady } = await import('../../utils/social/setLobbyReady');
const { default: ReadyUpButton } = await import('../../components/ReadyUpButton');

beforeEach(() => {
  h.fail = 0; h.writes = []; h.errors = [];
  h.roomExists = true; h.lookupThrows = false; h.lookups = 0;
});

describe('the write itself', () => {
  it('WRITES ONLY THE PRESSER\'S OWN KEY, as a field path', async () => {
    // A field path rather than the whole map is what makes two people readying
    // at the same instant safe. A `ready: {...}` write built from a stale read
    // would drop whoever landed in between — which is the OTHER way this
    // symptom could have been produced, and is not how it works.
    expect(await setLobbyReady('golfRooms', 'ABC123', 'me', true)).toBe(true);
    expect(h.writes).toEqual([{ path: 'golfRooms/ABC123', data: { 'ready.me': true } }]);
  });

  it('RETRIES ONCE, because the likeliest cause is a moment not a state', async () => {
    // An App Check token mid-refresh, a connection coming back. The casino
    // settlement retries for exactly this reason. A single attempt turned a
    // half-second into a player sitting unready for the whole lobby.
    h.fail = 1;
    expect(await setLobbyReady('golfRooms', 'ABC123', 'me', true)).toBe(true);
    expect(h.writes, 'the retry did not happen').toHaveLength(1);
    expect(h.errors, 'a recovered press was reported as a failure').toEqual([]);
  });

  it('REPORTS A REFUSAL INSTEAD OF SWALLOWING IT', async () => {
    /**
     * All seven sites were `.catch(() => {})` — no log line, nothing on
     * screen, nothing in the error panel. The same shape as the casino
     * settlement that swallowed refused payouts, and the same cost: the
     * player finds out from somebody else in the room.
     *
     * Sabotage: put the bare catch back and this fails.
     */
    h.fail = 2;
    expect(await setLobbyReady('golfRooms', 'ABC123', 'me', true)).toBe(false);
    expect(h.errors, 'a refused ready press left no trace anywhere').toHaveLength(1);
    expect(h.errors[0].where).toBe('lobby-ready');
    expect(h.errors[0].where.length, 'errorLog truncates `where` at 16').toBeLessThanOrEqual(16);
    expect(String(h.errors[0].error.message)).toContain('Missing or insufficient permissions.');
  });

  it('DOES NOT FILE A FAULT WHEN THE ROOM WAS CLOSED UNDER THE TAP', async () => {
    /**
     * The report: "ready up refused in wordHuntRooms: Missing or insufficient
     * permissions.", one person, /word-hunt/friends/lobby/…, build 2.152.1.0.
     *
     * No rule needed changing. A Word Hunt room does not migrate — the host
     * leaving DELETES it — and Firestore answers an update to a document that
     * is not there with a PERMISSION error, because every room rule
     * dereferences `resource.data` to check `hostUid` and a null dereference
     * inside a rule is a denial. (Pinned against the emulator in
     * firestoreRules.test.js, "a room that was closed under the tap".)
     *
     * So the fault in the panel was the app reporting a shut room at a family
     * who cannot do anything about it, forever.
     *
     * Sabotage: delete the `if (await roomIsGone(ref)) return null` line and
     * this case fails on the error count.
     */
    h.fail = 2;
    h.roomExists = false;
    expect(await setLobbyReady('wordHuntRooms', 'KKXZCB', 'me', true)).toBeNull();
    expect(h.errors, 'a closed room was filed as a fault nobody can fix').toEqual([]);
    expect(h.lookups, 'the room was never asked about').toBe(1);
  });

  it('asks only once the write has already failed twice', async () => {
    // The control on the case above: a read on every press would put a round
    // trip in front of a button that works, for a case that almost never
    // happens.
    expect(await setLobbyReady('wordHuntRooms', 'KKXZCB', 'me', true)).toBe(true);
    h.fail = 1;
    expect(await setLobbyReady('wordHuntRooms', 'KKXZCB', 'me', true)).toBe(true);
    expect(h.lookups, 'a press that landed cost an extra read').toBe(0);
  });

  it('STILL REPORTS A REFUSAL FROM A ROOM THAT IS STILL THERE', async () => {
    /**
     * The other half, and the one that matters more: the check above must
     * narrow the report, not switch it off. A rule that genuinely refuses an
     * honest ready write is the fault this file exists to surface.
     *
     * Sabotage: make roomIsGone return true unconditionally and this fails
     * while the case above still passes.
     */
    h.fail = 2;
    h.roomExists = true;
    expect(await setLobbyReady('wordHuntRooms', 'KKXZCB', 'me', true)).toBe(false);
    expect(h.errors, 'a real refusal went quiet').toHaveLength(1);
  });

  it('reports when it cannot tell whether the room is there', async () => {
    // An unreadable answer counts as still there. One extra line in the log is
    // the cheap way to be wrong; a genuine refusal going quiet because a
    // second request also had trouble is the expensive one.
    h.fail = 2;
    h.lookupThrows = true;
    expect(await setLobbyReady('wordHuntRooms', 'KKXZCB', 'me', true)).toBe(false);
    expect(h.errors).toHaveLength(1);
  });

  it('keeps the message fixed, so the throttle groups two of the same fault', async () => {
    // errorLog fingerprints the message. A room code or a uid in there would
    // make every refusal its own fault document — the flood its own header
    // calls worse than having no logger.
    h.fail = 2;
    await setLobbyReady('golfRooms', 'ABC123', 'me', true);
    h.fail = 2;
    await setLobbyReady('golfRooms', 'ZZZ999', 'me', false);
    expect(h.errors[1].error.message, 'the report carries per-room detail')
      .toBe(h.errors[0].error.message);
    // It still says WHICH GAME, which is four values and the useful half.
    expect(h.errors[0].error.message).toContain('golfRooms');
  });

  it('never throws, and refuses to write without a room or a uid', async () => {
    expect(await setLobbyReady('golfRooms', null, 'me', true)).toBe(false);
    expect(await setLobbyReady('golfRooms', 'ABC123', null, true)).toBe(false);
    expect(h.writes).toEqual([]);
  });
});

describe('what the button says', () => {
  it('DOES NOT GO GREEN ON A WRITE THE SERVER HAS NOT ACKNOWLEDGED', () => {
    /**
     * The heart of the report. `saving` is `metadata.hasPendingWrites` — this
     * phone has the value, the room may not. Showing the finished state here
     * is what let somebody sit in a lobby believing they were ready.
     *
     * Sabotage: drop `saving` from the className and the label and this fails.
     */
    const { container } = render(<ReadyUpButton isReady onToggle={() => {}} saving />);
    expect(screen.getByRole('button').textContent, 'an unacknowledged press reads as done')
      .toBe('Saving…');
    expect(container.querySelector('.lobby-ready-btn.saving')).toBeTruthy();
  });

  it('SAYS SO WHEN THE ROOM NEVER HEARD IT', () => {
    // The alternative is what was happening: the player finds out from
    // somebody else in the room that they are not ready.
    render(<ReadyUpButton isReady={false} onToggle={() => {}} refused />);
    expect(screen.getByRole('alert').textContent).toMatch(/didn.t reach the room/i);
  });

  it('says nothing when the press landed', () => {
    // The control: every case above is about a warning appearing, and all of
    // them would pass against a build that warned on every press.
    const { container } = render(<ReadyUpButton isReady onToggle={() => {}} />);
    expect(screen.getByRole('button').textContent).toBe("✓ You're ready");
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('.saving')).toBeNull();
  });

  it('CARRIES THE STATES ONTO WORD HUNT\'S OWN CLASSES TOO', () => {
    // Word Hunt keeps its own base classes and its own stylesheet. It kept
    // its own COPY of this markup as well, and the two had already drifted on
    // the saving state before they were a day old.
    const { container } = render(
      <ReadyUpButton base="dg-btn wh-ready-btn" isReady onToggle={() => {}} saving />);
    expect(container.querySelector('.wh-ready-btn.on.saving')).toBeTruthy();
  });
});

describe('the listeners ask for the acknowledgement', () => {
  it('SUBSCRIBE WITH includeMetadataChanges ON EVERY LOBBY', () => {
    /**
     * The piece that is easy to get wrong and silent when it is. Without the
     * flag, `onSnapshot` does not fire when the ONLY thing that changed is
     * the server acknowledging the write — so "Saving…" would come up on
     * every press and never clear, which is a worse screen than the one this
     * replaces.
     *
     * Sabotage: drop the option from any one of the six and this names it.
     */
    const screens = [
      'src/pages/games/golf/GolfHostGame.jsx',
      'src/pages/games/golf/GolfLobby.jsx',
      'src/pages/games/fivecrowns/FiveCrownsHostGame.jsx',
      'src/pages/games/fivecrowns/FiveCrownsLobby.jsx',
      'src/pages/games/grandPrix/GrandPrixHostGame.jsx',
      'src/pages/games/grandPrix/GrandPrixLobby.jsx',
      'src/pages/games/wordHunt/utils/wordHuntRoomStore.js',
    ];
    for (const f of screens) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, `${f} cannot tell an acknowledged write from a pending one`)
        .toContain('includeMetadataChanges: true');
      expect(src, `${f} never reads hasPendingWrites`).toContain('hasPendingWrites');
    }
  });

  it('AND NO LOBBY STILL SWALLOWS THE WRITE', () => {
    // The bare catch is the thing that made this invisible for as long as it
    // was. Every ready write goes through setLobbyReady now.
    const screens = [
      'src/pages/games/golf/GolfHostGame.jsx',
      'src/pages/games/golf/GolfLobby.jsx',
      'src/pages/games/fivecrowns/FiveCrownsHostGame.jsx',
      'src/pages/games/fivecrowns/FiveCrownsLobby.jsx',
      'src/pages/games/grandPrix/GrandPrixHostGame.jsx',
      'src/pages/games/grandPrix/GrandPrixLobby.jsx',
    ];
    for (const f of screens) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, `${f} still writes ready itself`).not.toMatch(/`ready\.\$\{/);
      expect(src, `${f} does not use the shared ready hook`).toContain('useRoomReady');
    }
    const store = fs.readFileSync('src/pages/games/wordHunt/utils/wordHuntRoomStore.js', 'utf8');
    expect(store, 'Word Hunt still swallows a refused ready write')
      .not.toMatch(/ready\.\$\{uid\}`\]: !!ready \}\)\.catch/);
  });
});

describe('useRoomReady', () => {
  it('REPORTS A REFUSAL TO THE SCREEN, and clears it on the next press', async () => {
    const { useRoomReady } = await import('../../hooks/useRoomReady');
    let api;
    function Probe(props) { api = useRoomReady(props); return <span>{String(api.refused)}</span>; }

    const props = { roomCollection: 'golfRooms', roomId: 'ABC123', uid: 'me', ready: {}, pending: false };
    render(<Probe {...props} />);
    expect(api.isReady).toBe(false);

    h.fail = 2;
    await api.toggle();
    await waitFor(() => expect(screen.getByText('true')).toBeTruthy());

    // A second press that works must take the warning away, or the lobby
    // keeps an error on screen that is no longer true.
    await api.toggle();
    await waitFor(() => expect(screen.getByText('false')).toBeTruthy());
  });

  it('SAYS NOTHING ABOUT THE CONNECTION WHEN THE ROOM IS SIMPLY SHUT', async () => {
    /**
     * "That didn't reach the room — check your connection and tap again" is
     * wrong twice over once the host has closed the room: the connection is
     * fine, and there is nothing left to tap. The lobby's own listener is a
     * round trip behind and about to say "The host closed the room", which is
     * the true sentence and the only one that should appear.
     *
     * Sabotage: put `if (!landed)` back in useRoomReady and this fails — the
     * banner comes up on a room that is gone.
     */
    const { useRoomReady } = await import('../../hooks/useRoomReady');
    let api;
    function Probe(props) { api = useRoomReady(props); return <span>{String(api.refused)}</span>; }
    render(<Probe roomCollection="wordHuntRooms" roomId="KKXZCB" uid="me" ready={{}} pending={false} />);

    h.fail = 2;
    h.roomExists = false;
    await api.toggle();
    await waitFor(() => expect(screen.getByText('false')).toBeTruthy());
    expect(api.refused, 'a closed room was blamed on the player\'s connection').toBe(false);
  });

  it('reads readiness from the room, never from a copy of its own', async () => {
    // A second source of truth is a third thing to disagree. The hook adds
    // only whether the last press is still in flight.
    const { useRoomReady } = await import('../../hooks/useRoomReady');
    let api;
    function Probe(props) { api = useRoomReady(props); return null; }
    render(<Probe roomCollection="golfRooms" roomId="A" uid="me" ready={{ me: true }} pending />);
    expect(api.isReady).toBe(true);
    expect(api.saving).toBe(true);
  });
});
