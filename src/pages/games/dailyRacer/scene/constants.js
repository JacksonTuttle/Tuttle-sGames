/**
 * constants.js — the few numbers the track and its scenery both stand on.
 *
 * ROAD_Y is the height everything on the surface is drawn at, STAND_LENGTH
 * sizes a grandstand section, and HOTEL_COLORS is the Strip's palette. They
 * are here rather than in any one of the scene files because two of the three
 * are read from more than one — and a second copy of ROAD_Y is scenery
 * floating above or sunk into the road, which is the sort of thing that only
 * shows up in a screenshot.
 */
export const ROAD_Y = 0.02;

export const STAND_LENGTH = 26;

// Hotel-tower body tints — gold (Wynn-ish), blue (Aria-ish), pink
// (Flamingo-ish), cream (Bellagio-ish) — instead of every building sharing
// one flat dark grey. Bright, near-white-balanced tones so they still read
// clearly at night rather than just tinting a shadow.
export const HOTEL_COLORS = ['#f6d98c', '#9fd0ff', '#ffb3cf', '#f0ead8', '#c9aaff'];
