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
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');

const setDocMock = vi.fn(async () => {});
let guest = false;

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'ann' } } }));
/**
 * NO getDoc IN THIS MOCK, AND THAT IS THE POINT.
 *
 * There used to be one, because noteGamePlay read the day's running total
 * before writing total + 1. gamePlays is `allow read: if isAdminEmail()`, so
 * that read threw permission-denied for every non-admin, the catch swallowed
 * it, and nobody but the owner was ever counted — which is why the panel said
 * "one person" for a month. If this mock ever needs getDoc back, the read is
 * back too, and the counter is broken again for everybody else.
 */
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, col, id) => ({ _col: col, _id: id })),
  setDoc: (...a) => setDocMock(...a),
  increment: (n) => ({ __increment: n }),
  serverTimestamp: vi.fn(() => 'ts'),
}));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => guest }));
vi.mock('../../utils/golf/dailyGolf', () => ({ todayDateStr: () => '2026-09-01' }));

const { noteGamePlay, endGamePlay, _resetGamePlayLog } = await import('../../utils/stats/gamePlayLog');

beforeEach(() => {
  setDocMock.mockClear();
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
    expect(written()).toMatchObject({ uid: 'ann', day: '2026-09-01', game: 'blackjack' });
    expect(writtenId()).toBe('ann_2026-09-01_blackjack');
  });

  it('ADDS TO TODAY\'S COUNT WITHOUT READING IT FIRST', async () => {
    // The whole fix. An increment needs no read, and the read was the thing
    // that made this collection admin-only in practice: gamePlays is
    // `allow read: if isAdminEmail()`, so every other player's count was
    // thrown away by a permission error before the write was attempted.
    await noteGamePlay('ann', { game: 'slots', status: 'playing' });
    expect(written().n, 'the counter writes an absolute total again, which '
      + 'means it had to read one, which nobody but an admin may do')
      .toEqual({ __increment: 1 });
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
  /**
   * IT IS THE RULE'S NOW, AND THE TWO CASES THAT USED TO BE HERE ARE GONE
   * ON PURPOSE.
   *
   * They checked that the client parked the row at 500 rather than writing 501,
   * and that a corrupt stored count restarted at 1 instead of poisoning the row
   * with NaN. Both were about arithmetic done on a value READ back from the
   * document — and that read is what stopped anybody but an admin ever being
   * counted, because gamePlays is `allow read: if isAdminEmail()`.
   *
   * With an increment there is no read, no local total, and nothing to clamp or
   * to corrupt: the five-hundred-and-first visit in one day is refused by the
   * rule instead of held at the cap. Same outcome — the row stops climbing —
   * for a player nobody has ever come close to being. Keeping tests for
   * arithmetic that no longer exists would have meant keeping the arithmetic.
   */
  it('leaves the cap to the rule, and sends a bare increment', async () => {
    await noteGamePlay('ann', { game: 'slots', status: 'playing' });
    expect(written().n).toEqual({ __increment: 1 });
    expect(rules, 'the rule no longer caps n, so nothing does')
      .toMatch(/get\('n', 0\) <= 500/);
  });
});
