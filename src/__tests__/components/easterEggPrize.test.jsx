/**
 * easterEggPrize.test.jsx — what the player is actually told.
 *
 * easterEgg.test.js proves the sequence and the bound. This renders the thing
 * at the end of it, because ten billion coins landing with nothing on screen is
 * indistinguishable from the egg not working — and this modal appears at most
 * once per account, so nobody will find it broken by accident.
 *
 * The four answers are four different sentences on purpose:
 *
 *   paid      the prize, with the number
 *   already   not an error. The taps still work afterwards, so somebody
 *             showing a friend how to do it runs the whole sequence again.
 *   guest     guests hold no balance to pay into
 *   failed    the server did not answer; NOTHING WAS USED UP, and saying so
 *             is the difference between "try again" and "you wasted it"
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

const h = vi.hoisted(() => ({ answer: { paid: true, amount: 10000000000 }, throws: false, calls: 0, errors: [] }));

vi.mock('../../utils/easterEggClaim', () => ({
  claimEasterEgg: async () => {
    h.calls += 1;
    if (h.throws) throw Object.assign(new Error('unavailable'), { code: 'unavailable' });
    return h.answer;
  },
}));
vi.mock('../../utils/errorLog', () => ({
  logClientError: (arg) => { h.errors.push(arg); return Promise.resolve(true); },
}));

const { default: EasterEggPrize } = await import('../../components/EasterEggPrize');
const { noteEggStep, EGG_SEQUENCE, EGG_PRIZE, __resetEggProgress } =
  await import('../../utils/easterEgg');

/** Do the whole thing, which is what fires the modal. Inside act() because
 *  the last tap sets state on a mounted component, exactly as a real tap
 *  does. */
const findIt = () => act(() => {
  EGG_SEQUENCE.forEach((t, i) => noteEggStep(t, i * 1000));
});

const body = () => document.body.textContent;

beforeEach(() => {
  __resetEggProgress();
  h.answer = { paid: true, amount: EGG_PRIZE }; h.throws = false; h.calls = 0; h.errors = [];
});
afterEach(() => { vi.restoreAllMocks(); });

describe('before anybody finds it', () => {
  it('SHOWS NOTHING AT ALL', async () => {
    // It is mounted on the Shop for everybody, every visit. If it painted so
    // much as a wrapper it would be on the most-looked-at screen in the app.
    const { container } = render(<EasterEggPrize />);
    expect(container.innerHTML, 'the prize modal renders something on an ordinary visit').toBe('');
    expect(h.calls, 'it asked the server without being asked to').toBe(0);
  });

  it('and a partial run does not fire it', async () => {
    const { container } = render(<EasterEggPrize />);
    act(() => { EGG_SEQUENCE.slice(0, -1).forEach((t, i) => noteEggStep(t, i * 1000)); });
    await waitFor(() => expect(container.innerHTML).toBe(''));
    expect(h.calls).toBe(0);
  });
});

describe('finding it', () => {
  it('SAYS SO, AND SAYS HOW MUCH', async () => {
    /**
     * Sabotage: unsubscribe the listener, or stop rendering on 'paid', and
     * the coins land in silence.
     */
    render(<EasterEggPrize />);
    findIt();
    // Waited on the NUMBER, not on the heading: the heading is the same while
    // the claim is still in flight, so matching it would pass against a build
    // that never finished claiming.
    await waitFor(() => expect(body()).toContain(EGG_PRIZE.toLocaleString()));
    expect(body()).toMatch(/Easter egg found/i);
    expect(h.calls, 'it did not actually claim anything').toBe(1);
  });

  it('asks the server exactly once', async () => {
    // The claim is ten billion coins. A double-send is harmless because the
    // server refuses the second, but it would file an `already` against
    // somebody who had just found it, which reads as a bug.
    render(<EasterEggPrize />);
    findIt();
    await waitFor(() => expect(body()).toContain(EGG_PRIZE.toLocaleString()));
    expect(h.calls).toBe(1);
  });

  it('closes, and stays closed', async () => {
    render(<EasterEggPrize />);
    findIt();
    await waitFor(() => expect(screen.getByText(/Spend it/i)).toBeTruthy());
    fireEvent.click(screen.getByText(/Spend it/i));
    await waitFor(() => expect(document.querySelector('.egg-overlay')).toBeNull());
  });
});

describe('the three answers that are not a payout', () => {
  it('TELLS A REPEAT FINDER THE TRUTH rather than an error', async () => {
    /**
     * The taps keep working after the prize has been paid — there is no way to
     * switch them off per account without asking the server on every tap. So
     * somebody showing a friend how to do it runs the whole thing again, and
     * "already" has to read as an answer rather than a failure.
     *
     * Sabotage: make the server throw on a repeat instead of answering, and
     * this becomes the 'failed' sentence plus a crash report.
     */
    h.answer = { paid: false, reason: 'already' };
    render(<EasterEggPrize />);
    findIt();
    await waitFor(() => expect(body()).toMatch(/already found this one/i));
    expect(body(), 'it showed a prize it did not pay').not.toContain(EGG_PRIZE.toLocaleString());
    expect(h.errors, 'a repeat find filed a crash report').toHaveLength(0);
  });

  it('tells a guest why there is nowhere to put it', async () => {
    h.answer = { paid: false, reason: 'guest' };
    render(<EasterEggPrize />);
    findIt();
    await waitFor(() => expect(body()).toMatch(/don.t hold a balance/i));
  });

  it('SAYS NOTHING WAS USED UP when the server does not answer', async () => {
    /**
     * The important half of this case. They did eighteen taps in a minute and
     * got nothing; if the screen implies the egg is spent, they stop trying —
     * and it is still sitting there unclaimed, because a failed call writes
     * nothing at all.
     */
    h.throws = true;
    render(<EasterEggPrize />);
    findIt();
    await waitFor(() => expect(body()).toMatch(/couldn.t be fetched/i));
    expect(body()).toMatch(/Nothing was used up/i);
    // And it is worth a line: this is the only trace there would be.
    expect(h.errors, 'a failed ten-billion-coin claim left no trace').toHaveLength(1);
    expect(h.errors[0].where).toBe('easter-egg');
    expect(h.errors[0].where.length, 'errorLog truncates `where` at 16')
      .toBeLessThanOrEqual(16);
  });
});
