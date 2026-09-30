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
import { render, cleanup, act, fireEvent } from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));

const { default: Trial } = await import('../../pages/games/turtle/trials');
const { READY_MS } = await import('../../pages/games/turtle/trials/useReady');
const { ringTiming, KNOT_STRANDS, KNOT_MS } = await import('../../utils/turtle/escapeTrials');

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

/**
 * ── "CAN WE MAKE IT KNOWN WHAT THE USER CLICKS?" ────────────────────────────
 *
 * Memory chain is six identical links. A correct tap changed nothing on the
 * tile — the only sign a press had landed was the "N to go" counter above,
 * which is not where anybody is looking while pointing at a tile. So you could
 * not tell a tap that missed from a tap that worked, or which link you hit.
 */
describe('Memory chain shows what was pressed', () => {
  /**
   * PINNED TO ONE TILE, and that is what makes the repeat case real.
   *
   * memoryChain turns each roll into a tile, so Math.random fixed at 0.5 gives
   * a sequence that is the same link over and over — which is the ordinary
   * play this is about: a chain repeats tiles, and pressing the same one twice
   * in a row is a CORRECT answer, not a mistake. Without pinning it, the
   * second press landed on a trial the first press had already lost, and the
   * case passed or failed on the luck of the draw.
   */
  const play = async (roll = 0.5) => {
    const seen = [];
    vi.spyOn(Math, 'random').mockReturnValue(roll);
    render(<Trial id="chain" hardness={4} ctx={CTX} onDone={(h) => seen.push(h)} />);
    // Let the sequence play itself out, then it hands over to the player.
    await tick(12000);
    return seen;
  };
  /** The tile that sequence is made of, read from the model rather than
   *  guessed — a changed tile count would otherwise silently aim this at the
   *  wrong button. */
  const RIGHT = Math.floor(0.5 * 6);
  const cells = () => [...document.querySelectorAll('.tt-trial-cell')];
  const pressedNow = () => cells().findIndex(c => c.className.includes('pressed'));

  it('LIGHTS THE TILE THE PLAYER PRESSED', async () => {
    await play();
    expect(cells().length, 'the chain never handed over to the player').toBe(6);
    await act(async () => { fireEvent.pointerDown(cells()[0]); });
    expect(pressedNow(), 'nothing showed which link was pressed').toBe(0);
  });

  it('AND LIGHTS IT AGAIN WHEN THE SAME TILE IS PRESSED TWICE', async () => {
    /**
     * The case a naive fix misses, and the reason the state carries a counter.
     * A sequence repeats tiles, so pressing the same one twice in a row is
     * ordinary play — and `setPressed(i)` with the value it already holds is a
     * no-op in React, so the second press would light nothing at all. That is
     * precisely the press a player most needs confirmed.
     *
     * Driven by pressing one tile, letting the flash expire, and pressing the
     * same tile again. Whether the taps are right or wrong does not matter:
     * the flash is shown before the answer is judged, on purpose, so a wrong
     * tap still shows what was hit.
     */
    await play();
    await act(async () => { fireEvent.pointerDown(cells()[RIGHT]); });
    expect(pressedNow()).toBe(RIGHT);
    await tick(400);
    expect(pressedNow(), 'the flash never cleared').toBe(-1);
    await act(async () => { fireEvent.pointerDown(cells()[RIGHT]); });
    expect(pressedNow(), 'the same tile pressed twice lit only once').toBe(RIGHT);
  });

  it('CLEARS, so the flash means THIS press and not the last one', async () => {
    await play();
    await act(async () => { fireEvent.pointerDown(cells()[1]); });
    expect(pressedNow()).toBe(1);
    await tick(400);
    expect(pressedNow(), 'the tile stayed lit and stopped meaning anything').toBe(-1);
  });
});

/**
 * ── UNTIE THE KNOT: 25 SCATTERED STRANDS AGAINST A TEN-SECOND CLOCK ────────
 *
 * "Make untie the knot 1-25. And make it within 10 seconds. Also don't make it
 * so easy where it is all in line from 1-25."
 *
 * The scatter and the limit are pinned in escapeTrials.test.js, which is where
 * the numbers live — so nothing here names a number, and the limit moving from
 * ten seconds to twenty needed no edit in this file. What is pinned HERE is that the component actually uses
 * them: that twenty-five cells are drawn, that the clock genuinely ends the
 * trial, and that the order is still enforced.
 */
describe('Untie the knot', () => {
  const open = (onVerdict = () => {}) => render(
    <Trial id="knot" hardness={4} ctx={CTX} onDone={onVerdict} />,
  );
  const cells = () => [...document.querySelectorAll('.tt-trial-cell')];
  /** The cell showing a given number, which is the only way to tap one now
   *  that position and number are no longer the same thing. */
  const cellFor = (n) => cells().find(c => c.textContent.trim() === String(n));

  it('DRAWS ALL TWENTY-FIVE STRANDS', async () => {
    open();
    await tick(READY_MS + 50);
    expect(cells()).toHaveLength(KNOT_STRANDS);
    // And every number from 1 to 25 is actually reachable on screen - a layout
    // that lost one would be a knot nobody could finish.
    for (let n = 1; n <= KNOT_STRANDS; n += 1) {
      expect(cellFor(n), `strand ${n} is not on the board`).toBeTruthy();
    }
  });

  it('RUNS OUT WHEN ITS LIMIT SAYS, which is the point of the change', async () => {
    /**
     * Sabotage: drop the interval and this never reports anything. It matters
     * more than it looks — the knot is timed now, so the callback is held by
     * identity; if it were not, the parent's one-second redraw would restart
     * this clock and the ten seconds would never elapse at all. That failure
     * looks like a trial that simply works, which is why it needs a case.
     */
    const seen = [];
    open((hit) => seen.push(hit));
    await tick(READY_MS + KNOT_MS - 500);
    expect(seen, 'the knot gave up early').toEqual([]);
    await tick(1000);
    expect(seen, 'the limit never ran out').toEqual([false]);
  });

  it('COUNTS DOWN WHERE THE PLAYER CAN SEE IT', async () => {
    // A limit with nothing counting down is a trial that ends for no reason
    // the player can name, which is the complaint this whole run of work
    // started from.
    open();
    await tick(READY_MS + 100);
    const early = document.querySelector('.tt-trial-say').textContent;
    await tick(3000);
    const later = document.querySelector('.tt-trial-say').textContent;
    expect(early, 'no clock is shown at all').toMatch(/[\d.]+s/);
    expect(later, 'the clock on screen never moved').not.toBe(early);
  });

  it('STILL REFUSES A STRAND OUT OF ORDER', async () => {
    const seen = [];
    open((hit) => seen.push(hit));
    await tick(READY_MS + 50);
    await act(async () => { fireEvent.pointerDown(cellFor(2)); });
    expect(seen, 'pulling 2 before 1 was accepted').toEqual([false]);
  });

  it('AND ACCEPTS THEM IN ORDER, all twenty-five of them', async () => {
    // The other half: a knot that refused everything would pass the case above
    // and be unfinishable. Played properly, straight through.
    const seen = [];
    open((hit) => seen.push(hit));
    await tick(READY_MS + 50);
    for (let n = 1; n <= KNOT_STRANDS; n += 1) {
      await act(async () => { fireEvent.pointerDown(cellFor(n)); });
    }
    expect(seen, 'a perfectly played knot was not a win').toEqual([true]);
  });
});

