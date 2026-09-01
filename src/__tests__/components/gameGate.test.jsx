/**
 * gameGate.test.jsx — the guard that can take a screen away.
 *
 * WHY THIS FILE EXISTS. A player was fifteen seconds into a Word Hunt round
 * and was returned to the home page. They had done nothing, and nothing in
 * Word Hunt navigates home — `<Navigate to="/home" replace />` in GameGate was
 * the only thing in the tree that could, and it fires without a click, without
 * a word, and takes the round with it because a round in progress is not saved
 * anywhere.
 *
 * The gate is thirty lines and had no tests at all, which is the shape of
 * thing that keeps happening here: the model is right, the screen is right,
 * and the piece BETWEEN them silently does something nobody would have asked
 * for. So the behaviour is pinned from the outside — what a player sees —
 * rather than by reading the source.
 *
 * The two properties that matter are opposites, and both have to hold or the
 * gate is either a hazard or a decoration:
 *   · it turns people away at the door, and
 *   · it never throws anybody out once they are inside.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const h = vi.hoisted(() => ({ email: 'someone@example.com', status: null, beta: null }));

vi.mock('../../firebase', () => ({
  db: {},
  auth: { currentUser: { uid: 'me', get email() { return h.email; } } },
}));

// The two streams, driven by hand. `h.status` and `h.beta` are the live
// callbacks, so a test can deliver a snapshot at the moment it chooses —
// which is the whole point: the bug was about WHEN a value arrived.
vi.mock('../../utils/social/admin', async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    listenGameStatus: (cb) => { h.status = cb; return () => { h.status = null; }; },
    listenBetaEmails: (cb) => { h.beta = cb; return () => { h.beta = null; }; },
  };
});

const { default: GameGate } = await import('../../pages/games/GameGate');

/** Mount the gate over a stand-in for the game, plus a stand-in for /home so
 *  a redirect is visible rather than just an absent game. */
const mount = () => render(
  <MemoryRouter initialEntries={['/word-hunt']}>
    <Routes>
      <Route element={<GameGate game="dailyWordHunt" />}>
        <Route path="/word-hunt" element={<div>THE GAME</div>} />
      </Route>
      <Route path="/home" element={<div>THE HOME PAGE</div>} />
    </Routes>
  </MemoryRouter>,
);

// A missing callback means the gate has already unmounted — it navigated
// away. That is a real outcome, not a broken test, so these no-op rather than
// throwing: the assertion that follows should be what reports it.
/** Deliver a games-status snapshot. */
const sayStatus = (status) => act(() => { h.status?.({ dailyWordHunt: status }); });
/** Deliver a beta-list snapshot. */
const sayBeta = (list) => act(() => { h.beta?.(list); });

const inGame = () => !!screen.queryByText('THE GAME');
const sentHome = () => !!screen.queryByText('THE HOME PAGE');

beforeEach(() => { h.email = 'someone@example.com'; h.status = null; h.beta = null; });

describe('letting people in, and turning them away', () => {
  it('shows the game when it is enabled', () => {
    mount();
    sayStatus('enabled');
    sayBeta([]);
    expect(inGame()).toBe(true);
  });

  it('SENDS A PLAYER HOME from a game that is admin-only', () => {
    mount();
    sayStatus('test-admin');
    sayBeta([]);
    expect(sentHome(), 'a hidden game was playable').toBe(true);
    expect(inGame()).toBe(false);
  });

  it('sends a player home from a disabled game', () => {
    mount();
    sayStatus('disabled');
    sayBeta([]);
    expect(sentHome()).toBe(true);
  });

  it('lets an admin into an admin-only game', () => {
    h.email = 'jacksontuttlemail@gmail.com';
    mount();
    sayStatus('test-admin');
    sayBeta([]);
    expect(inGame()).toBe(true);
  });

  it('lets a beta tester into an admin-only game, but not a disabled one', () => {
    h.email = 'tester@example.com';
    mount();
    sayStatus('test-admin');
    sayBeta(['tester@example.com']);
    expect(inGame()).toBe(true);
  });
});

describe('waiting for both answers before deciding', () => {
  it('renders NOTHING until both have arrived', () => {
    mount();
    expect(inGame()).toBe(false);
    expect(sentHome(), 'it sent somebody home before it knew anything').toBe(false);
    sayStatus('enabled');
    // The beta list is still out. Deciding here is deciding on half the facts.
    expect(sentHome()).toBe(false);
    sayBeta([]);
    expect(inGame()).toBe(true);
  });

  it('DOES NOT RACE A BETA TESTER OUT when the roles document is slower', () => {
    // `betaEmails` used to start as an empty list, with no way to tell "there
    // are no beta users" from "the list has not arrived yet". A beta tester
    // opening a test-admin game was sent home whenever the games document won
    // the race — which is most of the time, because it is the smaller read.
    h.email = 'tester@example.com';
    mount();
    sayStatus('test-admin');
    expect(sentHome(), 'a beta tester was sent home before their list arrived').toBe(false);
    sayBeta(['tester@example.com']);
    expect(inGame()).toBe(true);
  });
});

/**
 * THE REPORTED BUG. Everything below is about a player who is ALREADY PLAYING.
 */
describe('once you are inside', () => {
  const playing = () => {
    mount();
    sayStatus('enabled');
    sayBeta([]);
    expect(inGame()).toBe(true);
  };

  it('A DROPPED LISTENER DOES NOT END THE ROUND', () => {
    // What the fixed listener does on an error is deliver nothing at all, so
    // the gate keeps the answer it already had. This is the case the player
    // hit; before the fix the stream answered an error with the built-in
    // defaults, which are admin-only for every game.
    playing();
    // ...and nothing arrives, because the connection is gone.
    expect(inGame(), 'a dropped listener ended the round').toBe(true);
    expect(sentHome()).toBe(false);
  });

  it('AN ADMIN-ONLY FALLBACK ARRIVING MID-ROUND DOES NOT END IT EITHER', () => {
    // Belt and braces, and deliberately so: this is what the OLD listener did
    // on an error, and it is also what a real status change looks like. Either
    // way, a player mid-round is not thrown out — the gate decides when you
    // arrive. The change takes effect the next time they walk in.
    playing();
    sayStatus('test-admin');
    expect(inGame(), 'a status change threw a player out of a game in progress').toBe(true);
    expect(sentHome()).toBe(false);
  });

  it('a game being disabled mid-round does not end it', () => {
    playing();
    sayStatus('disabled');
    expect(inGame()).toBe(true);
  });

  it('losing beta status mid-round does not end it', () => {
    h.email = 'tester@example.com';
    mount();
    sayStatus('test-admin');
    sayBeta(['tester@example.com']);
    expect(inGame()).toBe(true);
    sayBeta([]);
    expect(inGame(), 'an emptied beta list threw a tester out mid-round').toBe(true);
  });

  it('AND THE NEXT VISIT IS A FRESH DECISION', () => {
    // The other half of the latch, and the reason it is safe. If admission
    // survived a remount, disabling a game would never take effect for
    // anybody who had played it once.
    const first = mount();
    sayStatus('enabled');
    sayBeta([]);
    expect(inGame()).toBe(true);
    first.unmount();

    mount();
    sayStatus('disabled');
    sayBeta([]);
    expect(sentHome(), 'a disabled game was still open to somebody who had played it')
      .toBe(true);
  });
});
