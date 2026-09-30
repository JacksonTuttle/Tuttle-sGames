/**
 * trialMotion.test.jsx — the two trials that move something must move it to
 * where the player is looking.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "These are the games that don't work." Against the current, screenshotted
 * mid-play: two brown rocks pinned to the top edge of the stage, the turtle
 * sitting at the bottom, and nothing between them. It was not frozen — the
 * rocks were moving. They were moving 26 pixels, along the top, upwards.
 *
 * The row was positioned with `transform: translateY(P%)`, and a percentage
 * inside a transform resolves against the ELEMENT'S OWN height, not its
 * parent's. The row is 26px tall in a 170px stage, so the entire animation was
 * a 26-pixel shuffle that ran 100% → 0% — away from the swimmer, who sat 127px
 * below and was never approached. The collision was then judged halfway
 * through that shuffle, near the top, on a rock the player could never see
 * arrive. A static-looking picture, then a life gone for no visible reason.
 *
 * Three tumblers had the milder version of the same thing: the fall ran the
 * pin's TOP edge to the bottom of the shaft, so the last third of the window
 * in which a catch was allowed happened with the pin already past the floor
 * and clipped by `overflow: hidden`.
 *
 * ── WHY THE ASSERTIONS ARE ABOUT DISTANCE, NOT ABOUT CSS PROPERTIES ─────────
 *
 * escapeTrials.test.js already pins the arithmetic — that rockTopPct spans the
 * stage, that the row's middle is level with the swimmer at ROCK_CROSS. All of
 * that was true of a component still writing the broken transform, because
 * pure functions cannot tell you whether anything calls them.
 *
 * So these read what the COMPONENT actually wrote to the DOM after real frames
 * have been driven, and ask how far it got. A trial that writes the wrong
 * property, or the right property with the wrong number, fails here whatever
 * the registry says.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));

const { default: Trial } = await import('../../pages/games/turtle/trials');
const { READY_MS } = await import('../../pages/games/turtle/trials/useReady');
const {
  currentRun, SWIMMER_AT, ROCK_H, tumblerSpeeds, TUMBLER_SLOT, TUMBLER_PIN,
} = await import('../../utils/turtle/escapeTrials');

const CTX = { shell: 5, equipped: undefined, lockScale: 1, lockIndex: 0 };

/** jsdom never runs rAF, so the frames are driven by hand off one clock. */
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

/** Where an element has been placed down the stage, in percent, or null if
 *  nothing has placed it at all. */
const topPct = (sel) => {
  const raw = document.querySelector(sel)?.style.top || '';
  const m = /^(-?[\d.]+)%$/.exec(raw);
  return m ? Number(m[1]) : null;
};

describe('Against the current brings the rocks to the turtle', () => {
  const HARDNESS = 5;
  const run = currentRun(HARDNESS);

  it('WALKS A ROCK ROW ALL THE WAY DOWN THE STAGE, past him', async () => {
    /**
     * The case the report was about. Sampled across one row's travel, the row
     * has to be seen both well above the swimmer and well below him — which is
     * false for any animation confined to the top of the stage, whatever
     * property it is written with.
     *
     * Sabotage: restore `transform: translateY((1 - travelled % 1) * 100%)` and
     * this fails with "the rocks never reached him", because nothing ever
     * writes `top` at all.
     */
    // THE GAPS ARE LAID OUT WITH Math.random, AND HE HAS TO SURVIVE THEM. The
    // row stops being drawn the moment a rock takes him, so an unsteered
    // turtle would end the trial at the first crossing and the samples would
    // stop just short of the very moment this case is about. Pinned at the
    // middle, which puts the gap under his starting position.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    render(<Trial id="current" hardness={HARDNESS} ctx={CTX} onDone={() => {}} />);
    await tick(READY_MS);

    const rowMs = 1000 / run.speed;
    const seen = [];
    // A whole row's travel and a little over, so the samples span the moment
    // the row is level with him rather than stopping just before it.
    for (let i = 0; i < 20; i += 1) {
      await tick(rowMs / 18);
      const at = topPct('.tt-trial-rocks');
      if (at !== null) seen.push(at);
    }

    expect(seen.length, 'the row was never positioned by the component at all')
      .toBeGreaterThan(6);
    expect(Math.min(...seen), 'the row never starts above him')
      .toBeLessThan(SWIMMER_AT - ROCK_H);
    expect(Math.max(...seen), 'the rocks never reached him')
      .toBeGreaterThan(SWIMMER_AT);
    // And it travelled a real distance rather than shuffling on the spot. The
    // broken version covered 15% of the stage; a row crossing him covers most
    // of it.
    expect(Math.max(...seen) - Math.min(...seen), 'the row barely moved')
      .toBeGreaterThan(40);
  });

  it('JUDGES THE TOUCH WHEN THE ROCKS ARE ON HIM, not a third of a stage early',
    async () => {
    /**
     * The other half of the reported bug, and the half that survived the first
     * version of this file.
     *
     * The hit was tested at `within > 0.5` — the halfway point of a row's
     * travel — while the row is level with the swimmer at about 0.73. Even
     * once the rocks were travelling the whole stage, a literal 0.5 would end
     * the trial with the row still a third of a stage ABOVE him: a life gone
     * while the screen plainly shows a clear gap in front of the turtle. That
     * is the same complaint as the original report with the numbers fixed, so
     * it needs its own case.
     *
     * Asserted by putting him OUTSIDE the gap and reading where the row had
     * got to at the moment the trial called it a loss.
     *
     * Sabotage: put `0.5` back and the row is 54% down a stage whose swimmer
     * is at 84%, which fails here by name.
     */
    // A gap over on the right, with him left at the middle — so the first row
    // takes him, and it takes him at a moment this can measure.
    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    const verdicts = [];
    let whenJudged = null;
    render(<Trial id="current" hardness={HARDNESS} ctx={CTX}
      onDone={(hit) => { whenJudged = topPct('.tt-trial-rocks'); verdicts.push(hit); }} />);
    await tick(READY_MS);
    await tick((1000 / run.speed) * 1.1);

    expect(verdicts, 'he was never taken, so nothing was judged').toEqual([false]);
    expect(whenJudged, 'the row was never positioned').not.toBeNull();
    // The row's MIDDLE against his, with one frame of slack: the deciding
    // frame returns before it redraws, so the last position on screen is a
    // frame behind the crossing.
    expect(whenJudged + ROCK_H / 2, 'he was taken by rocks that had not reached him')
      .toBeGreaterThan(SWIMMER_AT - 12);
  });

  it('MOVES DOWN, WHICH IS THE DIRECTION HE IS IN', async () => {
    // The old animation ran 100% → 0%: upward, away from him. A row that
    // travelled the whole stage in the wrong direction would satisfy the
    // distance checks above on their own.
    render(<Trial id="current" hardness={HARDNESS} ctx={CTX} onDone={() => {}} />);
    await tick(READY_MS);
    const rowMs = 1000 / run.speed;
    await tick(rowMs / 8);
    const early = topPct('.tt-trial-rocks');
    await tick(rowMs / 4);
    const later = topPct('.tt-trial-rocks');
    expect(early, 'nothing positioned the row').not.toBeNull();
    expect(later, 'the rocks are travelling away from him').toBeGreaterThan(early);
  });
});

describe('Three tumblers keeps the pin where it can be caught', () => {
  const HARDNESS = 5;

  it('DROPS THE PIN INTO THE GREEN, and leaves it in sight there', async () => {
    /**
     * The window in which a catch is allowed used to end with the pin behind
     * `overflow: hidden` — the player was asked to press on something that was
     * no longer on screen.
     *
     * Read off the DOM across the whole fall: once the pin is low enough to
     * catch, its BOTTOM edge must still be inside the shaft.
     *
     * Sabotage: write `at * 100` back into Tumblers.jsx and the pin's bottom
     * reaches 111% of the shaft, which fails here by name.
     */
    render(<Trial id="tumblers" hardness={HARDNESS} ctx={CTX} onDone={() => {}} />);
    await tick(READY_MS);

    const fallMs = 1000 / tumblerSpeeds(HARDNESS)[0];
    let reachedSlot = false;
    let worstBottom = 0;
    for (let i = 0; i < 24; i += 1) {
      await tick(fallMs / 26);
      const at = topPct('.tt-trial-pin');
      if (at === null) continue;
      worstBottom = Math.max(worstBottom, at + TUMBLER_PIN);
      if (at >= 100 - TUMBLER_SLOT) reachedSlot = true;
    }

    expect(reachedSlot, 'the pin never reached the slot it has to be caught in')
      .toBe(true);
    expect(worstBottom, 'the pin fell out of sight while it was still catchable')
      .toBeLessThanOrEqual(100);
  });
});
