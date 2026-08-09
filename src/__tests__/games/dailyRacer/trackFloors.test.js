/**
 * trackFloors.test.js — every Daily Racer track must have a minimum-time
 * floor in firestore.rules.
 *
 * isPlausibleRacerTime() looks the track up in racerTrackMins() and returns
 * false when it isn't there (floor comes back -1). That rejects the write —
 * official time, best time and ghost alike — and all three call sites
 * swallow the error, so a missing floor doesn't fail loudly. It just means
 * that on any day the daily track is one of the missing ones, nothing saves
 * and nobody can tell why.
 *
 * That is exactly what happened: 51 tracks were added to the pool without
 * their floors, and the rules quietly dropped every result for them.
 *
 * This test is the tripwire. A track added to TRACKS without a matching
 * floor fails here instead of silently eating players' runs.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { TRACKS } from '../../../pages/games/dailyRacer/utils/tracks';
import { MAX_SPEED } from '../../../pages/games/dailyRacer/utils/physics';

/** The floors declared in firestore.rules, parsed straight from the file. */
function rulesFloors() {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  const block = rules.match(/function racerTrackMins\(\)\s*\{(.*?)\n {4}\}/s);
  expect(block, 'racerTrackMins() not found in firestore.rules').toBeTruthy();
  const floors = {};
  // Names are single-quoted, except ones containing an apostrophe (Dragon's
  // Tail), which have to be double-quoted or they'd end the string early and
  // break the whole ruleset.
  for (const m of block[1].matchAll(/(?:'([^']+)'|"([^"]+)")\s*:\s*(\d+)/g)) {
    floors[m[1] ?? m[2]] = Number(m[3]);
  }
  return floors;
}

/** length / MAX_SPEED — the fastest the track could physically be driven. */
const floorFor = (track) => Math.floor(track.length / MAX_SPEED * 1000);

describe('Daily Racer track floors in firestore.rules', () => {
  it('defines a floor for every track in the pool', () => {
    const floors = rulesFloors();
    const missing = TRACKS.filter(t => !(t.name in floors)).map(t => t.name);
    expect(missing, `tracks with no floor — their runs would be silently rejected: ${missing.join(', ')}`)
      .toEqual([]);
  });

  it('matches the physical floor for each track', () => {
    const floors = rulesFloors();
    const wrong = TRACKS
      .filter(t => t.name in floors && floors[t.name] !== floorFor(t))
      .map(t => `${t.name}: rules ${floors[t.name]}, expected ${floorFor(t)}`);
    expect(wrong, `floors out of sync with track geometry:\n${wrong.join('\n')}`).toEqual([]);
  });

  it('never sets a floor above a time a real lap could post', () => {
    // A floor at or above the achievable lap time would reject every honest
    // run on that track — the same silent failure from the other direction.
    const floors = rulesFloors();
    for (const t of TRACKS) {
      expect(floors[t.name]).toBeLessThan(Math.floor(t.length / MAX_SPEED * 1000) + 1);
      expect(floors[t.name]).toBeGreaterThan(0);
    }
  });

  it('carries no floors for tracks that no longer exist', () => {
    // A stale entry is harmless at runtime but means the map has drifted
    // from the pool, which is how the missing ones went unnoticed.
    const names = new Set(TRACKS.map(t => t.name));
    const stale = Object.keys(rulesFloors()).filter(n => !names.has(n));
    expect(stale, `floors for unknown tracks: ${stale.join(', ')}`).toEqual([]);
  });
});
