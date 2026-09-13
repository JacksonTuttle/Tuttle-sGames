/**
 * racingMix.test.js — the racing layers sit where they should against each
 * other, by arithmetic, because nothing here can listen.
 *
 * ── WHY ARITHMETIC ──────────────────────────────────────────────────────────
 *
 * Seven sounds went into the racing games and jsdom has no audio, so none of
 * them has been HEARD from this side. What can be checked is what a gain
 * constant actually delivers to the speakers, and two of them were wrong in
 * ways a number can show:
 *
 *   · The grass rumble is white noise through a 160Hz lowpass. That keeps
 *     about 160/24000 of the noise's power — under one percent — so the
 *     amplitude out of the filter is roughly eight percent of the gain. At the
 *     first value, 0.05, the grass sat at a sixth of the engine and would
 *     never have been heard under it. A feature shipped silent.
 *   · The slipstream is a pure sine at 1.4kHz. The ear is around ten decibels
 *     more sensitive there than at the engine's 200Hz, so at equal amplitude a
 *     sine up there is heard roughly three times as loud. At 0.022 the tow sat
 *     OVER the engine it was meant to sit under.
 *
 * The factors below are the crude, honest versions of those two facts — a
 * bandwidth ratio for filtered noise, a fundamental-only estimate for a
 * bandpassed sawtooth, an equal-loudness weight for a high sine. They are not
 * a psychoacoustic model; they are enough to catch a layer that is off by
 * several times, which both of those were. The ear test on a phone is still
 * the owner's, and whichever layer it finds off is one constant here.
 */
import { describe, it, expect } from 'vitest';
import {
  ENGINE_MAX_GAIN, ENGINE_SAW_MIX, ENGINE_SQUARE_MIX,
  SQUEAL_GAIN, RUMBLE_GAIN, RUMBLE_CUTOFF_HZ, BOOST_GAIN, BOOST_HIGH_HZ,
} from '../../utils/engineSound';

const NYQUIST = 24000;

/** What each continuous layer delivers, as a peak amplitude at the speakers,
 *  weighted for how loud the ear hears it relative to the engine's band. */
const engine = ENGINE_MAX_GAIN * (ENGINE_SAW_MIX + ENGINE_SQUARE_MIX);
// Bandpassed sawtooth: the filter passes mostly the fundamental (2/π of the
// peak), and the ear is ~2x as sensitive at 1.1–1.6kHz as at 200Hz.
const squeal = SQUEAL_GAIN * (2 / Math.PI) * 2;
// Lowpassed white noise: amplitude scales with the square root of the
// bandwidth fraction, and peaks run ~3x the RMS.
const rumble = RUMBLE_GAIN * Math.sqrt(RUMBLE_CUTOFF_HZ / NYQUIST) * 3;
// A sine, heard ~3x as loud at 1.4kHz as at 200Hz (about +10dB).
const boost = BOOST_GAIN * (BOOST_HIGH_HZ > 1000 ? 3 : 1);

describe('the continuous layers against the engine', () => {
  it('THE GRASS LANDS LEVEL WITH THE ENGINE — not buried under it', () => {
    // A car on the grass, from the driver's seat, is grass AND engine at about
    // the same weight. The first gain, 0.05, came out at half the engine by
    // this arithmetic — present, but under the note — and a bound of "a third"
    // let it through: this is the bound the retune actually claims.
    expect(rumble, `rumble delivers ${rumble.toFixed(4)} against an engine of `
      + `${engine.toFixed(4)} — buried under the note`)
      .toBeGreaterThan(engine * 0.66);
    expect(rumble, 'the grass is over the engine').toBeLessThan(engine * 1.5);
  });

  it('THE TOW SITS UNDER THE ENGINE, not over it', () => {
    expect(boost, `the tow delivers ${boost.toFixed(4)} against an engine of `
      + `${engine.toFixed(4)} — it drowns the note it is boosting`)
      .toBeLessThan(engine);
  });

  it('the tyres are heard, and do not bury the engine', () => {
    expect(squeal).toBeGreaterThan(engine / 3);
    expect(squeal).toBeLessThan(engine * 2);
  });

  it('nothing continuous is more than twice the engine', () => {
    for (const [name, v] of [['squeal', squeal], ['rumble', rumble], ['boost', boost]]) {
      expect(v, `${name} is over twice the engine`).toBeLessThan(engine * 2);
    }
  });

  it('all of it together, with the loudest one-shot on top, cannot clip', () => {
    // The DNF crash in sound.js opens at 0.55 and the car-to-car clunk at
    // 0.42; a corner exit on the grass in a tow with a hit landing is every
    // layer at once, and it must stay well inside 1.0.
    const worstOneShot = 0.55;
    expect(engine + squeal + rumble + boost + worstOneShot).toBeLessThan(0.9);
  });
});
