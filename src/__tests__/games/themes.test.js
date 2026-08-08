/**
 * themes.test.js — the Daily Racer / Daily Golf visual theme tables.
 *
 * Themes are cosmetic, but they're assigned by hashing the track/hole name,
 * so the assignment MUST be stable: if it ever drifted, a track would look
 * different from one session to the next (and different between players).
 * These tests pin that down, and check every theme is renderable (no missing
 * colors) and that the pools actually spread across the whole palette.
 */
import { describe, it, expect } from 'vitest';
import {
  RACER_THEMES, AUTO_THEMES, DEFAULT_RACER_THEME, themeKeyForTrack, themeForTrack,
} from '../../pages/games/dailyRacer/utils/themes';
import {
  GOLF_THEMES, GOLF_THEME_KEYS, DEFAULT_GOLF_THEME, themeKeyForHole, themeForHole,
} from '../../pages/games/dailyGolf/utils/themes';
import { TRACKS } from '../../pages/games/dailyRacer/utils/tracks';
import { HOLES } from '../../pages/games/dailyGolf/utils/courses';

const HEX = /^#[0-9a-f]{6}$/i;

describe('racer themes', () => {
  it('offers at least 10 themes and a valid default', () => {
    expect(Object.keys(RACER_THEMES).length).toBeGreaterThanOrEqual(10);
    expect(RACER_THEMES[DEFAULT_RACER_THEME]).toBeDefined();
  });

  it('every theme is fully renderable', () => {
    for (const [key, t] of Object.entries(RACER_THEMES)) {
      expect(t.sky, key).toMatch(HEX);
      expect(t.ground, key).toMatch(HEX);
      expect(t.fogFar, key).toBeGreaterThan(t.fogNear);
      expect(t.hemi.sky, key).toMatch(HEX);
      expect(t.hemi.ground, key).toMatch(HEX);
      expect(t.sun.pos, key).toHaveLength(3);
      expect(t.sun.color, key).toMatch(HEX);
      expect(t.scenery, key).toBeDefined();
      // Scenery that needs a tint must supply one.
      if (t.scenery.mountains) expect(t.rock, key).toMatch(HEX);
      if (t.scenery.trees) {
        expect(t.foliage, key).toMatch(HEX);
        expect(t.trunk, key).toMatch(HEX);
      }
    }
  });

  it('keeps the hand-placed Vegas set out of the auto-assigned pool', () => {
    expect(AUTO_THEMES).not.toContain('vegas');
    expect(RACER_THEMES.vegas.scenery.vegas).toBe(true);
  });

  it('honors an explicit theme, and falls back for an unknown one', () => {
    expect(themeKeyForTrack({ name: 'X', theme: 'volcanic' })).toBe('volcanic');
    // An unrecognised theme must not render as undefined.
    const k = themeKeyForTrack({ name: 'X', theme: 'not-a-theme' });
    expect(AUTO_THEMES).toContain(k);
    expect(themeForTrack({ name: 'X', theme: 'not-a-theme' })).toBeDefined();
    expect(themeForTrack(undefined)).toBe(RACER_THEMES[DEFAULT_RACER_THEME]);
  });

  it('assigns the same theme to the same name every time', () => {
    for (const t of TRACKS.slice(0, 25)) {
      expect(themeKeyForTrack(t)).toBe(themeKeyForTrack({ name: t.name, theme: t.theme }));
    }
  });

  it('spreads the real track pool across most of the palette', () => {
    const used = new Set(TRACKS.map(themeKeyForTrack));
    expect(used.size).toBeGreaterThanOrEqual(8);
  });
});

describe('golf themes', () => {
  it('offers at least 10 themes and a valid default', () => {
    expect(GOLF_THEME_KEYS.length).toBeGreaterThanOrEqual(10);
    expect(GOLF_THEMES[DEFAULT_GOLF_THEME]).toBeDefined();
  });

  it('every theme is fully renderable', () => {
    for (const [key, t] of Object.entries(GOLF_THEMES)) {
      expect(t.sky, key).toMatch(HEX);
      expect(t.islandSky, key).toMatch(HEX);
      expect(t.ground, key).toMatch(HEX);
      expect(t.ocean, key).toMatch(HEX);
      expect(t.fogFar, key).toBeGreaterThan(t.fogNear);
      expect(t.sun.pos, key).toHaveLength(3);
      expect(t.sun.color, key).toMatch(HEX);
      expect(t.hemi.sky, key).toMatch(HEX);
      expect(t.hemi.ground, key).toMatch(HEX);
      expect(typeof t.ambient, key).toBe('number');
      // `stars: null` is a valid daytime theme; an object must be complete.
      if (t.stars !== null) {
        expect(t.stars.count, key).toBeGreaterThan(0);
        expect(t.stars.factor, key).toBeGreaterThan(0);
        expect(t.stars.speed, key).toBeGreaterThan(0);
      }
    }
  });

  it('honors an explicit theme, and falls back for an unknown one', () => {
    expect(themeKeyForHole({ name: 'X', theme: 'aurora' })).toBe('aurora');
    expect(GOLF_THEME_KEYS).toContain(themeKeyForHole({ name: 'X', theme: 'nope' }));
    expect(themeForHole(undefined)).toBe(GOLF_THEMES[DEFAULT_GOLF_THEME]);
  });

  it('assigns the same theme to the same hole every time', () => {
    for (const h of HOLES.slice(0, 25)) {
      expect(themeKeyForHole(h)).toBe(themeKeyForHole({ name: h.name, theme: h.theme }));
    }
  });

  it('spreads the real hole pool across every theme', () => {
    const used = new Set(HOLES.map(themeKeyForHole));
    expect(used.size).toBe(GOLF_THEME_KEYS.length);
  });
});
