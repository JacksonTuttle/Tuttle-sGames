/**
 * gamePlayLog.test.js — one visit to a game screen is one play, and exactly one.
 *
 * ── WHY THE DEDUPE IS THE WHOLE TEST ────────────────────────────────────────
 *
 * The count rides on setActiveGame, which every game screen already calls on
 * mount. That choke point is what stops a future screen being silently missing
 * from the admin ranking — but it also means the counter is called from a React
 * effect, and effects re-run whenever their dependencies change. Several
 * screens re-run theirs routinely: Blackjack calls setActiveGame again every
 * time a player sits down or stands up, and Daily Racer when its boot state
 * moves.
 *
 * Without the dedupe those are all separate plays, and the panel reports that
 * Blackjack is the most played game in the app because it is the one that
 * re-renders most. That is the failure this file exists for, and it is the
 * quiet kind: a wrong ranking looks exactly like a right one.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const setDocMock = vi.fn(async () => {});
let existing = null;
let guest = false;

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'ann' } } }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, col, id) => ({ _col: col, _id: id })),
  getDoc: vi.fn(async () => ({ exists: () => existing !== null, data: () => existing })),
  setDoc: (...a) => setDocMock(...a),
  serverTimestamp: vi.fn(() => 'ts'),
}));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => guest }));
vi.mock('../../utils/golf/dailyGolf', () => ({ todayDateStr: () => '2026-09-01' }));

const { noteGamePlay, endGamePlay, _resetGamePlayLog } = await import('../../utils/stats/gamePlayLog');

beforeEach(() => {
  setDocMock.mockClear();
  existing = null;
  guest = false;
  _resetGamePlayLog();
});

/** The row that was written, or undefined. */
const written = () => setDocMock.mock.calls.at(-1)?.[1];
const writtenId = () => setDocMock.mock.calls.at(-1)?.[0]?._id;

describe('what gets counted', () => {
  it('records a play when a game screen opens', async () => {
    await noteGamePlay('ann', { game: 'blackjack', status: 'playing' });
    expect(setDocMock).toHaveBeenCalledTimes(1);
    expect(written()).toMatchObject({ uid: 'ann', day: '2026-09-01', game: 'blackjack', n: 1 });
    expect(writtenId()).toBe('ann_2026-09-01_blackjack');
  });

  it('adds to a count already recorded today', async () => {
    existing = { n: 4 };
    await noteGamePlay('ann', { game: 'slots', status: 'playing' });
    expect(written().n).toBe(5);
  });

  it('counts the Word Hunt friends room, which is a different status', async () => {
    await noteGamePlay('ann', { game: 'wordHunt', status: 'friends' });
    expect(setDocMock).toHaveBeenCalledTimes(1);
  });

  it('does NOT count sitting in a lobby', async () => {
    await noteGamePlay('ann', { game: 'golf', status: 'lobby' });
    expect(setDocMock, 'a lobby was counted as a game played').not.toHaveBeenCalled();
  });

  it('does NOT count watching a table or the shop', async () => {
    await noteGamePlay('ann', { game: 'blackjack', status: 'watching' });
    await noteGamePlay('ann', { status: 'shopping' });
    expect(setDocMock).not.toHaveBeenCalled();
  });

  it('does NOT count a game key it has never heard of', async () => {
    // The rules refuse it too. Stopping it here means the refusal is never the
    // thing that has to hold, and a typo does not fill the log with denials.
    await noteGamePlay('ann', { game: 'chess', status: 'playing' });
    expect(setDocMock).not.toHaveBeenCalled();
  });

  it('does NOT count a guest', async () => {
    // Their uid is new every session, so each visit would leave a row nothing
    // ever writes to again — the unbounded collection the id bound prevents.
    guest = true;
    await noteGamePlay('ann', { game: 'craps', status: 'playing' });
    expect(setDocMock).not.toHaveBeenCalled();
  });

  it('does nothing without a uid, rather than throwing', async () => {
    await expect(noteGamePlay(undefined, { game: 'craps', status: 'playing' }))
      .resolves.toBeUndefined();
    expect(setDocMock).not.toHaveBeenCalled();
  });
});

describe('one visit is one play', () => {
  it('DOES NOT COUNT AGAIN when the screen re-renders', async () => {
    /**
     * The one that matters. Blackjack calls setActiveGame every time somebody
     * sits down or stands up; without this the game that re-renders most wins
     * the ranking, whatever anybody actually played.
     */
    for (let i = 0; i < 5; i++) {
      await noteGamePlay('ann', { game: 'blackjack', status: 'playing' });
    }
    expect(setDocMock, 'a re-render counted as another game played')
      .toHaveBeenCalledTimes(1);
  });

  it('counts again after the screen is left', async () => {
    await noteGamePlay('ann', { game: 'blackjack', status: 'playing' });
    endGamePlay();
    await noteGamePlay('ann', { game: 'blackjack', status: 'playing' });
    expect(setDocMock).toHaveBeenCalledTimes(2);
  });

  it('counts a DIFFERENT game opened straight after', async () => {
    // Navigating game to game without the unmount landing first must not be
    // swallowed, or a session of five different games records one.
    await noteGamePlay('ann', { game: 'blackjack', status: 'playing' });
    await noteGamePlay('ann', { game: 'craps', status: 'playing' });
    expect(setDocMock).toHaveBeenCalledTimes(2);
    expect(written().game).toBe('craps');
  });

  it('lets the play be retried when the write failed', async () => {
    // Offline, or rules refused. The visit was real; marking it counted when
    // nothing was stored would lose it for good.
    setDocMock.mockRejectedValueOnce(new Error('offline'));
    await noteGamePlay('ann', { game: 'slots', status: 'playing' });
    await noteGamePlay('ann', { game: 'slots', status: 'playing' });
    expect(setDocMock, 'a failed write left the play permanently uncounted')
      .toHaveBeenCalledTimes(2);
  });
});

describe('the ceiling', () => {
  it('stops climbing rather than being refused outright', async () => {
    // The rule caps n at 500. Writing 501 is simply denied, and a denied write
    // in a catch is silent — this way the row parks at the cap on purpose.
    existing = { n: 500 };
    await noteGamePlay('ann', { game: 'slots', status: 'playing' });
    expect(written().n).toBe(500);
  });

  it('treats a corrupt stored count as a fresh start', async () => {
    existing = { n: 'lots' };
    await noteGamePlay('ann', { game: 'slots', status: 'playing' });
    expect(written().n, 'a broken row poisons every later write with NaN').toBe(1);
  });
});
