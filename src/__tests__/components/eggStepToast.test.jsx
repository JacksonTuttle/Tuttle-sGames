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

// The toast also starts the admin attempt log, which is Firestore's business
// and not this file's — eggAttemptLog.test.js owns it.
vi.mock('../../utils/eggAttemptLog', () => ({ startEggAttemptLog: () => {} }));

const { default: EggStepToast } = await import('../../components/EggStepToast');
const { noteEggStep, __resetEggProgress, EGG_TOAST_MS } = await import('../../utils/easterEgg');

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

  it('POINTS AT FRIENDS AFTER STEP ONE, without naming the tab', () => {
    /**
     * What was asked for: a hint, "like 'tell your friends about it' (so the
     * hint is that they have to go the friends list area)".
     *
     * The screen, not the control. "Tell your friends" sends them to Friends
     * and leaves the four tabs to be worked out, which is the part that keeps
     * it a hunt. Sabotage: put the old "you have a minute" line back and this
     * fails with nothing else in the file noticing.
     */
    render(<EggStepToast />);
    stepOne();
    expect(body(), 'step one no longer hints at the Friends screen')
      .toMatch(/friends/i);
    expect(body(), 'the hint gives away which tab to tap')
      .not.toMatch(/\b(add|stats|requests)\b/i);
  });

  it('POINTS AT THE SHOP AFTER STEP TWO, without naming the control', () => {
    // "The second hint should be something like 'what would you buy?' So the
    // hint is that they have to go to the shop."
    render(<EggStepToast />);
    stepOne();
    stepTwo();
    expect(body(), 'step two no longer hints at the Shop').toMatch(/buy/i);
    expect(body(), 'the hint gives away which control to tap')
      .not.toMatch(/\b(balance|expand|collapse|inventory)\b/i);
  });

  it('and neither hint says the word "easter" or "egg"', () => {
    // The first one fires on five taps of a sound button, and some of those
    // people were adjusting the volume. Telling them outright what they have
    // walked into is the one thing an easter egg must not do.
    render(<EggStepToast />);
    stepOne();
    const one = body();
    stepTwo();
    for (const text of [one, body()]) {
      expect(text, 'the toast names the thing it is hinting at')
        .not.toMatch(/easter|\begg\b/i);
    }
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

describe('when a banked step is fumbled', () => {
  it('DOES NOT POP THE PREVIOUS STEP\'S TOAST ALL OVER AGAIN', () => {
    /**
     * THE REGRESSION BANKING WOULD HAVE CAUSED, caught before it shipped.
     *
     * A wrong tap now drops back TO a step boundary, and 10 means two things
     * at once: "step two just finished" and "step three was fumbled". The
     * toast fired on `at` LANDING on a boundary, so every fumble in step
     * three would have popped "Two down, one to go" again, and every fumble
     * in step two "You've started something" — a nudge congratulating you for
     * something you did ten taps ago, over and over, while you were trying to
     * concentrate.
     *
     * It fires on `at` going UP to a boundary now. Sabotage: change that back
     * to `state.at > 0` and this fails.
     */
    render(<EggStepToast />);
    stepOne();
    stepTwo();
    expect(body()).toMatch(/two down/i);
    act(() => { vi.advanceTimersByTime(EGG_TOAST_MS + 100); });
    expect(toast(), 'the step-two toast did not go away on its own').toBeNull();

    // Now fumble step three: one good tap, then a wrong one.
    act(() => { noteEggStep('shop:coins'); noteEggStep('friends:stats'); });
    expect(toast(), 'a fumble in step three re-announced step two').toBeNull();
  });

  it('and still announces a step the SECOND time it is genuinely reached', () => {
    // The other half, so the guard cannot be "never fire twice". Fumble step
    // two back to its start, do it properly, and the toast is owed.
    render(<EggStepToast />);
    stepOne();
    act(() => { vi.advanceTimersByTime(EGG_TOAST_MS + 100); });
    act(() => { noteEggStep('friends:add'); noteEggStep('shop:coins'); });   // fumbled
    expect(toast()).toBeNull();
    stepTwo();
    expect(body(), 'a step done properly on the second go said nothing')
      .toMatch(/two down/i);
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

  it('IS NOT CENTRED IN A WAY THAT HALVES ITS OWN WIDTH', () => {
    /**
     * THE BUG THIS EXISTS FOR, found by measuring and not by looking.
     *
     * It used to be `left: 50%; transform: translateX(-50%)`. That centres
     * correctly — and a fixed box with `left` set and no `right` shrink-fits
     * into HALF the viewport, 195px on a 390px phone, so `max-width: 330px`
     * never bound anything. The second line wrapped early and the transform
     * painted the too-narrow card neatly in the middle, so it looked
     * deliberate in every screenshot taken of it.
     *
     * Pinning both edges gives it the whole width to choose from. Asserted off
     * the stylesheet because jsdom computes no layout and would report the
     * same box either way; the real measurement is 263x53 centred at 390px,
     * one line each, against a true 390px containing block.
     */
    // COMMENTS STRIPPED FIRST. The rule's own comment names the shape it is
    // warning about, so a test reading the raw text fails on the warning —
    // which would be fixed by deleting the warning.
    const css = readFileSync('src/components/EggStepToast.css', 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = css.match(/\.egg-toast\s*\{[^}]*\}/)[0];
    expect(rule, 'the toast is centred off left:50% again, which caps it at half the screen')
      .not.toMatch(/left:\s*50%/);
    expect(rule, 'the toast no longer pins both edges, so it cannot use its max-width')
      .toMatch(/left:\s*0/);
    expect(rule).toMatch(/right:\s*0/);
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
