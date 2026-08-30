/**
 * dailyGolfMeter.test.js — the swing meter's bands, and the fact that the
 * picture of them is built from the same numbers that judge the shot.
 */
import { describe, it, expect } from 'vitest';
import { meterProfile, meterResult } from '../pages/games/dailyGolf/utils/physics';
import { meterGradient } from '../pages/games/dailyGolf/utils/meterLook';

describe('the swing meter', () => {
  it('THE DRAWN GREEN BAND IS THE ONE meterResult FORGIVES', () => {
    /**
     * The failure this exists to stop: a meter drawn with a sweet spot that is
     * not the sweet spot. It would look completely normal — a green band in the
     * middle of a track — and every shot released on green would come out
     * crooked, with nothing in any test to say why.
     *
     * So: read the green band's edge back OUT of the gradient string, and check
     * the physics still calls that position green while a hair outside is not.
     */
    for (const [club, power, strokes] of [
      ['iron', 0, 1], ['iron', 0.5, 1], ['iron', 1, 1],
      ['driver', 1, 0], ['driver', 1, 1], ['driver', 0.5, 1],
    ]) {
      const p = meterProfile(club, power, strokes);
      const css = meterGradient(p);

      // The gradient's green run is `#4ade80 X%, #4ade80 Y%`; Y is the right
      // edge of the sweet spot as a percentage of the whole track.
      const stops = [...css.matchAll(/#4ade80 ([\d.]+)%/g)].map(m => Number(m[1]));
      expect(stops.length, 'no green band was drawn at all').toBe(2);
      const [left, right] = stops;
      expect(left).toBeCloseTo(50 - 50 * p.green, 1);
      expect(right).toBeCloseTo(50 + 50 * p.green, 1);

      // Convert the drawn edge back to a needle position (-1..1) and ask the
      // physics. Just inside must be perfect; just outside must not be.
      const drawnEdge = (right - 50) / 50;
      expect(meterResult(drawnEdge * 0.98, p).zone,
        `${club}/${power}: the drawn green band is wider than the forgiving one`)
        .toBe('green');
      expect(meterResult(drawnEdge * 1.02, p).zone,
        `${club}/${power}: the physics forgives past the edge that was drawn`)
        .not.toBe('green');
    }
  });

  it('and the bands are in the right order, out from the middle', () => {
    const p = meterProfile('iron', 0.5, 1);
    expect(p.green).toBeLessThan(p.yellow);
    expect(p.yellow).toBeLessThan(p.orange);
    // A gradient whose stops ran backwards would render as a solid colour.
    const pcts = [...meterGradient(p).matchAll(/ ([\d.]+)%/g)].map(m => Number(m[1]));
    for (let i = 1; i < pcts.length; i++) expect(pcts[i]).toBeGreaterThanOrEqual(pcts[i - 1]);
  });

  it('A HARDER SWING REALLY DOES SHRINK THE WINDOW', () => {
    // The thing the walkthrough is going to claim, checked against the source.
    const gentle = meterProfile('iron', 0, 1);
    const full = meterProfile('iron', 1, 1);
    const deck = meterProfile('driver', 1, 1);
    expect(full.green).toBeLessThan(gentle.green);
    expect(full.speed).toBeGreaterThan(gentle.speed);
    // A driver off the deck is the hardest swing in the game — both at once.
    expect(deck.green).toBeLessThan(full.green);
    expect(deck.speed).toBeGreaterThan(full.speed);
    // And a driver ON the tee is not penalised, which is what makes it a trap.
    expect(meterProfile('driver', 1, 0).green).toBe(full.green);
  });
});
