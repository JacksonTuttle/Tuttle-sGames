/**
 * grandstands.test.js — twice as many stands, none of them inside each other
 * and none of them on the road.
 *
 * ── WHAT CHANGED AND WHY IT NEEDED WATCHING ─────────────────────────────────
 *
 * "For the racing, I was told the background at times is boring." Every theme
 * already had grandstands switched on, so the emptiness was never a theme flag:
 * it was that SEVEN stands spread round a whole lap leave most of the road with
 * nothing beside it. The targets went to fourteen.
 *
 * That is a one-line change with a consequence that is not on the line. Each
 * target searches ±28 centreline points — about 168 units — for the first spot
 * whose footprint clears the track. At seven targets the gap between targets
 * was wider than that window, so two stands could never reach each other. At
 * fourteen the targets are ~117 units apart against a 168-unit window, and two
 * neighbours whose own neighbourhoods are blocked can drift together and land
 * within a stand's length: two buildings standing inside one another.
 *
 * MEASURED, NOT ARGUED: without the separation guard, five pairs collide across
 * the 118 tracks. Five is small enough that a screenshot from a moving car
 * would almost certainly never have caught it, and large enough that somebody
 * would eventually have seen it on their daily track.
 */
import { describe, it, expect } from 'vitest';
import { TRACKS, TRACK_WIDTH } from '../../../pages/games/dailyRacer/utils/tracks';
import { STAND_LENGTH } from '../../../pages/games/dailyRacer/scene/constants';
import {
  standPlacements, standClearance,
} from '../../../pages/games/dailyRacer/scene/placement';

describe('grandstands across the whole track pool', () => {
  const all = TRACKS.map(t => [t, standPlacements(t)]);

  it('lines most of the lap, not a seventh of it', () => {
    /**
     * The point of the change, as a number. The old layout averaged 6.8 stands
     * a track; this asserts the new one is clearly past that rather than
     * merely different, so a future edit that reverts the density — including
     * one that adds targets but makes the clearance rule stricter — fails here
     * instead of quietly restoring the empty road.
     */
    const total = all.reduce((a, [, p]) => a + p.length, 0);
    expect(total / all.length, 'the average track is back to the sparse layout')
      .toBeGreaterThan(10);
  });

  it('leaves no track nearly bare', () => {
    // An average can hide one track that got two. Every track has to be worth
    // driving, because for somebody it is the daily one.
    for (const [t, p] of all) {
      expect(p.length, `${t.name} has almost no scenery beside it`).toBeGreaterThan(6);
    }
  });

  it('never puts two stands inside each other', () => {
    /**
     * The failure the separation guard exists for. Same side of the road only —
     * two stands facing each other across the tarmac are the normal thing a
     * circuit looks like, not a collision.
     */
    for (const [t, p] of all) {
      for (let i = 0; i < p.length; i++) {
        for (let j = i + 1; j < p.length; j++) {
          if (p[i].dir !== p[j].dir) continue;
          const a = t.points[p[i].idx], b = t.points[p[j].idx];
          expect(Math.hypot(a.x - b.x, a.z - b.z),
            `${t.name}: two grandstands are standing inside one another`)
            .toBeGreaterThanOrEqual(STAND_LENGTH);
        }
      }
    }
  });

  it('still keeps every stand clear of every part of the lap', () => {
    /**
     * The rule the doubling must not have loosened. It is measured against the
     * WHOLE track and not the segment the stand is anchored to: these tracks
     * loop back on themselves, so a stand comfortably beside its own piece of
     * road can be sitting on a different piece a hundred units later. That is
     * the bug that put grandstands on the tarmac before, and doubling the
     * number of stands doubles the number of chances to hit it again.
     */
    for (const [t, p] of all) {
      for (const s of p) {
        const w = t.widths?.[s.idx] ?? TRACK_WIDTH;
        expect(standClearance(t, s.idx, s.dir, w),
          `${t.name}: a grandstand is on the racing line`)
          .toBeGreaterThan(3);
      }
    }
  });

  it('does not stack every stand on one side of the road', () => {
    // The alternating `dir` preference. All fourteen on one side is a wall down
    // one edge and an empty verge down the other — half the change, twice as
    // ugly as the problem it was meant to fix.
    for (const [t, p] of all) {
      const right = p.filter(s => s.dir === 1).length;
      expect(right, `${t.name}: every grandstand is on the same side`)
        .toBeGreaterThan(0);
      expect(p.length - right, `${t.name}: every grandstand is on the same side`)
        .toBeGreaterThan(0);
    }
  });

  it('lays out the same way every time the same track is drawn', () => {
    // Seeded on the track name, so a stand does not jump to the other side of
    // the road between two renders of the same race.
    for (const [t, p] of all) {
      expect(standPlacements(t)).toEqual(p);
    }
  });
});
