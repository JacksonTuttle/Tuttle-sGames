/**
 * authLayoutAutoplay.test.jsx — a background video that will not autoplay
 * must not file a crash report, and must not follow the player off the screen.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "The request is not allowed by the user agent or the platform in the current
 * context, possibly because the user denied permission." — `where: promise`,
 * route **`/home`**, build 2.141.0.0. Two stack frames, `play@[native code]`
 * and one minified function, which resolved against that exact build to
 * AuthLayout's autoplay retry.
 *
 * The route is the interesting half. All of this code is on the SIGN-IN
 * screen; the fault was reported from the home screen, because the retry
 * listener went on `window` and the cleanup never took it off. It survived
 * signing in and fired on the next tap, wherever that was, against a <video>
 * that had been unmounted — and its rejection was not caught either way.
 *
 * ── WHAT jsdom CAN AND CANNOT DO HERE ───────────────────────────────────────
 *
 * jsdom has no media stack, so `play()` is stubbed on the prototype. That is
 * the whole of what these cases need: every one of them is about what happens
 * to the PROMISE and to the LISTENER, and neither depends on a frame of video
 * ever being decoded.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import AuthLayout from '../../pages/auth/AuthLayout';

/** The autoplay policy's refusal, word for word from the report. */
const REFUSAL = 'The request is not allowed by the user agent or the platform '
  + 'in the current context, possibly because the user denied permission.';

const h = { calls: 0, refused: [], answer: 'refused' };

/**
 * ── TWO WRONG WAYS TO CHECK THIS, BOTH OF WHICH PASSED WITH THE FIX GONE ────
 *
 * The thing under test is whether a rejection ESCAPES, and the two obvious
 * ways to look for that are both blind here.
 *
 * `process.on('unhandledRejection')` never fired. That was the first version
 * of this file, and every case in it passed with the `catch` deleted.
 *
 * The reason is the second trap, and it is worth writing down: `vi.spyOn`
 * CANNOT be used for this. Vitest tracks `mock.settledResults`, so the spy
 * attaches its own handler to whatever promise the mocked function returns —
 * which means a rejection handed back through a spy has already been handled
 * before the code under test sees it, and can never look unhandled to Node or
 * to anything else. The spy was quietly answering the question.
 *
 * So `play` is replaced on the prototype by hand, and whether it was HELD is
 * observed on the promise itself: did the caller attach a handler? `swallow`
 * is the handler kept back for this file's own tidying up, so the bookkeeping
 * does not become the very thing it is checking for.
 */
function refusedPlay() {
  const p = Promise.reject(new DOMException(REFUSAL, 'NotAllowedError'));
  const realCatch = p.catch.bind(p);
  const rec = { handled: false, swallow: () => realCatch(() => {}) };
  p.then = (...a) => { rec.handled = true; return Promise.prototype.then.apply(p, a); };
  p.catch = (...a) => { rec.handled = true; return realCatch(...a); };
  h.refused.push(rec);
  return p;
}

/** Nothing the component does is left pending by the time this returns. */
const settle = () => act(async () => {
  await new Promise(resolve => { setTimeout(resolve, 0); });
});

const loaded = (c) => act(() => {
  c.querySelector('video').dispatchEvent(new Event('loadedmetadata'));
});

/** How many refusals the component was handed and did not hold. */
const escaped = () => h.refused.filter(r => !r.handled).length;

let realPlay;
beforeEach(() => {
  h.calls = 0; h.refused = []; h.answer = 'refused';
  realPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function play() {
    h.calls += 1;
    if (h.answer === 'nothing') return undefined;   // older WebKit
    if (h.answer === 'ok') return Promise.resolve();
    return refusedPlay();
  };
});
afterEach(() => {
  HTMLMediaElement.prototype.play = realPlay;
  // AFTER every assertion, through the handler held back above, so an unheld
  // rejection cannot turn into noise in somebody else's test file.
  h.refused.forEach(r => r.swallow());
});

describe('autoplay being refused', () => {
  it('DOES NOT BECOME A CRASH REPORT', async () => {
    /**
     * The fault. Sabotage: drop the `?.catch(() => {})` from tryPlay, or the
     * one on the first attempt, and the refusal reaches the unhandled
     * handler — which in the app is installGlobalErrorLogging, writing a
     * `where: promise` line about a background video.
     */
    const { container } = render(<AuthLayout><p>hi</p></AuthLayout>);
    loaded(container);
    await settle();
    act(() => { window.dispatchEvent(new Event('click')); });
    await settle();
    expect(h.refused.length, 'play() was never refused, so nothing was tested')
      .toBeGreaterThan(1);
    expect(escaped(), 'a refused background video left a rejection loose, which '
      + 'installGlobalErrorLogging writes down as a where: promise fault')
      .toBe(0);
  });

  it('asks again on the next tap, which is the point of the retry', async () => {
    // The control. Every other case here is about something NOT happening, and
    // all of them would pass against a build that had simply deleted the
    // retry — which is the behaviour the retry exists to fix: a video that
    // stays frozen for the whole visit on a phone in Low Power Mode.
    const { container } = render(<AuthLayout><p>hi</p></AuthLayout>);
    loaded(container);
    await settle();
    const asked = h.calls;
    act(() => { window.dispatchEvent(new Event('click')); });
    await settle();
    expect(h.calls, 'the next tap did not retry').toBeGreaterThan(asked);
  });

  it('asks on a touch as well as a click', async () => {
    // `touchstart` is what shipped, and Safari grants activation on the touch
    // going UP rather than down — so the one that shipped is kept and the one
    // that works is added, rather than swapping a working path for a theory.
    const { container } = render(<AuthLayout><p>hi</p></AuthLayout>);
    loaded(container);
    await settle();
    const asked = h.calls;
    act(() => { window.dispatchEvent(new Event('touchstart')); });
    await settle();
    expect(h.calls).toBeGreaterThan(asked);
  });
});

describe('leaving the sign-in screen', () => {
  it('TAKES THE RETRY WITH IT, which is why the fault said /home', async () => {
    /**
     * The second half of the fault, and the half the route named: the listener
     * went on `window` and the cleanup only removed the one on the <video>, so
     * it survived signing in and fired on the home screen against an
     * unmounted element.
     *
     * Sabotage: delete either window.removeEventListener from the cleanup and
     * this fails.
     */
    const { container, unmount } = render(<AuthLayout><p>hi</p></AuthLayout>);
    loaded(container);
    await settle();
    unmount();
    const asked = h.calls;
    act(() => {
      window.dispatchEvent(new Event('click'));
      window.dispatchEvent(new Event('touchstart'));
    });
    await settle();
    expect(h.calls, 'a tap on a later screen played a video '
      + 'that is no longer on the page').toBe(asked);
    expect(escaped()).toBe(0);
  });
});

describe('autoplay that works, which is the normal case', () => {
  it('plays once and listens for nothing', async () => {
    h.answer = 'ok';
    const { container } = render(<AuthLayout><p>hi</p></AuthLayout>);
    loaded(container);
    await settle();
    expect(h.calls).toBe(1);
    // No retry was armed, so a tap must not ask again — a listener left on
    // the window for a video that is already playing is the leak above with
    // nothing visible to give it away.
    act(() => { window.dispatchEvent(new Event('click')); });
    await settle();
    expect(h.calls, 'a retry was armed for a video that was already playing').toBe(1);
  });

  it('survives a browser whose play() returns nothing at all', async () => {
    // Older WebKit returned undefined rather than a promise, which is the
    // whole reason the original code tested for it. `?.catch` keeps that.
    h.answer = 'nothing';
    const { container } = render(<AuthLayout><p>hi</p></AuthLayout>);
    expect(() => loaded(container)).not.toThrow();
    await settle();
    expect(escaped()).toBe(0);
  });
});
