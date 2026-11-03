/**
 * eggRunReadout.test.jsx — the admin's view of where a run has got to.
 *
 * ── WHY THIS PANEL EXISTS, WHICH IS THE POINT OF TESTING IT ─────────────────
 *
 * The egg has exactly one piece of feedback and it fires on the eighteenth
 * tap. A run that dies on tap six is indistinguishable from a run that never
 * started, from a phone on a build that predates the feature. That cost two
 * rounds of guessing at a bug report — one guess right, one wrong — when the
 * run was a number the whole time.
 *
 * So the thing to hold is that the number is TRUE and that looking at it does
 * not change it. A readout that lied, or that reset the run by being opened,
 * would be worse than none.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act } from '@testing-library/react';
import EggRunReadout from '../../components/EggRunReadout';
import {
  noteEggStep, eggProgress, __resetEggProgress, EGG_SEQUENCE,
} from '../../utils/easterEgg';

const body = () => document.body.textContent;
/** The panel reads on an interval, so let one fire. */
const settle = async () => { await act(async () => { vi.advanceTimersByTime(600); }); };

beforeEach(() => {
  __resetEggProgress();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => { vi.useRealTimers(); });

describe('what it says', () => {
  it('SAYS ZERO WHEN NOTHING IS IN PROGRESS, and names the first tap', async () => {
    render(<EggRunReadout />);
    await settle();
    expect(body()).toContain(`0 / ${EGG_SEQUENCE.length}`);
    expect(body(), 'it does not say where to start').toMatch(/dealer-voice button/i);
  });

  it('COUNTS A RUN IN PROGRESS AND NAMES THE NEXT TAP', async () => {
    /**
     * The whole job. Five taps of the dealer voice, walk to Settings, and the
     * panel says 5/18 and "Friends — Add". That one sentence is what two
     * rounds of guessing were substituting for.
     *
     * Sabotage: read a snapshot once on mount instead of on the interval and
     * this still passes — so the case below taps AFTER the render.
     */
    render(<EggRunReadout />);
    await settle();
    await act(async () => { for (let i = 0; i < 5; i++) noteEggStep('sound'); });
    await settle();
    expect(body()).toContain(`5 / ${EGG_SEQUENCE.length}`);
    expect(body()).toMatch(/Friends — Add/);
  });

  it('counts the Friends half too, so the readout covers all three screens', async () => {
    render(<EggRunReadout />);
    for (let i = 0; i < 5; i++) noteEggStep('sound');
    await act(async () => {
      for (const t of ['friends:add', 'friends:stats', 'friends:requests', 'friends:friends', 'friends:add']) {
        noteEggStep(t);
      }
    });
    await settle();
    expect(body()).toContain(`10 / ${EGG_SEQUENCE.length}`);
    expect(body(), 'it does not point at the shop next').toMatch(/Shop — the coin balance/);
  });

  it('NEVER SHOWS A COUNTDOWN, because there is no longer a clock to count', async () => {
    /**
     * This case used to be "SAYS SO WHEN THE MINUTE RAN OUT". The window is
     * gone on request, so the state it described cannot happen — and the
     * danger now is the opposite one: a stale "0s left" or "out of time"
     * sitting on an admin panel whose entire job is telling the truth about a
     * run. A run waits as long as the tab is open.
     *
     * Sabotage: put the countdown back and this fails.
     */
    render(<EggRunReadout />);
    for (let i = 0; i < 5; i++) noteEggStep('sound');
    await act(async () => { vi.advanceTimersByTime(5 * 60000); });
    await settle();
    expect(body(), 'a dead clock is still on screen').not.toMatch(/out of time|left in the minute|\d+s/);
    expect(body(), 'five minutes of waiting cost the run')
      .toContain(`5 / ${EGG_SEQUENCE.length}`);
  });

  it('TELLS THEM WHAT A STUCK ZERO MEANS, which is the likeliest answer of all', async () => {
    // A phone on a cached bundle from before the feature shipped taps and
    // nothing moves. Without this sentence that reads as "the egg is broken".
    render(<EggRunReadout />);
    await settle();
    expect(body()).toMatch(/running a build from before the easter egg shipped/i);
    expect(body()).toMatch(/reload/i);
  });
});

describe('looking at it', () => {
  it('DOES NOT DISTURB THE RUN', async () => {
    /**
     * The property that makes the panel usable at all: you have to walk to
     * Settings to read it, and if that walk cost the run it would only ever
     * show a dead one. Switching tabs emits no token, and this renders,
     * unmounts and re-renders without touching the count.
     */
    for (let i = 0; i < 5; i++) noteEggStep('sound');
    const first = render(<EggRunReadout />);
    await settle();
    first.unmount();
    render(<EggRunReadout />);
    await settle();
    expect(eggProgress().at, 'opening the readout moved the run').toBe(5);
    expect(body()).toContain(`5 / ${EGG_SEQUENCE.length}`);
  });

  it('stops reading when it goes away', async () => {
    // It polls twice a second for ever otherwise, on a screen somebody leaves
    // open.
    const spy = vi.spyOn(globalThis, 'clearInterval');
    const { unmount } = render(<EggRunReadout />);
    unmount();
    expect(spy, 'the poll outlives the panel').toHaveBeenCalled();
    spy.mockRestore();
  });
});
