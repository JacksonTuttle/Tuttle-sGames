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
import { commitWithRetry, RETRY_DELAYS_MS } from '../../utils/social/commitTurn';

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
    // A permission that will be refused as firmly on the tenth try as on the
    // first, or a room somebody else already finished. Retrying into that is a
    // slower failure and a spinner nobody can escape.
    const write = vi.fn(() => Promise.reject(new Error('permission-denied')));
    const onFail = vi.fn();
    expect(await commitWithRetry(write, { onFail, sleep: nap })).toBe(false);
    expect(write).toHaveBeenCalledTimes(RETRY_DELAYS_MS.length + 1);
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(onFail.mock.calls[0][0].message).toBe('permission-denied');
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
