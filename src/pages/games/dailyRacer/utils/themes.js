/**
 * themes.js — visual environments for Daily Racer / Grand Prix tracks.
 *
 * A theme is pure set-dressing: sky, fog, lighting, ground color, and which
 * background scenery to place. It never touches the racing line, so a track's
 * theme can change without invalidating any recorded time.
 *
 * Tracks may name a theme explicitly (`theme: 'vegas'` in tracks.js). Anything
 * that doesn't gets one derived from its name, so the whole pool looks varied
 * without every recipe having to opt in — and because the derivation is a pure
 * hash of the name, a given track always looks the same for every player on
 * every device.
 *
 * 'vegas' is deliberately absent from AUTO_THEMES: its skyline/sphere/fountain
 * props are hand-placed for that one circuit and would look wrong anywhere
 * else, so it only ever applies where a recipe asks for it by name.
 */

export const RACER_THEMES = {
  // The original daylight look — grassy verges under a hazy blue sky.
  meadow: {
    label: 'Meadow',
    sky: '#a9c6dd', fogNear: 260, fogFar: 900,
    hemi: { sky: '#bcd8f5', ground: '#3f5e35', intensity: 0.85 },
    sun: { pos: [80, 120, 40], intensity: 1.3, color: '#ffffff' },
    ground: '#4a6b3f',
    scenery: { mountains: true, trees: true, grandstands: true },
    rock: '#5a6b57', foliage: '#2f6b34', trunk: '#5b4632',
  },

  // High desert: bleached sand, red mesas, heat haze, no greenery.
  desert: {
    label: 'Desert',
    sky: '#e8c89a', fogNear: 300, fogFar: 950,
    hemi: { sky: '#ffe4b5', ground: '#8a6a44', intensity: 0.95 },
    sun: { pos: [90, 140, 30], intensity: 1.45, color: '#fff3d6' },
    ground: '#c9a172',
    scenery: { mountains: true, trees: false, grandstands: true },
    rock: '#a9653f',
  },

  // Snowfield ringed by white peaks and dark pines.
  alpine: {
    label: 'Alpine',
    sky: '#cfe4f2', fogNear: 220, fogFar: 780,
    hemi: { sky: '#e8f4ff', ground: '#8fa3b0', intensity: 0.95 },
    sun: { pos: [60, 130, 70], intensity: 1.25, color: '#eaf4ff' },
    ground: '#dfe8ee',
    scenery: { mountains: true, trees: true, grandstands: true },
    rock: '#8e9cab', foliage: '#1f4433', trunk: '#3f3128',
  },

  // Dense evergreen forest — closer fog, light filtering through.
  forest: {
    label: 'Deep Forest',
    sky: '#7d9e86', fogNear: 180, fogFar: 640,
    hemi: { sky: '#a8ccae', ground: '#243a22', intensity: 0.8 },
    sun: { pos: [50, 130, 60], intensity: 1.15, color: '#e6ffe9' },
    ground: '#2f4a2b',
    scenery: { mountains: true, trees: true, grandstands: true },
    rock: '#3f5240', foliage: '#1c4a24', trunk: '#4a3626',
  },

  // Golden hour: long warm light, amber haze.
  sunset: {
    label: 'Sunset',
    sky: '#f0a071', fogNear: 240, fogFar: 820,
    hemi: { sky: '#ffcf9e', ground: '#5a3f34', intensity: 0.9 },
    sun: { pos: [-140, 45, 30], intensity: 1.5, color: '#ffb066' },
    ground: '#6b5a3c',
    scenery: { mountains: true, trees: true, grandstands: true },
    rock: '#6e4f42', foliage: '#4a5230', trunk: '#4b3728',
  },

  // Moonlit countryside — dark, cool, floodlit track surface.
  midnight: {
    label: 'Midnight',
    sky: '#0b1224', fogNear: 200, fogFar: 700,
    hemi: { sky: '#2a3a66', ground: '#0a1018', intensity: 0.7 },
    sun: { pos: [-60, 150, -40], intensity: 0.6, color: '#aabaff' },
    ambient: { intensity: 0.45, color: '#3c4a7a' },
    ground: '#16202e',
    scenery: { mountains: true, trees: true, grandstands: true },
    rock: '#26313f', foliage: '#14301c', trunk: '#241c16',
  },

  // Cooled lava plain under an ash sky, embers glowing on the rock.
  volcanic: {
    label: 'Volcanic',
    sky: '#2a1410', fogNear: 190, fogFar: 700,
    hemi: { sky: '#7a3320', ground: '#150a08', intensity: 0.8 },
    sun: { pos: [70, 110, -60], intensity: 0.95, color: '#ff9a5c' },
    ambient: { intensity: 0.5, color: '#8c3418' },
    ground: '#231a18',
    scenery: { mountains: true, trees: false, grandstands: true },
    rock: '#4a2a22',
  },

  // Bright seaside circuit — pale sand, big open sky.
  coastal: {
    label: 'Coastal',
    sky: '#8fd3ea', fogNear: 320, fogFar: 1000,
    hemi: { sky: '#cdf1ff', ground: '#9c8a63', intensity: 1 },
    sun: { pos: [70, 130, 60], intensity: 1.4, color: '#fffdf2' },
    ground: '#d8c79a',
    scenery: { mountains: false, trees: true, grandstands: true },
    foliage: '#3f7a46', trunk: '#6b5238',
  },

  // Flat frozen waste — washed-out white, low cold sun.
  tundra: {
    label: 'Tundra',
    sky: '#dbe7ef', fogNear: 200, fogFar: 720,
    hemi: { sky: '#f2f9ff', ground: '#a8b6bf', intensity: 1 },
    sun: { pos: [-70, 90, 50], intensity: 1.1, color: '#e4f1ff' },
    ground: '#e9f0f4',
    scenery: { mountains: true, trees: false, grandstands: true },
    rock: '#9fb0bd',
  },

  // Red-rock canyon country, dusty and warm.
  canyon: {
    label: 'Canyon',
    sky: '#d99a74', fogNear: 240, fogFar: 820,
    hemi: { sky: '#ffc79c', ground: '#7a4028', intensity: 0.9 },
    sun: { pos: [85, 125, -40], intensity: 1.35, color: '#ffe0bd' },
    ground: '#a35a38',
    scenery: { mountains: true, trees: false, grandstands: true },
    rock: '#8c3f28',
  },

  // Synthwave: black ground, magenta haze, cyan rim light.
  neon: {
    label: 'Neon Grid',
    sky: '#120a24', fogNear: 170, fogFar: 620,
    hemi: { sky: '#7a2ce0', ground: '#0d0618', intensity: 0.85 },
    sun: { pos: [-80, 120, -60], intensity: 0.9, color: '#3ff0ff' },
    ambient: { intensity: 0.55, color: '#d02cc0' },
    ground: '#160c26',
    scenery: { mountains: true, trees: false, grandstands: true },
    rock: '#3a1a5e',
  },

  // Peak autumn — gold and rust foliage over damp earth.
  autumn: {
    label: 'Autumn',
    sky: '#c9b183', fogNear: 230, fogFar: 800,
    hemi: { sky: '#ffdfae', ground: '#4a3520', intensity: 0.88 },
    sun: { pos: [70, 115, 55], intensity: 1.3, color: '#ffe6b8' },
    ground: '#6d5330',
    scenery: { mountains: true, trees: true, grandstands: true },
    rock: '#5e4a38', foliage: '#c2571f', trunk: '#4a3423',
  },

  // Hand-placed Strip props (skyline, sphere, fountain, neon trim) — see
  // TrackEnvironment. Only used where a recipe names it.
  vegas: {
    label: 'Las Vegas',
    sky: '#0a0d1c', fogNear: 260, fogFar: 800,
    hemi: { sky: '#3d4f8c', ground: '#14131f', intensity: 0.85 },
    sun: { pos: [-70, 150, -50], intensity: 0.55, color: '#b7c8ff' },
    ambient: { intensity: 0.55, color: '#5a4a8c' },
    ground: '#22242f',
    scenery: { mountains: false, trees: false, grandstands: true, vegas: true },
  },
};

export const DEFAULT_RACER_THEME = 'meadow';

// Themes eligible for name-derived assignment (see themeForTrack).
export const AUTO_THEMES = Object.keys(RACER_THEMES).filter(k => k !== 'vegas');

/** Stable string hash — same convention as the daily-content seeds. */
function hashName(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
  return (h ^ (h >>> 15)) >>> 0;
}

/** Theme key for a track: its own `theme`, else derived from its name. */
export function themeKeyForTrack(track) {
  if (track?.theme && RACER_THEMES[track.theme]) return track.theme;
  if (!track?.name) return DEFAULT_RACER_THEME;
  return AUTO_THEMES[hashName(track.name) % AUTO_THEMES.length];
}

/** Resolved theme object for a track — never undefined. */
export function themeForTrack(track) {
  return RACER_THEMES[themeKeyForTrack(track)] ?? RACER_THEMES[DEFAULT_RACER_THEME];
}
