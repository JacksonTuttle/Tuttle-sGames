/**
 * slotsRollRetry.test.js — a draw that could not be made is tried once more,
 * and a draw that fails twice is logged with its cause.
 *
 * The log had "INTERNAL · slots-roll" three times in a day: a paid stake, a
 * function that was reached and could not finish, and nothing to say why.
 * The draw writes nothing when it fails, so the stake is still unrolled and
 * a second call is the same draw. Cases: a transient failure is retried once
 * and the second answer stands; a refusal (no stake) is neither retried nor
 * logged; a failure that repeats is logged ONCE, naming the code and cause.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ answers: [], calls: 0, logged: [], payloads: [] }));

vi.mock('../../firebase', () => ({ app: {}, db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn(), updateDoc: vi.fn(), writeBatch: vi.fn(),
  increment: vi.fn(), serverTimestamp: vi.fn(), onSnapshot: vi.fn(),
}));
vi.mock('firebase/functions', () => ({
  getFunctions: () => ({}),
  httpsCallable: () => async (payload) => {
    h.calls += 1;
    h.payloads.push(payload);
    const a = h.answers.shift();
    if (a instanceof Error) throw a;
    return { data: a };
  },
}));
vi.mock('../../utils/errorLog', () => ({ logClientError: vi.fn((e) => { h.logged.push(e); }) }));

const { rollSlotsJackpot } = await import('../../utils/casino/slotsJackpot');

const fail = (code, message, details) => Object.assign(new Error(message), { code, details });

beforeEach(() => { vi.useFakeTimers(); h.answers = []; h.calls = 0; h.logged = []; h.payloads = []; });
afterEach(() => vi.useRealTimers());

const roll = async () => {
  const p = rollSlotsJackpot();
  await vi.advanceTimersByTimeAsync(2000);
  return p;
};

describe('the grand draw', () => {
  it('TRIES ONCE MORE after a transient failure, and the second answer stands', async () => {
    h.answers = [fail('functions/aborted', 'The draw could not be made', { reason: 'transaction', cause: 'contention' }), { grand: true, amount: 1000000 }];
    expect(await roll()).toEqual({ tier: 'jackpot', amount: 1000000 });
    expect(h.calls).toBe(2);
    expect(h.logged, 'a draw that succeeded on the retry was logged as a fault').toEqual([]);
  });

  it('sends the SAME request the second time - an admin force stays a force', async () => {
    h.answers = [fail('functions/aborted', 'x', { reason: 'transaction' }), { grand: true, amount: 1000000 }];
    const p = rollSlotsJackpot({ force: true });
    await vi.advanceTimersByTimeAsync(2000);
    await p;
    expect(h.payloads).toEqual([{ force: true }, { force: true }]);
  });

  it('retries a bare internal too - the answer an older function gives', async () => {
    h.answers = [fail('functions/internal', 'INTERNAL'), { grand: false, amount: 0 }];
    expect(await roll()).toBeNull();
    expect(h.calls).toBe(2);
    expect(h.logged).toEqual([]);
  });

  it('does not retry or log a refusal for want of a stake', async () => {
    h.answers = [fail('functions/failed-precondition', 'No unrolled spin', { reason: 'no-stake' })];
    expect(await roll()).toBeNull();
    expect(h.calls).toBe(1);
    expect(h.logged).toEqual([]);
  });

  it('LOGS A REPEATED FAILURE ONCE, with the code and the cause in the line', async () => {
    h.answers = [
      fail('functions/aborted', 'The draw could not be made (x)', { reason: 'transaction', cause: '10 ABORTED: too much contention' }),
      fail('functions/aborted', 'The draw could not be made (x)', { reason: 'transaction', cause: '10 ABORTED: too much contention' }),
    ];
    expect(await roll()).toBeNull();
    expect(h.calls).toBe(2);
    expect(h.logged).toHaveLength(1);
    expect(h.logged[0].error.message).toMatch(/functions\/aborted/);
    expect(h.logged[0].error.message, 'the cause did not reach the log').toMatch(/contention/);
    expect(h.logged[0].where).toBe('slots-roll');
  });

  it('logs a refusal that is not about the stake without retrying', async () => {
    h.answers = [fail('functions/permission-denied', 'Only an admin can force a jackpot.')];
    expect(await roll()).toBeNull();
    expect(h.calls).toBe(1);
    expect(h.logged).toHaveLength(1);
  });
});
