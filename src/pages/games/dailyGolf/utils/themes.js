/**
 * themes.js — visual environments for Daily / Weekly Golf holes.
 *
 * Purely set-dressing: sky, fog, star field, lighting, and the color of the
 * ground plane beyond the fairway. Nothing here touches physics or scoring,
 * so a hole's theme can change without invalidating any recorded round.
 *
 * A hole may name a theme (`theme: 'dusk'` in courses.js); anything that
 * doesn't gets one derived from its name, so the whole 260-hole pool looks
 * varied without every definition having to opt in. The derivation is a pure
 * hash, so a given hole always looks the same for every player.
 *
 * Island holes (water covering the whole canvas) swap the ground plane for an
 * ocean and use the theme's `ocean` tint — see DailyGolfScene.
 */

export const GOLF_THEMES = {
  // The original look — deep blue night, heavy stars.
  night: {
    label: 'Night',
    sky: '#0d1a2e', islandSky: '#0c2440',
    fogNear: 18, fogFar: 70,
    stars: { count: 1800, factor: 3.2, speed: 0.6 },
    ambient: 0.72,
    sun: { pos: [10, 18, 6], intensity: 1.45, color: '#ffffff' },
    hemi: { sky: '#1a3a6e', ground: '#050e1a', intensity: 0.55 },
    ground: '#0a1a10', ocean: '#2f6fc4',
  },

  // Pre-dawn: cold indigo washing to violet on the horizon.
  dawn: {
    label: 'Dawn',
    sky: '#2b2a52', islandSky: '#26325c',
    fogNear: 20, fogFar: 78,
    stars: { count: 700, factor: 2.4, speed: 0.4 },
    ambient: 0.8,
    sun: { pos: [-14, 12, 8], intensity: 1.35, color: '#ffd9b0' },
    hemi: { sky: '#6b5a9e', ground: '#161327', intensity: 0.6 },
    ground: '#1d2a1c', ocean: '#4a6fae',
  },

  // Warm golden-hour light raking across the fairway.
  dusk: {
    label: 'Dusk',
    sky: '#4a2b3f', islandSky: '#48304e',
    fogNear: 20, fogFar: 80,
    stars: { count: 500, factor: 2.2, speed: 0.35 },
    ambient: 0.85,
    sun: { pos: [-16, 9, -4], intensity: 1.6, color: '#ffab6b' },
    hemi: { sky: '#c47a5a', ground: '#22141c', intensity: 0.65 },
    ground: '#2a1f18', ocean: '#7a5a8e',
  },

  // Bright blue-sky daylight, no stars.
  daylight: {
    label: 'Daylight',
    sky: '#8fc4e8', islandSky: '#7fc3e0',
    fogNear: 26, fogFar: 95,
    stars: null,
    ambient: 0.95,
    sun: { pos: [12, 22, 8], intensity: 1.5, color: '#fffdf5' },
    hemi: { sky: '#cfe9ff', ground: '#3d5c34', intensity: 0.7 },
    ground: '#2f5c2a', ocean: '#3f9fd8',
  },

  // Aurora over a frozen course — teal glow, snowy ground.
  aurora: {
    label: 'Aurora',
    sky: '#07202b', islandSky: '#062632',
    fogNear: 18, fogFar: 74,
    stars: { count: 2200, factor: 3.6, speed: 0.8 },
    ambient: 0.75,
    sun: { pos: [8, 20, -10], intensity: 1.3, color: '#9fffe0' },
    hemi: { sky: '#1fae94', ground: '#08202a', intensity: 0.7 },
    ground: '#c9dde4', ocean: '#1f8fa8',
  },

  // Volcanic: ash sky, ember light, black rock beyond the grass.
  volcanic: {
    label: 'Volcanic',
    sky: '#26100e', islandSky: '#2a120f',
    fogNear: 16, fogFar: 64,
    stars: { count: 300, factor: 2, speed: 0.3 },
    ambient: 0.7,
    sun: { pos: [-10, 16, -8], intensity: 1.4, color: '#ff9058' },
    hemi: { sky: '#8f3418', ground: '#140807', intensity: 0.7 },
    ground: '#1c1412', ocean: '#8f4020',
  },

  // Desert night under a huge star field, pale sand.
  desert: {
    label: 'Desert',
    sky: '#1b1626', islandSky: '#221a2e',
    fogNear: 24, fogFar: 90,
    stars: { count: 2600, factor: 3.4, speed: 0.5 },
    ambient: 0.8,
    sun: { pos: [14, 20, 4], intensity: 1.4, color: '#ffe9c4' },
    hemi: { sky: '#4a3a6e', ground: '#231a12', intensity: 0.6 },
    ground: '#6b5636', ocean: '#3a6f9e',
  },

  // Tropical: warm turquoise water, lush ground, soft evening sky.
  tropical: {
    label: 'Tropical',
    sky: '#10405c', islandSky: '#0e4a63',
    fogNear: 24, fogFar: 92,
    stars: { count: 900, factor: 2.6, speed: 0.45 },
    ambient: 0.88,
    sun: { pos: [10, 20, 10], intensity: 1.5, color: '#fff3d0' },
    hemi: { sky: '#3fb9c9', ground: '#0d2a1e', intensity: 0.7 },
    ground: '#14472c', ocean: '#1fb6c4',
  },

  // Overcast links land — flat grey light, tight fog, no stars.
  overcast: {
    label: 'Overcast',
    sky: '#6b7681', islandSky: '#66737f',
    fogNear: 16, fogFar: 62,
    stars: null,
    ambient: 0.95,
    sun: { pos: [6, 24, 10], intensity: 0.95, color: '#e8eef2' },
    hemi: { sky: '#aab6c0', ground: '#38443a', intensity: 0.8 },
    ground: '#3a4a38', ocean: '#4a6f86',
  },

  // Autumn woodland — rust and amber beyond the fairway.
  autumn: {
    label: 'Autumn',
    sky: '#33221c', islandSky: '#36251d',
    fogNear: 20, fogFar: 78,
    stars: { count: 1100, factor: 2.8, speed: 0.45 },
    ambient: 0.82,
    sun: { pos: [12, 18, 6], intensity: 1.45, color: '#ffcf94' },
    hemi: { sky: '#9e5a2c', ground: '#1e1410', intensity: 0.65 },
    ground: '#4a2f18', ocean: '#5a6f9e',
  },

  // Synthwave: magenta haze, cyan key light, grid-dark ground.
  neon: {
    label: 'Neon',
    sky: '#150a26', islandSky: '#180d2c',
    fogNear: 18, fogFar: 70,
    stars: { count: 1400, factor: 3, speed: 0.9 },
    ambient: 0.75,
    sun: { pos: [-12, 18, -6], intensity: 1.35, color: '#3ff0ff' },
    hemi: { sky: '#c02cc0', ground: '#0d0618', intensity: 0.75 },
    ground: '#1a0e2e', ocean: '#7a2ce0',
  },

  // Deep winter — moonlit snow, cold blue shadows.
  winter: {
    label: 'Winter',
    sky: '#152740', islandSky: '#12304a',
    fogNear: 18, fogFar: 72,
    stars: { count: 1600, factor: 3, speed: 0.4 },
    ambient: 0.85,
    sun: { pos: [-8, 22, 8], intensity: 1.4, color: '#dceaff' },
    hemi: { sky: '#5f86c4', ground: '#101a26', intensity: 0.7 },
    ground: '#c4d4e0', ocean: '#3f7fb8',
  },
};

export const DEFAULT_GOLF_THEME = 'night';

export const GOLF_THEME_KEYS = Object.keys(GOLF_THEMES);

/** Stable string hash — same convention as the daily-content seeds. */
function hashName(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
  return (h ^ (h >>> 15)) >>> 0;
}

/** Theme key for a hole: its own `theme`, else derived from its name. */
export function themeKeyForHole(hole) {
  if (hole?.theme && GOLF_THEMES[hole.theme]) return hole.theme;
  if (!hole?.name) return DEFAULT_GOLF_THEME;
  return GOLF_THEME_KEYS[hashName(hole.name) % GOLF_THEME_KEYS.length];
}

/** Resolved theme object for a hole — never undefined. */
export function themeForHole(hole) {
  return GOLF_THEMES[themeKeyForHole(hole)] ?? GOLF_THEMES[DEFAULT_GOLF_THEME];
}
