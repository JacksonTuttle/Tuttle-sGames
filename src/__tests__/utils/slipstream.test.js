/**
 * slipstream.test.js — the tow makes a sound when it starts, and while it lasts.
 *
 * "Add a boost sound too."
 *
 * The slipstream is the boost you do something to get; the catch-up boost is a
 * standing handicap and stays silent on purpose. This pins the moment (one
 * engage per tow) and the hold (on for as long as the physics says so, and
 * never on a crawling car). engineSound.test.js checks the nodes follow it.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { boostStep, boostLevel, BOOST_MIN_SPEED } from '../../utils/slipstream';

describe('the tow', () => {
  it('is off with no tow, however fast', () => {
    expect(boostStep(0, 1, false)).toEqual({ on: false, engaged: false });
  });

  it('is on with a tow at speed', () => {
    expect(boostStep(1, 0.8, false).on).toBe(true);
  });

  it('IS SILENT ON A CRAWLING CAR, tow or not', () => {
    // On the grid, or creeping behind a stopped car, the physics can flag a
    // tow. A turbo whine on a car doing nothing is a bug with a soundtrack.
    expect(boostStep(1, 0, false).on).toBe(false);
    expect(boostStep(1, BOOST_MIN_SPEED / 2, false).on).toBe(false);
  });

  it('keeps the crawl threshold about crawling', () => {
    expect(BOOST_MIN_SPEED).toBeGreaterThan(0.1);
    expect(BOOST_MIN_SPEED).toBeLessThan(0.5);
  });

  it('ENGAGES ON THE ONE FRAME THE TOW ARRIVES, and not again while it lasts', () => {
    // The sweep is started on `engaged`. Reported every frame, it would restart
    // sixty times a second for as long as the tow lasted and never get past its
    // first few milliseconds.
    let prev = false;
    const frames = [];
    for (const draft of [0, 0, 1, 1, 1, 1, 0, 1, 1]) {
      const s = boostStep(draft, 0.9, prev);
      frames.push(s.engaged ? 'E' : s.on ? 'o' : '.');
      prev = s.on;
    }
    expect(frames.join('')).toBe('..Eooo.Eo');
  });

  it('does not engage on a tow the car is too slow to hear', () => {
    expect(boostStep(1, 0.1, false).engaged).toBe(false);
  });

  it('engages when the car comes up to speed INSIDE a tow it already had', () => {
    // Tucked in from the lights: the tow was there all along and the sound
    // begins the moment it is worth hearing, which is the first frame `on`.
    expect(boostStep(1, 0.1, false).on).toBe(false);
    expect(boostStep(1, 0.5, false).engaged).toBe(true);
  });

  it('holds at a flat level, because the physics boost is flat', () => {
    // A whine that grew and shrank would tell the player the boost was
    // changing when it was not.
    expect(boostLevel(true)).toBe(1);
    expect(boostLevel(false)).toBe(0);
  });

  it('is off for rubbish input', () => {
    for (const bad of [NaN, undefined, null, 'yes']) {
      expect(boostStep(bad, 1, false).on).toBe(false);
      expect(boostStep(1, bad, false).on).toBe(false);
    }
  });
});

describe('the two Grand Prix loops hand the tow over', () => {
  /**
   * The same source scan as the wheel and the grass, for the same reason: an
   * optional fourth argument is exactly how this would go quiet on one screen
   * and nobody would know why. Daily Racer has no tow and passes none — held
   * to three arguments so a copy-paste from Grand Prix cannot hand it a field
   * that does not exist.
   */
  it.each([
    ['src/pages/games/grandPrix/GrandPrixRace.jsx', 'myRs'],
    ['src/pages/games/grandPrix/GrandPrixAIGame.jsx', 'myRs'],
  ])('%s passes the tow', (file, v) => {
    const src = fs.readFileSync(file, 'utf8');
    expect(src, `${file} drives an engine but never passes its draftBoost`).toMatch(
      new RegExp(`setEngineSpeed\\(Math\\.abs\\(${v}\\.car\\.speed\\) / MAX_SPEED, ${v}\\.steer, ${v}\\.offRoad, ${v}\\.draftBoost\\)`));
  });

  it('Daily Racer passes no tow, because it has none', () => {
    const src = fs.readFileSync('src/pages/games/dailyRacer/DailyRacerScene.jsx', 'utf8');
    expect(src).toMatch(/setEngineSpeed\(Math\.abs\(rs\.car\.speed\) \/ MAX_SPEED, rs\.steer, rs\.offRoad\)/);
  });
});
