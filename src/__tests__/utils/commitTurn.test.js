/**
 * commitTurn.test.js — the one write in the app that several people wait on.
 *
 * Both call sites commit the AI's turn on the host's behalf, which is why this
 * exists at all: a dropped write there does not cost one player one move, it
 * stops the game. The AI never plays, everyone waits on a turn that will never
 * end, and there is nothing visibly wrong with the screen.
 *
 * A blind retry is only safe because of a property of these particular writes,
 * and it is worth being explicit about it: each one sets the whole `gameState`
 * to a value computed from the state that was read, so writing it twice lands
 * the same document twice. The same retry around a coin increment would be a
 * duplication bug.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { commitWithRetry, isRefusal, RETRY_DELAYS_MS } from '../../utils/social/commitTurn';

/** Never actually waits — the real delays add up to 1.6 seconds. */
const nap = () => Promise.resolve();

describe('committing a turn', () => {
  it('writes once when the write works', async () => {
    const write = vi.fn(() => Promise.resolve());
    const onFail = vi.fn();
    expect(await commitWithRetry(write, { onFail, sleep: nap })).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    expect(onFail).not.toHaveBeenCalled();
  });

  it('RECOVERS A TURN THAT FAILED ONCE, which is the realistic failure', async () => {
    // A phone that dropped a packet in a lift. Before this, that lost the turn
    // outright and stalled the game.
    const write = vi.fn()
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce(undefined);
    const onFail = vi.fn();
    expect(await commitWithRetry(write, { onFail, sleep: nap })).toBe(true);
    expect(write).toHaveBeenCalledTimes(2);
    expect(onFail, 'reported a failure that fixed itself').not.toHaveBeenCalled();
  });

  it('recovers on the last attempt too', async () => {
    const write = vi.fn()
      .mockRejectedValueOnce(new Error('1'))
      .mockRejectedValueOnce(new Error('2'))
      .mockResolvedValueOnce(undefined);
    expect(await commitWithRetry(write, { sleep: nap })).toBe(true);
    expect(write).toHaveBeenCalledTimes(RETRY_DELAYS_MS.length + 1);
  });

  it('GIVES UP AND SAYS SO rather than retrying for ever', async () => {
    // A room somebody else already finished, a deck that moved on. Retrying
    // into that is a slower failure and a spinner nobody can escape.
    const write = vi.fn(() => Promise.reject(new Error('unavailable')));
    const onFail = vi.fn();
    expect(await commitWithRetry(write, { onFail, sleep: nap })).toBe(false);
    expect(write).toHaveBeenCalledTimes(RETRY_DELAYS_MS.length + 1);
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(onFail.mock.calls[0][0].message).toBe('unavailable');
  });

  /**
   * ── A REFUSAL IS A VERDICT, NOT A DROPPED PACKET ──────────────────────────
   *
   * The header above already said this — a retry "does not pretend to fix ...
   * a permission that will be refused as firmly on the tenth try as on the
   * first" — and then retried those anyway. Three attempts, 1.6 seconds of
   * backoff, and three refusals in the log where one happened.
   *
   * The cost of that showed up on the slots stake, whose document carries a
   * ONE-SECOND rate limit: a settlement refused for any reason resent itself
   * twice inside that second, so a refusal with one cause could be reported as
   * another. See likelyCause in gamblingLedger.js.
   */
  describe('telling a refusal from a dropped packet', () => {
    it('RECOGNISES BOTH SHAPES FIRESTORE ARRIVES IN', () => {
      // `code` is the reliable half. The message is there because an error
      // that has crossed a `new Error(...)` boundary — several of the report
      // paths in this app build one — keeps the text and loses the code.
      expect(isRefusal({ code: 'permission-denied' })).toBe(true);
      expect(isRefusal(new Error('Missing or insufficient permissions.'))).toBe(true);
      expect(isRefusal(new Error('golf swap a card refused: Missing or insufficient permissions.'))).toBe(true);
    });

    it('does not mistake a lost connection for one', () => {
      // The whole value of the distinction. A build that answered true here
      // would stop retrying the realistic failure — a phone in a lift — which
      // is the reason this helper exists at all.
      expect(isRefusal(new Error('unavailable'))).toBe(false);
      expect(isRefusal(new Error('Failed to get document because the client is offline.'))).toBe(false);
      expect(isRefusal(null)).toBe(false);
      expect(isRefusal(undefined)).toBe(false);
    });

    it('STOPS AFTER ONE ATTEMPT, and still says so', async () => {
      /**
       * Sabotage: drop the `if (isRefusal(e)) break;` and this reads 3.
       */
      const write = vi.fn(() => Promise.reject(
        Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }),
      ));
      const onFail = vi.fn();
      const sleep = vi.fn(() => Promise.resolve());
      expect(await commitWithRetry(write, { onFail, sleep })).toBe(false);
      expect(write, 'a final verdict was asked for three times').toHaveBeenCalledTimes(1);
      expect(sleep, 'backed off before giving up on a refusal').not.toHaveBeenCalled();
      expect(onFail, 'the player was not told the move was refused').toHaveBeenCalledTimes(1);
    });

    it('still retries a refusal that arrives AFTER a dropped one', async () => {
      // The order matters: the first failure is retried, and the retry's
      // refusal ends it. A break that fired on the first error of any kind
      // would lose the recoverable case.
      const write = vi.fn()
        .mockRejectedValueOnce(new Error('unavailable'))
        .mockRejectedValueOnce(new Error('Missing or insufficient permissions.'));
      expect(await commitWithRetry(write, { sleep: nap })).toBe(false);
      expect(write).toHaveBeenCalledTimes(2);
    });
  });

  it('TELLS THE PLAYER ONCE, not once per attempt', async () => {
    // Three toasts saying the same thing is worse than one, and the first two
    // would be describing a problem that had not happened yet.
    const onFail = vi.fn();
    await commitWithRetry(() => Promise.reject(new Error('x')), { onFail, sleep: nap });
    expect(onFail).toHaveBeenCalledTimes(1);
  });

  it('waits between attempts, and not after the last one', async () => {
    // Sleeping and then giving up is just a slower failure.
    const sleep = vi.fn(() => Promise.resolve());
    await commitWithRetry(() => Promise.reject(new Error('x')), { onFail: () => {}, sleep });
    expect(sleep).toHaveBeenCalledTimes(RETRY_DELAYS_MS.length);
    expect(sleep.mock.calls.map(c => c[0])).toEqual(RETRY_DELAYS_MS);
  });

  it('BACKS OFF rather than hammering a struggling connection', async () => {
    // Three writes in the same tick is the worst thing to do to a phone that
    // just failed one — each delay has to be longer than the last.
    for (let i = 1; i < RETRY_DELAYS_MS.length; i++) {
      expect(RETRY_DELAYS_MS[i]).toBeGreaterThan(RETRY_DELAYS_MS[i - 1]);
    }
    expect(RETRY_DELAYS_MS.length, 'no retries at all').toBeGreaterThan(0);
  });

  it('survives a failure handler that itself throws', async () => {
    // onFail shows a toast and writes to the error log. If either threw, the
    // rejection would escape from inside the code handling a failure — which
    // is exactly the shape this whole change is about.
    const boom = () => { throw new Error('the toast blew up'); };
    await expect(
      commitWithRetry(() => Promise.reject(new Error('x')), { onFail: boom, sleep: nap }),
    ).resolves.toBe(false);
  });

  it('works with no handler at all', async () => {
    await expect(
      commitWithRetry(() => Promise.reject(new Error('x')), { sleep: nap }),
    ).resolves.toBe(false);
  });
});

describe('both AI turn commits actually use it', () => {
  // A wiring check, because the helper being correct is worth nothing if the
  // two places that stall a game still call updateDoc bare. These were the two
  // sites marked KNOWN GAP.
  const SITES = [
    'src/pages/games/golf/GolfMultiplayerGame.jsx',
    'src/pages/games/fivecrowns/FiveCrownsMultiplayerGame.jsx',
  ];

  it('and tell the player when the turn could not be saved', () => {
    for (const f of SITES) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, `${f} no longer retries the AI turn`).toContain('commitWithRetry(');
      expect(src, `${f} retries but never says anything when it gives up`)
        .toMatch(/onFail:[\s\S]{0,200}setToast/);
    }
  });

  it('leaves no bare swallowed turn commit behind', () => {
    // The original bug: `try { await updateDoc(...) } catch {}` around a turn.
    for (const f of SITES) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, `${f} still swallows a gameState write`)
        .not.toMatch(/try\s*\{\s*await updateDoc\(roomRef,\s*\{[^}]*gameState/);
    }
  });
});
