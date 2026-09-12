/**
 * engineGearbox.test.js — the racing engine shifts, and shifts in the right
 * places.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "For the racing games, can we make it so that the sound shifts? Right now it
 * just sounds like a static noise."
 *
 * The pitch was mapped straight off road speed, and a car in a race sits near
 * the top of that range almost the whole lap — so the note did too. A gearbox
 * makes the pitch follow REVS, which climb, drop at each upshift and climb
 * again. That sawtooth is what the ear recognises as a car accelerating.
 *
 * ── WHY THESE ARE NOT AUDIO TESTS ───────────────────────────────────────────
 *
 * engineSound.test.js drives the real setEngineSpeed through a hand-written
 * fake AudioContext and can say a frequency went down. It cannot say the box
 * shifted where it should, held a gear on a boundary instead of fluttering, or
 * never produced revs outside 0..1 — and those are the things that decide
 * whether it sounds like a gearbox or like a broken one. They are pure
 * functions of one number, so they are tested as such.
 */
import { describe, it, expect } from 'vitest';
import {
  GEAR_TOPS, TOP_GEAR, REVS_AFTER_SHIFT, SHIFT_HYSTERESIS, LAUNCH_FRAC,
  gearFor, revsFor, engineStep,
} from '../../utils/engineGearbox';

/** Drive from a standstill to top speed in `steps` frames, remembering the
 *  gear between them the way the audio loop does. Returns every step. */
function accelerate(steps = 400) {
  const out = [];
  let gear = 0;
  for (let i = 0; i <= steps; i++) {
    const s = engineStep(i / steps, gear);
    gear = s.gear;
    out.push({ f: i / steps, ...s });
  }
  return out;
}

describe('the gear table', () => {
  it('ends at top speed, and only there', () => {
    expect(GEAR_TOPS[TOP_GEAR]).toBe(1);
    expect(GEAR_TOPS.slice(0, -1).every(t => t < 1)).toBe(true);
  });

  it('climbs, so every gear covers some speed', () => {
    for (let i = 1; i < GEAR_TOPS.length; i++) {
      expect(GEAR_TOPS[i], `gear ${i} covers no speed`).toBeGreaterThan(GEAR_TOPS[i - 1]);
    }
    expect(GEAR_TOPS[0]).toBeGreaterThan(0);
  });

  it('is wider than its own hysteresis in every gear', () => {
    // A gear narrower than the margin could be shifted INTO and never OUT of,
    // because the speed that entered it would already be past the point that
    // gives it up. The box would be stuck one gear high on the way down.
    for (let i = 1; i < GEAR_TOPS.length; i++) {
      expect(GEAR_TOPS[i] - GEAR_TOPS[i - 1]).toBeGreaterThan(SHIFT_HYSTERESIS * 2);
    }
    expect(GEAR_TOPS[0]).toBeGreaterThan(SHIFT_HYSTERESIS * 2);
  });

  it('gets off the line before first gear ends', () => {
    expect(LAUNCH_FRAC).toBeLessThan(GEAR_TOPS[0]);
  });
});

describe('IT SHIFTS — the whole request', () => {
  it('goes up through every gear on the way to top speed', () => {
    const run = accelerate();
    const gears = [...new Set(run.map(s => s.gear))];
    expect(gears, 'not every gear was used on a full-throttle run')
      .toEqual([...Array(TOP_GEAR + 1).keys()]);
  });

  it('DROPS THE REVS AT EACH UPSHIFT, which is the shift you hear', () => {
    const run = accelerate();
    const shifts = run.filter((s, i) => i > 0 && s.gear > run[i - 1].gear);
    expect(shifts).toHaveLength(TOP_GEAR);
    for (const s of shifts) {
      const before = run[run.indexOf(s) - 1];
      expect(s.revs, `the shift into gear ${s.gear} did not drop the revs`)
        .toBeLessThan(before.revs - 0.3);
    }
  });

  it('reaches the top of the rev range in every gear before shifting', () => {
    // Otherwise a gear is given up early and the sweep is cut short — the
    // sound of a car that never quite gets going.
    const run = accelerate(2000);
    for (let g = 0; g < TOP_GEAR; g++) {
      const last = run.filter(s => s.gear === g).at(-1);
      expect(last.revs, `gear ${g} shifted before redline`).toBeGreaterThan(0.97);
    }
  });

  it('climbs continuously within a gear', () => {
    // The old map curved f² and the new one is linear per gear; either way the
    // one thing a gear may not do is go backwards while the car speeds up.
    const run = accelerate(2000);
    for (let i = 1; i < run.length; i++) {
      if (run[i].gear !== run[i - 1].gear) continue;
      expect(run[i].revs).toBeGreaterThanOrEqual(run[i - 1].revs - 1e-9);
    }
  });

  it('LANDS EACH UPSHIFT WELL ABOVE IDLE — a shift, not a stall', () => {
    // A drop to idle is a stall with a recovery, which sounds worse than the
    // drone it replaces; a drop of almost nothing is a wobble. Absolute
    // numbers here on purpose: a case that compared the landing to
    // REVS_AFTER_SHIFT passed with that constant set to zero, because it was
    // checking the code against itself.
    const run = accelerate(2000);
    const shifts = run.filter((s, i) => i > 0 && s.gear > run[i - 1].gear);
    expect(shifts.length).toBe(TOP_GEAR);
    for (const s of shifts) {
      expect(s.revs, `the shift into gear ${s.gear} fell to a stall`).toBeGreaterThan(0.2);
      expect(s.revs, `the shift into gear ${s.gear} barely dropped`).toBeLessThan(0.5);
    }
    // And the constant they land on is inside the same band, said once.
    expect(REVS_AFTER_SHIFT).toBeGreaterThan(0.2);
    expect(REVS_AFTER_SHIFT).toBeLessThan(0.5);
  });

  it('reports the shift on the frame it happens, and only that frame', () => {
    // The audio loop lifts the volume off for a moment on `shifted`. Reported
    // late, the lift lands after the pitch has already dropped and reads as a
    // hiccup; reported on every frame in the new gear, the engine is quiet
    // for the whole gear.
    const run = accelerate();
    const flagged = run.filter(s => s.shifted).length;
    const actual = run.filter((s, i) => i > 0 && s.gear > run[i - 1].gear).length;
    expect(flagged).toBe(actual);
    expect(flagged).toBe(TOP_GEAR);
  });

  it('does NOT report a downshift as a shift', () => {
    // Braking: the pitch RISES on a downshift, and ducking the volume under
    // that reads as a stumble rather than a gearchange.
    expect(engineStep(0.2, 3).shifted).toBe(false);
    expect(engineStep(0.2, 3).gear).toBeLessThan(3);
  });
});

describe('it does not flutter', () => {
  it('HOLDS A GEAR ON THE BOUNDARY rather than flipping every frame', () => {
    // The failure that would sound worse than the drone: a car holding a
    // steady speed that happens to sit on a shift point, with the gear — and
    // the pitch — flipping up and down sixty times a second.
    const edge = GEAR_TOPS[2];
    let gear = gearFor(edge + 0.001, 2);   // just over: shifts up to 3
    expect(gear).toBe(3);
    // Now sit on the line and wobble across it by a FIXED amount — a hundredth
    // of top speed, which is the kind of jitter a steady throttle actually has.
    // Not scaled by SHIFT_HYSTERESIS: a version of this case that wobbled by a
    // fraction of the margin passed with the margin set to zero, because the
    // wobble went to zero with it and the speed never left the line at all.
    expect(0.01, 'the jitter is wider than the margin, so this case cannot pass')
      .toBeLessThan(SHIFT_HYSTERESIS);
    const seen = new Set();
    for (let i = 0; i < 200; i++) {
      const f = edge + Math.sin(i) * 0.01;
      gear = gearFor(f, gear);
      seen.add(gear);
    }
    expect([...seen], 'the gear flickered on a steady speed').toEqual([3]);
  });

  it('does give the gear up once speed falls clearly below it', () => {
    // The margin must not become a ratchet. A car that slows for a corner has
    // to come back down through the box, or every corner exit is in top.
    expect(gearFor(GEAR_TOPS[2] - SHIFT_HYSTERESIS - 0.01, 3)).toBe(2);
    expect(gearFor(0, 5)).toBe(0);
  });

  it('can take more than one gear in a single frame', () => {
    // A boost pad, or a dropped frame on an old phone. A box that changes by
    // one gear per call would sit two gears low and sound like it was lugging.
    expect(gearFor(1, 0)).toBe(TOP_GEAR);
    expect(gearFor(0, TOP_GEAR)).toBe(0);
  });
});

describe('the edges', () => {
  it('idles when stopped', () => {
    expect(revsFor(0, 0)).toBe(0);
    expect(engineStep(0, 0)).toEqual({ gear: 0, revs: 0, shifted: false });
  });

  it('redlines in top gear at top speed', () => {
    expect(revsFor(1, TOP_GEAR)).toBeCloseTo(1, 9);
  });

  it('never leaves 0..1, whatever it is handed', () => {
    for (const f of [-1, 0, 0.5, 1, 2, NaN, undefined, null, 'fast']) {
      for (const g of [-3, 0, 2, TOP_GEAR, 99, NaN, undefined]) {
        const r = revsFor(f, g);
        expect(r, `revsFor(${f}, ${g})`).toBeGreaterThanOrEqual(0);
        expect(r).toBeLessThanOrEqual(1);
        const gg = gearFor(f, g);
        expect(gg).toBeGreaterThanOrEqual(0);
        expect(gg).toBeLessThanOrEqual(TOP_GEAR);
      }
    }
  });

  it('holds the revs at the shift floor while a downshift is being held off', () => {
    // In the hysteresis gap the speed is genuinely below the gear's bottom.
    // Clamped, that is the floor; unclamped, it would be a negative rev count
    // and a pitch below idle.
    const inGap = GEAR_TOPS[2] - SHIFT_HYSTERESIS * 0.5;
    expect(revsFor(inGap, 3)).toBeCloseTo(REVS_AFTER_SHIFT, 9);
  });
});
