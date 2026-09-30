/**
 * trialSay.test.jsx — the line that says what is happening may not say the
 * wrong thing.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "These are the games that don't work", with a screenshot of Close the ring
 * on a Great Voyage: a green ring still two and a half times the size of the
 * mark, and the word **Now!** above it.
 *
 * Nothing had thrown. The line read `ready ? 'Now!' : 'Ready...'`, so from the
 * instant the ready beat ended until the ring went through — about 1,360 of
 * the 1,600 milliseconds a close takes on that road — the one line on screen
 * whose job is to report what is HAPPENING was displaying the word for "tap".
 * The button underneath says the same word, so a player doing exactly what the
 * screen told them lost a life, every time, and the screen said it again.
 *
 * That is the same failure as the bug before it — the game and the picture
 * disagreeing, and the picture being what people actually play — which is why
 * this file is about the SENTENCE rather than about the timing. The timing was
 * never wrong.
 *
 * ── WHY THIS IS NOT "ASSERT THE TEXT IS 'Closing...'" ───────────────────────
 *
 * A test that pinned the new wording would pass just as happily on a line that
 * said 'Closing...' for the whole trial and never changed — which is the same
 * bug wearing the other word. What has to be true is the RELATIONSHIP: the
 * line may say 'Now!' at a moment the tap would score, and may not at a moment
 * it would not. So the trial is driven to both kinds of moment and the line is
 * read at each.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));

const { default: Trial } = await import('../../pages/games/turtle/trials');
const { READY_MS } = await import('../../pages/games/turtle/trials/useReady');
const { ringTiming } = await import('../../utils/turtle/escapeTrials');

const CTX = { shell: 5, equipped: undefined, lockScale: 1, lockIndex: 0 };
const say = () => document.querySelector('.tt-trial-say')?.textContent?.trim();

/**
 * The same hand-cranked frame clock trialReady uses, and for the same reason:
 * jsdom never runs requestAnimationFrame, so without driving the frames here
 * the ring would sit at its starting size for ever and every assertion below
 * would be about a trial that never ran. See that file's note.
 */
let pending, nextId, clock;
beforeEach(() => {
  pending = new Map();
  nextId = 1;
  clock = 0;
  vi.stubGlobal('requestAnimationFrame', (cb) => { pending.set(nextId, cb); return nextId++; });
  vi.stubGlobal('cancelAnimationFrame', (id) => { pending.delete(id); });
  vi.stubGlobal('performance', { ...performance, now: () => clock });
  vi.useFakeTimers({ shouldAdvanceTime: false });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const tick = async (ms) => {
  const step = 8;
  for (let left = ms; left > 0; left -= step) {
    const dt = Math.min(step, left);
    clock += dt;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(dt);
      const due = [...pending.entries()];
      pending.clear();
      for (const [, cb] of due) cb(clock);
    });
  }
};

describe('Close the ring says what is actually happening', () => {
  const HARDNESS = 4;                       // the Great Voyage, as reported
  const t = ringTiming(HARDNESS);

  const open = () => render(
    <Trial id="ring" hardness={HARDNESS} ctx={CTX} onDone={() => {}} />,
  );

  it('DOES NOT SAY "Now!" WHILE THE RING IS STILL MILES AWAY', async () => {
    /**
     * The reported frame. A third of the way through the close, the ring is at
     * roughly twice the mark's size and a tap here loses a life — so this is
     * exactly the moment the old line was shouting Now!.
     *
     * Sabotage: put `ready ? 'Now!' : 'Ready...'` back and this fails here.
     */
    open();
    await tick(READY_MS + t.ms * 0.35);
    expect(say(), 'the line told the player to tap when tapping would lose')
      .not.toBe('Now!');
    expect(say(), 'the line went blank instead of reporting anything').toBeTruthy();
  });

  it('DOES SAY IT WHEN THE TAP WOULD ACTUALLY SCORE', async () => {
    // The other half, and the half that stops the fix being "never say Now!".
    // At the moment the ring meets the mark the word has to be there, or the
    // line is honest and useless.
    open();
    await tick(READY_MS + t.ms);
    expect(say(), 'the word never arrives, so the line is honest and useless')
      .toBe('Now!');
  });

  it('AND STOPS SAYING IT ONCE THE RING HAS GONE THROUGH', async () => {
    /**
     * Past the window a tap loses again, so the word has to go OUT again.
     *
     * This case exists because the first version of this file did not have it,
     * and sabotage found the hole: making the flag latch (`l => l || inWindow`)
     * passed every other case here. A word that comes on at the right moment
     * and then never leaves is right once and wrong afterwards, which is the
     * same class of lie as the bug being fixed.
     */
    open();
    await tick(READY_MS + t.ms * 0.5);
    expect(say(), 'the word was already on before the window').not.toBe('Now!');
    await tick(t.ms * 0.5);
    expect(say(), 'the word never lit at all').toBe('Now!');
    // Through the far side of the window and out.
    await tick(t.ms * t.slack * 2 + 60);
    expect(say(), 'the word latched on and never went out').not.toBe('Now!');
  });

  it('SAYS NOTHING TO ACT ON BEFORE THE BEAT', async () => {
    // The ready beat's own line. Its job is to say the trial has not started,
    // and 'Now!' during it would undo useReady's whole point.
    open();
    await tick(READY_MS - 100);
    expect(say()).toBe('Ready...');
  });
});
