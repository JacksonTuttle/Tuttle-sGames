/**
 * tyreSqueal.test.js — corners make a sound, straights do not.
 *
 * "Also change the sounds when the car moves as well, like during turns."
 *
 * The load on the tyres is steering effort times speed — the same product the
 * physics turns the car with — and the squeal follows it past a threshold.
 * Pure functions, tested as such; engineSound.test.js checks the audio node
 * actually follows them.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { SQUEAL_THRESHOLD, cornerLoad, squealFor } from '../../utils/tyreSqueal';

describe('the load on the tyres', () => {
  it('is nothing with the wheel straight, however fast', () => {
    expect(cornerLoad(0, 1)).toBe(0);
  });

  it('is nothing at a standstill, however hard the wheel is turned', () => {
    // Full lock in the pits does not squeal. The physics agrees: steering is
    // scaled by speed, so a stopped car does not turn either.
    expect(cornerLoad(1, 0)).toBe(0);
  });

  it('is full lock at top speed, and nothing more', () => {
    expect(cornerLoad(1, 1)).toBe(1);
    expect(cornerLoad(-1, 1)).toBe(1);
    expect(cornerLoad(3, 4)).toBe(1);
  });

  it('does not care which way the car is turning', () => {
    expect(cornerLoad(-0.6, 0.8)).toBe(cornerLoad(0.6, 0.8));
  });

  it('rises with both effort and speed', () => {
    expect(cornerLoad(0.5, 0.5)).toBeLessThan(cornerLoad(1, 0.5));
    expect(cornerLoad(0.5, 0.5)).toBeLessThan(cornerLoad(0.5, 1));
  });

  it('is 0 for rubbish input rather than NaN', () => {
    for (const s of [NaN, undefined, null, 'left']) {
      expect(cornerLoad(s, 1)).toBe(0);
      expect(cornerLoad(1, s)).toBe(0);
    }
  });
});

describe('when the tyres complain', () => {
  it('STAY SILENT ON A GENTLE CORNER — the nuisance case', () => {
    // A squeal on every sweep and every correction is a squeal that gets Sound
    // turned off. Fixed numbers, not derived from the threshold: a quarter
    // turn at half speed is ordinary driving and must be silent.
    expect(squealFor(0.25, 0.5).level).toBe(0);
    expect(squealFor(0.25, 0.5).pitch).toBe(0);
    // And a hard turn taken slowly.
    expect(squealFor(1, 0.2).level).toBe(0);
  });

  it('SCREECH AT FULL LOCK FLAT OUT', () => {
    const s = squealFor(1, 1);
    expect(s.level).toBeCloseTo(1, 9);
    expect(s.pitch).toBeGreaterThan(0.4);
  });

  it('start somewhere a real corner reaches', () => {
    // If the threshold sat above what a hard corner at racing speed produces,
    // the feature would exist and never play. Three-quarter lock at
    // three-quarter speed is a corner people take every lap.
    expect(squealFor(0.75, 0.75).level).toBeGreaterThan(0);
    // But the threshold is a real one, not a token: fixed bounds, so a value
    // drifting to 0 or to 0.9 fails here rather than in somebody's ears.
    expect(SQUEAL_THRESHOLD).toBeGreaterThan(0.2);
    expect(SQUEAL_THRESHOLD).toBeLessThan(0.5);
  });

  it('get louder as the corner gets harder', () => {
    const a = squealFor(0.7, 0.7).level;
    const b = squealFor(0.85, 0.85).level;
    const c = squealFor(1, 1).level;
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });

  it('come in fast once over the threshold, so the onset is heard', () => {
    // Loudness on a square root: just past the threshold it is already a
    // third of the way up. A linear onset spends the first part of every
    // corner inaudible and the squeal seems to start late.
    const justOver = squealFor(1, SQUEAL_THRESHOLD + 0.08);
    expect(justOver.level).toBeGreaterThan(0.3);
  });

  it('rise in pitch more slowly than in volume', () => {
    // Loudness is the message; pitch is the character. A squeal that climbed
    // an octave with the load turns into a whistle at full lock.
    const s = squealFor(1, 0.8);
    expect(s.level).toBeGreaterThan(s.pitch);
    expect(squealFor(1, 1).pitch).toBeLessThanOrEqual(0.6);
  });

  it('never leave 0..1', () => {
    for (const st of [-2, -1, 0, 0.5, 1, 2, NaN]) {
      for (const f of [-1, 0, 0.3, 1, 5, NaN]) {
        const s = squealFor(st, f);
        for (const k of ['load', 'level', 'pitch']) {
          expect(s[k], `${k} for (${st}, ${f})`).toBeGreaterThanOrEqual(0);
          expect(s[k]).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});

describe('every racing loop hands the wheel over', () => {
  /**
   * A SOURCE SCAN, because this is exactly how the feature would die quietly:
   * setEngineSpeed takes `steer` as an OPTIONAL second argument, so a call
   * site that passes speed alone still compiles, still runs, still makes an
   * engine — and the corners go silent on that screen with nothing to say why.
   * Three screens drive a car; each has to pass its own car's wheel — and,
   * since the rumble arrived, its own car's grass, for the same reason.
   */
  // Grand Prix also passes its tow (slipstream.test.js holds it to that);
  // here only the wheel and the grass are the subject, so the tail is open.
  const loops = [
    ['src/pages/games/dailyRacer/DailyRacerScene.jsx', 'rs'],
    ['src/pages/games/grandPrix/GrandPrixRace.jsx', 'myRs'],
    ['src/pages/games/grandPrix/GrandPrixAIGame.jsx', 'myRs'],
  ];
  it.each(loops)('%s passes the wheel', (file, v) => {
    const src = fs.readFileSync(file, 'utf8');
    expect(src, `${file} drives an engine but never passes its steer, so its `
      + 'corners are silent').toMatch(
      new RegExp(`setEngineSpeed\\(Math\\.abs\\(${v}\\.car\\.speed\\) / MAX_SPEED, ${v}\\.steer, ${v}\\.offRoad[,)]`));
  });
});
