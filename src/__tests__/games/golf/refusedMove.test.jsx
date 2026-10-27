/**
 * refusedMove.test.jsx — the golf screen itself, with the database refusing.
 *
 * ── WHY THIS DRIVES THE WHOLE SCREEN ────────────────────────────────────────
 *
 * The fault: "Missing or insufficient permissions.", `where: promise`, route
 * `/golf/game/:id`, build 2.141.0.0 — seven frames of Firebase's own RPC code
 * and not one of this app's, because every move handler was an async
 * useCallback hanging off an onClick and React drops the promise it gets back.
 * The player was told nothing at all: they tapped a card, the card did not
 * move, and the screen carried on as though they had not tapped.
 *
 * moveWrite.js has its own unit cases. They are not enough, and the first
 * attempt at covering this screen proved it: three source-scanning cases went
 * green against a build where all four move handlers had been reverted to bare
 * writes, because the regexes matched a `commitMove` helper that nothing
 * called and accepted a `.catch(() => {})` — the SILENT-SWALLOW form, which is
 * strictly worse than the reported fault, since a bare `await` at least
 * reached window.onunhandledrejection and produced the log line this change
 * came from. One of them also passed with `hideDrawReveal`'s body gutted, which
 * leaves the phantom card up for ever.
 *
 * So this renders the real component, taps the real pile, and looks at what is
 * on screen. It is the only thing here that can tell a wired-up fix from a
 * helper sitting unused beside the handlers that need it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { REFUSED_MSG, DROPPED_MSG } from '../../../utils/social/moveWrite';

const h = vi.hoisted(() => ({
  room: null,
  /** How the next updateDoc answers: 'ok' | 'refused' | 'dropped'. */
  answer: 'ok',
  writes: 0,
  errors: [],
}));

vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ path: `${col}/${id}` }),
  collection: (_db, ...segs) => ({ path: segs.join('/'), query: true }),
  query: (ref) => ref,
  orderBy: () => ({}), limit: () => ({}), where: () => ({}),
  deleteField: () => 'DELETE',
  serverTimestamp: () => 'NOW',
  getDoc: async () => ({ exists: () => false, data: () => ({}) }),
  getDocs: async () => ({ docs: [], empty: true }),
  addDoc: async () => ({ id: 'x' }),
  setDoc: async () => {},
  deleteDoc: async () => {},
  increment: (n) => ({ __increment: n }),
  // The room document for the screen, and an empty list for RoomChat's
  // message query — which is a collection ref rather than a doc ref.
  onSnapshot: (ref, cb) => {
    if (ref?.query) cb({ docs: [] });
    else cb({ exists: () => true, data: () => h.room });
    return () => {};
  },
  updateDoc: async (_ref, data) => {
    // ONLY the moves are counted. This screen also writes a presence
    // heartbeat on mount and every 8s, so a plain call count would be two
    // before the first tap and would drift with any future heartbeat.
    if (Object.keys(data || {}).some(k => k.startsWith('gameState'))) h.writes += 1;
    if (h.answer === 'refused') {
      throw Object.assign(new Error('Missing or insufficient permissions.'),
        { code: 'permission-denied' });
    }
    if (h.answer === 'dropped') throw new Error('unavailable');
  },
  runTransaction: async () => {},
}));
vi.mock('../../../utils/errorLog', () => ({
  logClientError: (arg) => { h.errors.push(arg); return Promise.resolve(true); },
}));
// sound.js is deliberately NOT mocked: getAudioContext answers null when the
// Web Audio API is missing, which it is in jsdom, so every play* call is a
// no-op here and the real import keeps one fewer thing to drift.
vi.mock('../../../utils/economy/shop', () => ({ fetchEquipped: async () => ({}) }));
vi.mock('../../../utils/social/friends', () => ({
  setActiveGame: async () => {}, clearActiveGame: async () => {},
}));
vi.mock('../../../utils/winStreak', () => ({
  recordGameResult: async () => {}, AI_WIN_COINS: 10, HUMAN_WIN_COINS: 25,
}));

const { default: GolfMultiplayerGame } =
  await import('../../../pages/games/golf/GolfMultiplayerGame');
const { buildInitialMultiplayerState } =
  await import('../../../pages/games/golf/utils/gameLogic');

/** A room mid-round with the turn on 'me' and no card drawn yet. */
function roomMidTurn() {
  const gs = buildInitialMultiplayerState(
    [{ uid: 'me', name: 'Me' }, { uid: 'them', name: 'Them' }], { totalRounds: 3 },
  );
  return {
    hostUid: 'them',          // NOT the host: a non-host is who the rules refuse
    players: gs.players,
    presence: { me: Date.now(), them: Date.now() },
    gameState: {
      ...gs,
      phase: 'playing',
      currentPlayerUid: 'me',
      turnStep: 'draw',
      setupFlips: { me: 2, them: 2 },
    },
  };
}

const paint = () => render(
  <MemoryRouter initialEntries={['/golf/game/ABCD']}>
    <Routes>
      <Route path="/golf/game/:roomId" element={<GolfMultiplayerGame />} />
    </Routes>
  </MemoryRouter>,
);

/** The face-down deck pile, which is only given a click handler while it is
 *  this player's turn to draw — so finding it also checks the turn is live. */
const deckPile = (c) => c.querySelector('.golf-card.face-down.selectable');
const toast = (c) => c.querySelector('.golf-toast')?.textContent || '';
const revealed = (c) => !!c.querySelector('.golf-draw-reveal');

const tap = async (el) => { await act(async () => { el.click(); }); };

beforeEach(() => {
  h.room = roomMidTurn(); h.answer = 'ok'; h.writes = 0; h.errors.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); });

describe('drawing from the deck when the write goes through', () => {
  it('shows the card and says nothing', async () => {
    // The control. Every case below is about something appearing on a refusal,
    // and all of them would pass against a build that toasted on every draw.
    const { container } = paint();
    const pile = deckPile(container);
    expect(pile, 'the deck was not tappable on this player\'s own turn').toBeTruthy();
    await tap(pile);
    expect(h.writes).toBe(1);
    expect(revealed(container), 'the drawn card was never shown').toBe(true);
    expect(toast(container), 'a successful draw showed an error').toBe('');
    expect(h.errors, 'a successful draw filed a fault').toHaveLength(0);
  });
});

describe('THE REFUSED MOVE THE LOG REPORTED', () => {
  it('TELLS THE PLAYER, instead of carrying on as if they had not tapped', async () => {
    /**
     * The fault, from the player's side. Sabotage: revert handleDrawDeck to a
     * bare `await updateDoc(...)` — with or without a `.catch(() => {})` on
     * it — and this fails, because nothing puts anything on screen.
     */
    h.answer = 'refused';
    const { container } = paint();
    await tap(deckPile(container));
    expect(toast(container), 'the tap was refused and the screen said nothing')
      .toBe(REFUSED_MSG);
  });

  it('TAKES THE CARD REVEAL BACK DOWN', async () => {
    /**
     * The reveal is painted the instant the pile is tapped, before the write
     * that draws the card. A refused draw used to leave a card the player was
     * shown and never got, floating over a board about to snap back to
     * somebody else's turn.
     *
     * Sabotage: delete `if (!ok) hideDrawReveal();`, or gut hideDrawReveal's
     * body, and this fails. The gutted-body version is the one a counting
     * test could not see: clearTimeout alone kills the auto-hide as well, so
     * the phantom card stays up for ever.
     */
    h.answer = 'refused';
    const { container } = paint();
    await tap(deckPile(container));
    expect(revealed(container), 'a card the player never got is still on the felt')
      .toBe(false);
  });

  it('writes down the game and the TAP, which the reported line could not', async () => {
    h.answer = 'refused';
    const { container } = paint();
    await tap(deckPile(container));
    expect(h.errors).toHaveLength(1);
    expect(h.errors[0].where, 'still the anonymous promise bucket').toBe('card-move');
    expect(h.errors[0].error.message).toContain('golf draw from the deck refused');
  });

  it('asks ONCE, because a refusal is a verdict', async () => {
    // commitWithRetry used to spend 1.6 seconds of backoff on a refusal its
    // own header admitted would be refused just as firmly on the tenth try.
    h.answer = 'refused';
    const { container } = paint();
    await tap(deckPile(container));
    expect(h.writes).toBe(1);
  });

  it('and takes the discard the same way', async () => {
    // Four handlers were written the same way, so four is how many could have
    // produced the report. This is the second of them through the real UI.
    h.answer = 'refused';
    const { container } = paint();
    const discard = container.querySelector('.golf-felt-pile .golf-card.selectable:not(.face-down)')
      || [...container.querySelectorAll('.golf-felt-pile .selectable')].at(-1);
    expect(discard).toBeTruthy();
    await tap(discard);
    expect(toast(container)).toBe(REFUSED_MSG);
    expect(revealed(container)).toBe(false);
    expect(h.errors[0].error.message).toContain('golf take the discard refused');
  });
});

describe('a move that was simply lost', () => {
  it('BLAMES THE CONNECTION, not a turn that had passed', async () => {
    /**
     * The two failures need different sentences: one is fixed by waiting a
     * second and the other by a better signal. Telling somebody on a bad
     * connection that the game had moved on is a lie, and the other way round
     * sends somebody to reset a router over a race they lost fairly.
     */
    h.answer = 'dropped';
    const { container } = paint();
    await tap(deckPile(container));
    // waitFor rather than a plain assertion: a dropped write is RETRIED, and
    // commitWithRetry's real backoff is 400ms then 1200ms. Nothing is said
    // until all three attempts are spent, which is the point of it — the
    // first two failures describe a problem that has not happened yet.
    await waitFor(() => expect(toast(container)).toBe(DROPPED_MSG), { timeout: 4000 });
    expect(toast(container)).not.toBe(REFUSED_MSG);
    expect(h.writes, 'a dropped packet was not retried').toBeGreaterThan(1);
  });
});

describe('the screen still works', () => {
  it('renders the felt and the turn message at all', async () => {
    // Cheap, and it is what makes every other case above meaningful: a
    // component that threw on mount would leave the queries returning null
    // and the toast assertions passing on an empty document.
    const { container } = paint();
    expect(container.querySelector('.golf-felt'), 'the screen did not render').toBeTruthy();
    expect(screen.getByText(/draw from deck or take discard/i)).toBeTruthy();
  });
});
