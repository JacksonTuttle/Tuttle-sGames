/**
 * eggStepToast.test.jsx — the nudge that appears mid-run.
 *
 * It shows up over a screen somebody is still tapping, on a one-minute clock.
 * So the two things that matter are that it SAYS something at the right
 * moment, and that it CANNOT COST THEM THE RUN — a toast that swallowed one
 * tap would break the very sequence it had just congratulated, and there would
 * be nothing on screen to explain it.
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import EggStepToast from '../../components/EggStepToast';
import { noteEggStep, __resetEggProgress, EGG_TOAST_MS } from '../../utils/easterEgg';

const body = () => document.body.textContent;
const toast = () => document.querySelector('.egg-toast');

/** Five taps of the dealer voice — the end of step one. */
const stepOne = () => act(() => { for (let i = 0; i < 5; i++) noteEggStep('sound'); });
/** And the five Friends tabs after it. */
const stepTwo = () => act(() => {
  for (const t of ['friends:add', 'friends:stats', 'friends:requests', 'friends:friends', 'friends:add']) {
    noteEggStep(t);
  }
});

beforeEach(() => { __resetEggProgress(); vi.useFakeTimers({ shouldAdvanceTime: true }); });
afterEach(() => { vi.useRealTimers(); });

describe('before a step lands', () => {
  it('SHOWS NOTHING AT ALL', () => {
    // It is mounted on Roulette and Friends for everybody, every visit.
    const { container } = render(<EggStepToast />);
    expect(container.innerHTML, 'it paints something on an ordinary visit').toBe('');
  });

  it('and four taps is not five', () => {
    render(<EggStepToast />);
    act(() => { for (let i = 0; i < 4; i++) noteEggStep('sound'); });
    expect(toast(), 'it spoke before the step was finished').toBeNull();
  });
});

describe('when a step lands', () => {
  it('SAYS THEY HAVE STARTED SOMETHING', () => {
    /**
     * What was asked for: "so they know they started it". Sabotage: drop the
     * subscription and five taps pass in silence, which is the state this
     * was asked to fix.
     */
    render(<EggStepToast />);
    stepOne();
    expect(toast()).toBeTruthy();
    expect(body()).toMatch(/started something/i);
  });

  it('says something DIFFERENT after step two', () => {
    // Two identical toasts would read as the first one firing twice.
    render(<EggStepToast />);
    stepOne();
    const first = body();
    stepTwo();
    expect(body()).toMatch(/two down/i);
    expect(body(), 'both steps say the same thing').not.toBe(first);
  });

  it('GOES BY ITSELF, with nothing to dismiss', () => {
    // There is no button on it on purpose: they are mid-sequence and on a
    // clock, and anything asking to be tapped is a tap spent on the toast.
    render(<EggStepToast />);
    stepOne();
    expect(toast()).toBeTruthy();
    act(() => { vi.advanceTimersByTime(EGG_TOAST_MS + 100); });
    expect(toast(), 'the toast is still on screen').toBeNull();
    expect(document.querySelector('.egg-toast button'), 'it asks to be dismissed').toBeNull();
  });

  it('a second step restarts the clock rather than inheriting the first', () => {
    // Step two landing late in step one's three seconds must get its own
    // three, not whatever was left.
    render(<EggStepToast />);
    stepOne();
    act(() => { vi.advanceTimersByTime(EGG_TOAST_MS - 200); });
    stepTwo();
    act(() => { vi.advanceTimersByTime(400); });
    expect(toast(), 'step two was cut short by step one\'s timer').toBeTruthy();
    expect(body()).toMatch(/two down/i);
  });
});

describe('what it must never do', () => {
  it('NEVER TAKES A TAP', () => {
    /**
     * The load-bearing property. It is fixed over the top of the screen the
     * player is still working — Roulette's header, the Friends sub-tabs — and
     * the run it is congratulating is on a one-minute clock. One swallowed tap
     * and the sequence dies silently.
     *
     * Sabotage: remove `pointer-events: none` from EggStepToast.css and this
     * fails. Read from the stylesheet because jsdom computes no layout and
     * would report the same thing either way.
     */
    const css = readFileSync('src/components/EggStepToast.css', 'utf8');
    const rule = css.match(/\.egg-toast\s*\{[^}]*\}/)[0];
    expect(rule, 'the toast can swallow a tap on the screen underneath it')
      .toMatch(/pointer-events:\s*none/);
  });

  it('does not break the screen when a step lands after it unmounts', () => {
    // Roulette unmounts the moment they leave for Friends, and step two lands
    // over there. A stale listener writing into a dead component is a React
    // warning at best and a crash on somebody's phone at worst.
    const { unmount } = render(<EggStepToast />);
    unmount();
    expect(() => { stepOne(); stepTwo(); }).not.toThrow();
  });

  it('is announced to a screen reader without stealing focus', () => {
    // aria-live, not a dialog: it is a passing remark, and a player mid-run
    // must not have the focus pulled out of what they are tapping.
    render(<EggStepToast />);
    stepOne();
    expect(toast().getAttribute('aria-live')).toBe('polite');
    expect(toast().getAttribute('role')).toBe('status');
  });
});
